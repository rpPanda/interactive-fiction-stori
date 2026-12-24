import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { deleteReaderKey, saveReaderKey, updateReaderKeyCap } from "@/src/keys/store";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { presetModels } from "@/src/llm/catalog";
import { currentKeyScope } from "@/src/llm/scope";
import { PROTAGONIST } from "@/src/story/pool";
import { askedTitle } from "@/src/story/ask";
import { createStory, loadStory } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

// Nothing here reaches a model: the network is a stub that records each request, and the planner, the chapter writer
// and the writing loop are replaced by stand-ins that record whose key was in scope when they ran.
const planner = vi.hoisted(() => ({ result: null as unknown, owners: [] as (string | null)[] }));
vi.mock("@/src/story/planner", async (original) => ({
  ...(await original<typeof import("@/src/story/planner")>()),
  planStory: vi.fn(async () => {
    const { currentKeyScope } = await import("@/src/llm/scope");
    planner.owners.push(currentKeyScope()?.owner ?? null);
    return planner.result;
  }),
}));
const writer = vi.hoisted(() => ({ owners: [] as (string | null)[] }));
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async (db: Db, k: { storyId: string; number: number; branch: string }) => {
    const { currentKeyScope } = await import("@/src/llm/scope");
    writer.owners.push(currentKeyScope()?.owner ?? null);
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["The lamps went out on Brook Street at nine."]), complete: true }).where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).execute();
  }),
}));
const play = vi.hoisted(() => ({ calls: 0, maxOutputTokens: 500 }));
vi.mock("@/src/story/play", async (original) => ({
  ...(await original<typeof import("@/src/story/play")>()),
  keepWriting: vi.fn(async (db: Db, storyId: string) => {
    play.calls++;
    // One strong and one small call, as the writer and the small steps make, through the same routing.
    for (const tier of ["strong", "small"] as const) {
      await callStructured({ db, stage: "story-chapter", tier, unit: `story/${storyId}/${tier}`, maxOutputTokens: play.maxOutputTokens, noRetry: true }, prompt, { n: 1 });
    }
  }),
}));

const SITE_KEY = "sk-site-0000000000000000";
const READER_KEY = "sk-ant-api03-READERKEY-0123456789abcdef";
const READER = "reader-1";
const settings = { preset: "balanced" as const, models: presetModels("anthropic", "balanced"), capUsd: null as number | null };

const prompt: PromptModule<{ n: number }, { ok: boolean }> = {
  id: "test.byok-story",
  version: 1,
  system: "Answer in JSON.",
  schemaName: "answer",
  schema: z.object({ ok: z.boolean() }),
  render: (i) => `n=${i.n}`,
};

const messagesApi = { id: "a1", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: '{"ok":true}' }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } };
const chatCompletion = { id: "c1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: '{"ok":true}' }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };

interface Seen {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}
let seen: Seen[] = [];

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const ahead = () => {
  const plan = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  plan.title = "Asked For";
  plan.telling = { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" };
  return plan;
};

let db: Db;
let drop: () => Promise<void>;
let workId: string;
type Service = typeof import("@/src/story/service");
let service: Service;
const limitsBefore = { dailyUsd: 0, monthlyUsd: null as number | null };

const world = async (name: string) => {
  const id = randomUUID();
  await db.insertInto("world").values({ id, name }).execute();
  await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], "author:test");
  await setRating(db, id, "teens", "author:test");
  await markReady(db, id, "author:test");
  return id;
};

const who = (id: string | null) => ({ readerId: id, keyOwner: id });

/** A story with an unwritten first chapter, begun by a reader (null: none) and paid for by an owner's key (null: the site's). */
async function story(owner: string | null, { reader = owner }: { reader?: string | null } = {}) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: `Story world ${worldId}` }).execute();
  const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
  await db.updateTable("story").set({ key_owner: owner, reader_id: reader }).where("id", "=", id).execute();
  await db
    .insertInto("story_chapter")
    .values({ story_id: id, number: 1, branch: "", brief: "{}", title: "One", paragraphs: "[]" })
    .execute();
  return id;
}

const saveKey = (capUsd: number | null = null) => saveReaderKey(db, READER, { provider: "anthropic", apiKey: READER_KEY, ...settings, capUsd });
const rowsOf = () => db.selectFrom("model_call").select(["provider", "model", "key_owner", "reader_id", "cost_usd"]).orderBy("created_at").execute();

