import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { asOwner } from "@/src/keys/run";
import { saveReaderKey } from "@/src/keys/store";
import { presetModels } from "@/src/llm/catalog";
import { withKeyScope, withReader, type KeyScope } from "@/src/llm/scope";
import { siteSpend } from "@/src/llm/spend";
import { drawPlatesForTitle, PLATE_CEILING_USD } from "@/src/plates/draw";
import { drawAskedCover } from "@/src/story/service";
import { PROTAGONIST } from "@/src/story/pool";
import { titleSlug } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";

// The network is a stub that records each request; nothing here reaches OpenAI.
const SITE_KEY = "sk-site-0000000000000000";
const READER_KEY = "sk-proj-READERKEY-0123456789abcdef";
const URL_OPENAI = "https://api.openai.com/v1/images/generations";
const actor = "author:test";
const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const viewpoint = { name: "Agnes Pell", about: "A typewriter girl at a City shipping office." };
const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const opening = (title: string, place: string) => ({
  ...placeholdered,
  title,
  acts: placeholdered.acts.map((a, i) => (i === 0 ? { ...a, place } : a)),
  telling: { mode: "close", viewpoints: [viewpoint], person: "third" },
});

const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
interface Seen {
  url: string;
  authorization: string | null;
  body: Record<string, unknown>;
}
let seen: Seen[] = [];
const stub = (respond: () => Response = () => new Response(JSON.stringify({ data: [{ b64_json: WEBP.toString("base64") }], usage: { input_tokens: 120, input_tokens_details: { text_tokens: 120, image_tokens: 0 }, output_tokens: 439 } }))) =>
  vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), authorization: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
    return respond();
  });

const scopeOf = (provider: KeyScope["provider"], owner: string, apiKey: string): KeyScope => ({ owner, provider, apiKey, models: presetModels(provider === "openai" ? "openai" : "anthropic", "balanced") });
const plateRows = (db: Db) => db.selectFrom("model_call").selectAll().where("stage", "=", "plate").orderBy("created_at").execute();

describe("pictures on a reader's key, and the site's limits", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  let worldId: string;
  let dir: string;
  const places = ["Aldgate Pump", "Bow Lane", "Cheapside", "Dorset Square", "Eaton Place", "Fleet Street", "Gower Street", "Hatton Garden", "Ivy Lane", "Jewry Street", "Knightrider Street", "Lombard Street", "Milk Street", "Noble Street"];
  let next = 0;

  /** A listed title opening in a place of its own, so each draw is a fresh one. */
  const shelve = async (): Promise<string> => {
    const name = places[next++];
    const id = randomUUID();
    await db.insertInto("entity").values({ world_id: worldId, id: randomUUID(), kind: "place", name, description: `${name} at dusk.`, status: "active", merged_into: null, first_block_id: null, mention_count: 5 }).execute();
    await db.insertInto("story_plan_pool").values({ id, world_id: worldId, plan: JSON.stringify(opening(`${name} Title`, name)), created_at: new Date("2026-01-01") }).execute();
    await writeTemplate(db, id);
    return titleSlug(`${name} Title`, id);
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    dir = await mkdtemp(path.join(tmpdir(), "plates-byok-"));
    (globalThis as { storyDb?: Db }).storyDb = db;
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Plate world" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await rm(dir, { recursive: true, force: true });
    await drop();
  });
  afterEach(() => {
    seen = [];
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("draws with the reader's own OpenAI key and records them as its owner", async () => {
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    vi.stubEnv("SPEND_SITE", "cloudflare");
    const slug = await shelve();
    const fetch = stub();
    const report = await withKeyScope(scopeOf("openai", "reader-own", READER_KEY), () => drawPlatesForTitle(db, slug, { dir, fetch }));
    expect(report.drawn).toHaveLength(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ url: URL_OPENAI, authorization: `Bearer ${READER_KEY}` });
    expect(seen[0].body).toMatchObject({ model: "gpt-image-2.5-flare", size: "1536x1024", quality: "medium", output_format: "webp", output_compression: 80, n: 1 });
    expect(seen[0].body).not.toHaveProperty("response_format");
    const [row] = (await plateRows(db)).slice(-1);
    expect(row).toMatchObject({ key_owner: "reader-own", reader_id: "reader-own", site: "cloudflare", error: null, input_tokens: 120, output_tokens: 439 });
    expect(Number(row.cost_usd)).toBeCloseTo((120 * 5 + 439 * 30) / 1e6, 8);
  });

  it("draws on the site's key, with no owner, when the reader's key is Anthropic's or there is no scope", async () => {
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    const slug = await shelve();
    const fetch = stub();
    await withKeyScope(scopeOf("anthropic", "reader-claude", "sk-ant-api03-ANTHROPIC-0123456789"), () => drawPlatesForTitle(db, slug, { dir, fetch }));
    expect(seen[0]).toMatchObject({ url: URL_OPENAI, authorization: `Bearer ${SITE_KEY}` });
    const [row] = (await plateRows(db)).slice(-1);
    expect(row).toMatchObject({ key_owner: null, reader_id: "reader-claude", site: null });

    const plain = await shelve();
    await drawPlatesForTitle(db, plain, { dir, fetch });
    expect(seen[1].authorization).toBe(`Bearer ${SITE_KEY}`);
    expect((await plateRows(db)).slice(-1)[0]).toMatchObject({ key_owner: null, reader_id: null });
  });

  it("refuses a site-paid draw that would pass the site's month, and lets a reader-paid one through", async () => {
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    const spent = await siteSpend(db, "month");
    vi.stubEnv("STORY_MONTHLY_USD", String(spent + PLATE_CEILING_USD - 0.001));
    const slug = await shelve();
    const fetch = stub();
    expect(await drawPlatesForTitle(db, slug, { dir, fetch })).toMatchObject({ drawn: [], stoppedBy: "cap" });
    expect(fetch).not.toHaveBeenCalled();

    const own = await withKeyScope(scopeOf("openai", "reader-month", READER_KEY), () => drawPlatesForTitle(db, slug, { dir, fetch }));
    expect(own.drawn).toHaveLength(1);

    vi.stubEnv("STORY_MONTHLY_USD", String(spent + 10));
    const after = await shelve();
    expect((await drawPlatesForTitle(db, after, { dir, fetch })).drawn).toHaveLength(1);
  });

  it("counts what site-paid story work has reserved of the month, until the reservation is released", async () => {
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    const spent = await siteSpend(db, "month");
    vi.stubEnv("STORY_MONTHLY_USD", String(spent + 5));
    const fetch = stub();
    const reservation = randomUUID();
    await db.insertInto("spend_reservation").values({ id: reservation, site: null, usd: "4.990000", expires_at: new Date(Date.now() + 60_000) }).execute();
    expect(await drawPlatesForTitle(db, await shelve(), { dir, fetch })).toMatchObject({ drawn: [], stoppedBy: "cap" });
    await db.deleteFrom("spend_reservation").where("id", "=", reservation).execute();
    expect((await drawPlatesForTitle(db, await shelve(), { dir, fetch })).drawn).toHaveLength(1);
  });

  it("refuses a site-paid draw for a reader who has used their daily share, not another reader or a reader on their own key", async () => {
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    vi.stubEnv("SITE_USER_DAILY_USD", "0.01");
    const fetch = stub();
    const first = await withReader("reader-daily", async () => drawPlatesForTitle(db, await shelve(), { dir, fetch }));
    expect(first.drawn).toHaveLength(1);
    const slug = await shelve();
    expect(await withReader("reader-daily", () => drawPlatesForTitle(db, slug, { dir, fetch }))).toMatchObject({ drawn: [], stoppedBy: "cap" });
    expect(fetch).toHaveBeenCalledTimes(1);

    expect((await withKeyScope(scopeOf("openai", "reader-daily", READER_KEY), () => drawPlatesForTitle(db, slug, { dir, fetch }))).drawn).toHaveLength(1);
    expect((await withReader("reader-other", () => drawPlatesForTitle(db, slug, { dir, fetch }))).drawn).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("holds a reader-paid draw to the reader's own monthly limit only", async () => {
    vi.stubEnv("KEY_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const save = (capUsd: number) => saveReaderKey(db, "reader-capped", { provider: "openai", apiKey: READER_KEY, preset: "balanced", models: presetModels("openai", "balanced"), capUsd });
    await save(0.05);
    const slug = await shelve();
    const fetch = stub();
    expect(await asOwner(db, "reader-capped", () => drawPlatesForTitle(db, slug, { dir, fetch }))).toMatchObject({ drawn: [], stoppedBy: "cap" });
    expect(fetch).not.toHaveBeenCalled();
    await save(5);
    expect((await asOwner(db, "reader-capped", () => drawPlatesForTitle(db, slug, { dir, fetch }))).drawn).toHaveLength(1);
    expect(seen[0].authorization).toBe(`Bearer ${READER_KEY}`);
  });

  it("counts only the site's pictures against PLATE_CAP_USD", async () => {
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    const rows = await plateRows(db);
    const site = rows.filter((r) => r.key_owner === null).reduce((sum, r) => sum + Number(r.cost_usd), 0);
    const all = rows.reduce((sum, r) => sum + Number(r.cost_usd), 0);
    expect(rows.some((r) => r.key_owner !== null)).toBe(true);
    expect(all).toBeGreaterThan(site);
    const slug = await shelve();
    const report = await drawPlatesForTitle(db, slug, { dir, fetch: stub(), capUsd: site + PLATE_CEILING_USD + 0.001 });
    expect(report.drawn).toHaveLength(1);
    expect(report.spentUsd).toBeCloseTo(site + (report.drawn[0].costUsd ?? 0), 6);
  });

  it("counts against PLATE_CAP_USD only this deployment's site-paid pictures when SPEND_SITE is set, all of them when unset", async () => {
    const slug = await shelve();
    const spentNow = async () => (await drawPlatesForTitle(db, slug, { dir, dryRun: true })).spentUsd;
    const record = (site: string | null, cost: string) =>
      db.insertInto("model_call").values({ id: randomUUID(), stage: "plate", unit: `plate/${worldId}/${randomUUID()}`, prompt_id: "plate", prompt_version: 1, provider: "openai", model: "gpt-image-2.5-flare", settings: "{}", request_sha256: "x", request: "{}", cost_usd: cost, latency_ms: 1, attempt: 1, fallback_used: false, error: null, key_owner: null, site }).execute();
    vi.stubEnv("SPEND_SITE", "plate-site-a");
    const before = await spentNow();
    vi.stubEnv("SPEND_SITE", "");
    const unfiltered = await spentNow();
    await record(null, "0.500000");
    await record("plate-site-b", "0.250000");
    await record("plate-site-a", "0.125000");
    vi.stubEnv("SPEND_SITE", "plate-site-a");
    expect(await spentNow()).toBeCloseTo(before + 0.125, 6);
    vi.stubEnv("SPEND_SITE", "");
    expect(await spentNow()).toBeCloseTo(unfiltered + 0.875, 6);
  });

  it("draws an asked title's cover as its owner, and never writes a key anywhere", async () => {
    vi.stubEnv("KEY_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
    vi.stubEnv("PLATES_DIR", dir);
    await saveReaderKey(db, "reader-asker", { provider: "openai", apiKey: READER_KEY, preset: "balanced", models: presetModels("openai", "balanced"), capUsd: null });
    const name = places[next++];
    await db.insertInto("entity").values({ world_id: worldId, id: randomUUID(), kind: "place", name, description: `${name} at dusk.`, status: "active", merged_into: null, first_block_id: null, mention_count: 3 }).execute();
    const askKey = randomUUID();
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: worldId, plan: JSON.stringify(opening("Asked Cover", name)), taken_at: sql`now()`, begin_key: `ask/${askKey}`, key_owner: "reader-asker", reader_id: "reader-asker" }).execute();
    await writeTemplate(db, id);
    vi.stubGlobal("fetch", stub());
    await drawAskedCover(askKey);
    expect(seen).toHaveLength(1);
    expect(seen[0].authorization).toBe(`Bearer ${READER_KEY}`);
    expect((await plateRows(db)).slice(-1)[0]).toMatchObject({ key_owner: "reader-asker", reader_id: "reader-asker" });

    // A refusal that echoes the key back is stored and reported without it.
    const slug = await shelve();
    const echo = stub(() => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${READER_KEY}.` } }), { status: 401 }));
    const report = await withKeyScope(scopeOf("openai", "reader-asker", READER_KEY), () => drawPlatesForTitle(db, slug, { dir, fetch: echo }));
    expect(report.failed[0].error).toContain("HTTP 401");
    expect(report.failed[0].error).not.toContain(READER_KEY);
    const stored = JSON.stringify(await db.selectFrom("model_call").selectAll().execute());
    expect(stored).not.toContain(READER_KEY);
    expect(stored).not.toContain(SITE_KEY);
    expect((await plateRows(db)).slice(-1)[0]).toMatchObject({ cost_usd: "0.000000" });
  });
});