/** A call the site's keys paid for, made `hoursAgo` hours ago for a reader. */
const siteCall = (readerId: string, usd: number, hoursAgo = 1) =>
  db
    .insertInto("model_call")
    .values({ id: randomUUID(), stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: usd.toFixed(6), reader_id: readerId, created_at: new Date(Date.now() - hoursAgo * 3600_000) })
    .execute();

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
  (globalThis as { storyDb?: Db }).storyDb = db;
  service = await import("@/src/story/service");
  limitsBefore.dailyUsd = service.LIMITS.dailyUsd ?? 0;
});
afterAll(async () => {
  delete (globalThis as { storyDb?: Db }).storyDb;
  await drop();
});
beforeEach(async () => {
  vi.stubEnv("KEY_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
  vi.stubEnv("ANTHROPIC_API_KEY", undefined);
  vi.stubEnv("LLM_PRIMARY_API_KEY", undefined);
  vi.stubEnv("LLM_FALLBACK_API_KEY", undefined);
  vi.stubEnv("SPEND_SITE", undefined);
  seen = [];
  play.calls = 0;
  play.maxOutputTokens = 500;
  planner.owners = [];
  writer.owners = [];
  await db.deleteFrom("model_call").execute();
  await db.deleteFrom("reader_key").execute();
  await db.deleteFrom("auth_user").where("id", "=", "boss").execute();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()), body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify(url.endsWith("/chat/completions") ? chatCompletion : messagesApi), { status: 200, headers: { "content-type": "application/json" } });
  });
});
afterEach(() => {
  service.LIMITS.dailyUsd = limitsBefore.dailyUsd;
  service.LIMITS.monthlyUsd = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a story whose reader brought a key", () => {
  it("is written on that key, recorded against the reader, with no site reservation", async () => {
    await saveKey();
    const id = await story(READER);
    // Site limits at nothing: a site-paid story could not start.
    service.LIMITS.dailyUsd = 0;
    service.LIMITS.monthlyUsd = 0;
    await service.writeOn(id);

    expect(play.calls).toBe(1);
    expect(seen.map((r) => r.url)).toEqual(["https://api.anthropic.com/v1/messages", "https://api.anthropic.com/v1/messages"]);
    expect(seen.map((r) => r.body.model)).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
    for (const request of seen) expect(request.headers["x-api-key"]).toBe(READER_KEY);
    expect(await rowsOf()).toMatchObject([
      { provider: "anthropic", model: "claude-sonnet-5-5", key_owner: READER, reader_id: READER },
      { provider: "anthropic", model: "claude-haiku-5-5", key_owner: READER, reader_id: READER },
    ]);
  });

  it("never lets the key into model_call", async () => {
    await saveKey();
    await service.writeOn(await story(READER));
    const stored = await sql<{ row: string }>`select to_jsonb(m)::text as row from model_call m`.execute(db);
    expect(stored.rows).toHaveLength(2);
    for (const { row } of stored.rows) {
      expect(row).not.toContain(READER_KEY);
      expect(row).not.toContain(READER_KEY.slice(-12));
    }
  });

  it("is not written at all when the site's limit is spent and nobody's key pays", async () => {
    service.LIMITS.dailyUsd = 0;
    await service.writeOn(await story(null));
    expect(play.calls).toBe(0);
    expect(seen).toEqual([]);
  });

  it("starts nothing once the reader's own monthly limit is reached, and goes on when it is raised", async () => {
    await saveKey(0.01);
    await db
      .insertInto("model_call")
      .values({ id: randomUUID(), stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "anthropic", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: "0.020000", key_owner: READER })
      .execute();
    const id = await story(READER);
    await service.writeOn(id);
    expect(play.calls).toBe(0);
    expect(seen).toEqual([]);

    expect(await updateReaderKeyCap(db, READER, 5)).toBe(true);
    await service.writeOn(id);
    expect(play.calls).toBe(1);
    expect(seen).toHaveLength(2);
  });

  it("leaves the chapter resumable, not failed, when a call would pass the reader's limit part way", async () => {
    await saveKey(0.01);
    // (Letting go of a halted writer's claim is the writer's own, tested with writeChapter in story-telling.test.ts.)
    const id = await story(READER);
    // A call that could cost far more than the cent left is refused before it is sent.
    play.maxOutputTokens = 20_000;
    await service.writeOn(id);
    expect(seen).toEqual([]);
    const chapter = await db.selectFrom("story_chapter").select(["error", "complete", "lease_until"]).where("story_id", "=", id).executeTakeFirstOrThrow();
    expect(chapter).toEqual({ error: null, complete: false, lease_until: null });
    expect(await service.needsWriting(id)).toBe(true);

    play.maxOutputTokens = 500;
    await updateReaderKeyCap(db, READER, 5);
    await service.writeOn(id);
    expect(seen).toHaveLength(2);
  });

  it("falls back to the site's key and budget when the key has been deleted", async () => {
    await saveKey();
    const id = await story(READER);
    await deleteReaderKey(db, READER);
    await service.writeOn(id);
    expect(seen.map((r) => r.url)).toEqual(["https://api.openai.com/v1/chat/completions", "https://api.openai.com/v1/chat/completions"]);
    for (const request of seen) expect(request.headers.authorization).toBe(`Bearer ${SITE_KEY}`);
    expect((await rowsOf()).map((r) => r.key_owner)).toEqual([null, null]);

    // And held to the site's limit again.
    seen = [];
    service.LIMITS.dailyUsd = 0;
    await service.writeOn(id);
    expect(seen).toEqual([]);
  });

  it("is held to the site's monthly limit when a site key pays", async () => {
    service.LIMITS.dailyUsd = null;
    service.LIMITS.monthlyUsd = 0;
    await service.writeOn(await story(null));
    expect(play.calls).toBe(0);
    service.LIMITS.monthlyUsd = 100;
    await service.writeOn(await story(null));
    expect(play.calls).toBe(1);
  });
});

describe("a title asked for by a reader with a key", () => {
  it("is planned and given its first chapter on that key, and begun stories keep their owner", async () => {
    await saveKey();
    const worldId = await world("Asked world");
    const key = randomUUID();
    service.LIMITS.dailyUsd = 0;
    expect(await service.askForAnother(worldId, key, who(READER))).toEqual({ ok: true, fresh: true });
    expect((await db.selectFrom("story_plan_pool").select(["key_owner", "reader_id"]).where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow())).toEqual({ key_owner: READER, reader_id: READER });

    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await service.planAsked(key);
    expect(planner.owners).toEqual([READER]);
    expect(writer.owners).toEqual([READER]);
    const asked = await askedTitle(db, key);
    expect(asked?.status).toBe("ready");

    const slug = asked!.title!.slug;
    const mine = await service.begin(slug, {}, randomUUID(), who(READER));
    const theirs = await service.begin(slug, {}, randomUUID(), { readerId: "reader-2", keyOwner: null });
    if (!mine.ok || !theirs.ok) throw new Error("begin failed");
    const owners = await db.selectFrom("story").select(["id", "key_owner", "reader_id"]).where("id", "in", [mine.storyId, theirs.storyId]).execute();
    expect(owners.find((s) => s.id === mine.storyId)).toMatchObject({ key_owner: READER, reader_id: READER });
    expect(owners.find((s) => s.id === theirs.storyId)).toMatchObject({ key_owner: null, reader_id: "reader-2" });

    // A reader who chooses with a key of their own takes the story's later chapters onto it, and stays the one who began it;
    // one without a key leaves the owner as it was.
    const owner = async () => db.selectFrom("story").select(["key_owner", "reader_id"]).where("id", "=", theirs.storyId).executeTakeFirstOrThrow();
    const action = (await loadStory(db, theirs.storyId)).offered[1][0].action;
    await service.choose(theirs.storyId, action, READER);
    expect(await owner()).toEqual({ key_owner: READER, reader_id: "reader-2" });
    expect((await loadStory(db, theirs.storyId)).chapter).toBe(2);
    await service.choose(theirs.storyId, "no-such-action", "reader-3").catch(() => undefined);
    expect(await owner()).toEqual({ key_owner: READER, reader_id: "reader-2" });
    expect((await loadStory(db, theirs.storyId)).chapter).toBe(2);

    // A chooser with no key takes the story off the key of whoever began it: the site pays, never the earlier owner's key.
    const ownedByKey = async () => (await db.selectFrom("story").select("key_owner").where("id", "=", mine.storyId).executeTakeFirstOrThrow()).key_owner;
    expect(await ownedByKey()).toBe(READER);
    await service.choose(mine.storyId, "no-such-action", null).catch(() => undefined);
    expect(await ownedByKey()).toBe(READER);
    await service.choose(mine.storyId, (await loadStory(db, mine.storyId)).offered[1][0].action, null);
    expect(await ownedByKey()).toBeNull();
  });

  it("has the choice wording prepared after a site-paid choice recorded against the reader", async () => {
    const worldId = await world("Prepared world");
    const key = randomUUID();
    const reader = { readerId: "reader-prep", keyOwner: null };
    await service.askForAnother(worldId, key, reader);
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await service.planAsked(key);
    const begun = await service.begin((await askedTitle(db, key))!.title!.slug, {}, randomUUID(), reader);
    if (!begun.ok) throw new Error("begin failed");
    // The chapter behind the choice is already written, as a story begun before writing ahead stopped has it, so the next choices can be worded after it.
    const action = (await loadStory(db, begun.storyId)).offered[1][0].action;
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["The lamps went out."]), complete: true }).where("story_id", "=", begun.storyId).where("number", "=", 2).where("branch", "=", action).execute();
    const before = await db.selectFrom("model_call").select("id").execute();

    await service.choose(begun.storyId, action, null);
    const after = await db.selectFrom("model_call").select(["id", "key_owner", "reader_id"]).execute();
    const added = after.filter((r) => !before.some((b) => b.id === r.id));
    expect(added.length).toBeGreaterThan(0);
    for (const row of added) expect(row).toMatchObject({ key_owner: null, reader_id: "reader-prep" });
  });

  it("is planned on the site's key and budget once the key is deleted, and fails with a reason when a reader's limit is reached", async () => {
    await saveKey();
    const worldId = await world("Deleted key world");
    const key = randomUUID();
    await service.askForAnother(worldId, key, who(READER));
    await deleteReaderKey(db, READER);
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await service.planAsked(key);
    expect(planner.owners).toEqual([null]);

    await saveKey(0.01);
    const capped = randomUUID();
    await service.askForAnother(worldId, capped, who(READER));
    await db
      .insertInto("model_call")
      .values({ id: randomUUID(), stage: "story-plan", prompt_id: "p", prompt_version: 1, provider: "anthropic", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: "0.020000", key_owner: READER })
      .execute();
    await service.planAsked(capped);
    expect(planner.owners).toEqual([null]);
    expect(await askedTitle(db, capped)).toMatchObject({ status: "failed" });
  });
});

describe("the key in scope", () => {
  it("is not left behind after the work, so the site's work after it runs on the site's keys", async () => {
    await saveKey();
    await service.writeOn(await story(READER));
    expect(currentKeyScope()).toBeUndefined();
  });
});

describe("each reader's share of the site's keys in a day", () => {
  const story2 = (reader: string | null, owner: string | null = null) => story(owner, { reader });

  beforeEach(() => vi.stubEnv("SITE_USER_DAILY_USD", "0.5"));

  it("is refused for a second piece of site-paid work once the first has used it, for that reader only, and recorded on every call", async () => {
    vi.stubEnv("SITE_USER_DAILY_USD", "0.000005");
    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(1);
    expect((await rowsOf()).map((r) => [r.key_owner, r.reader_id])).toEqual([[null, "reader-a"], [null, "reader-a"]]);

    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(1);
    await service.writeOn(await story2("reader-b"));
    expect(play.calls).toBe(2);
  });

  it("is counted as spent, not reserved: a reader who has spent nothing starts work whose reservation is over the share", async () => {
    vi.stubEnv("SITE_USER_DAILY_USD", "0.001");
    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(1);
  });

  it("does not apply to the owner, to work with no reader, or to a reader's own key", async () => {
    vi.stubEnv("SITE_USER_DAILY_USD", "0.5");
    // The site's own daily limit is not what is being tried here.
    service.LIMITS.dailyUsd = null;
    for (const reader of ["boss", "reader-a"]) await siteCall(reader, 5);
    await db.insertInto("auth_user").values({ id: "boss", name: "Boss", email: "boss@example.com", role: "superadmin", site_keys: false }).execute();
    await service.writeOn(await story2("boss"));
    expect(play.calls).toBe(1);
    await service.writeOn(await story2(null));
    expect(play.calls).toBe(2);

    // The reader who is over their share, on their own key.
    await saveKey();
    await service.writeOn(await story(READER, { reader: "reader-a" }));
    expect(play.calls).toBe(3);
    // The same reader on the site's keys is still refused, and spend on their own key does not count against them.
    await db.deleteFrom("model_call").execute();
    await siteCall("reader-c", 0.2);
    await db.insertInto("model_call").values({ id: randomUUID(), stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "anthropic", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: "9.000000", reader_id: "reader-c", key_owner: READER }).execute();
    await service.writeOn(await story2("reader-c"));
    expect(play.calls).toBe(4);
    await siteCall("reader-a", 0.6);
    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(4);
  });

  it("is not applied at all when SITE_USER_DAILY_USD is unset", async () => {
    vi.stubEnv("SITE_USER_DAILY_USD", undefined);
    service.LIMITS.dailyUsd = null;
    await siteCall("reader-a", 50);
    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(1);
  });

  it("lets a reader back in once their spend is more than 24 hours old", async () => {
    await siteCall("reader-a", 5, 25);
    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(1);
    await siteCall("reader-a", 0.5, 23);
    await service.writeOn(await story2("reader-a"));
    expect(play.calls).toBe(1);
  });

  it("is told to a reader whose asked title cannot be planned for it", async () => {
    await siteCall("reader-a", 0.5);
    const worldId = await world("Share world");
    const key = randomUUID();
    await service.askForAnother(worldId, key, { readerId: "reader-a", keyOwner: null });
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await service.planAsked(key);
    expect(planner.owners).toEqual([]);
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed" });
  });
});
