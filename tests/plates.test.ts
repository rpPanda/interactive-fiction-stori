import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/plates/[world]/[place]/route";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { imageCostOf } from "@/src/llm/prices";
import { drawPlates, drawPlatesForTitle, PLATE_ESTIMATE_USD } from "@/src/plates/draw";
import { plateFor, platesFor } from "@/src/plates";
import { matchPlace, type WorldPlace } from "@/src/plates/resolve";
import { PROTAGONIST } from "@/src/story/pool";
import { titleSlug, titlesInWorld } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const viewpoint = { name: "Agnes Pell", about: "A typewriter girl at a City shipping office." };

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const opening = (title: string, place: string) => ({
  ...placeholdered,
  title,
  acts: placeholdered.acts.map((a, i) => (i === 0 ? { ...a, place } : a)),
  telling: { mode: "close", viewpoints: [viewpoint], person: "third" },
});

const place = (id: string, name: string, mentions = 1): WorldPlace => ({ id, name, description: "", mentions, names: [name] });

/** The smallest bytes the drawing step accepts as a webp picture. */
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const picture = (usage = { input_tokens: 120, input_tokens_details: { text_tokens: 120, image_tokens: 0 }, output_tokens: 439 }) =>
  vi.fn(async () => new Response(JSON.stringify({ data: [{ b64_json: WEBP.toString("base64") }], usage })));

describe("place resolution", () => {
  const baker = place("00000000-0000-4000-8000-000000000001", "Baker Street", 40);
  const city = place("00000000-0000-4000-8000-000000000002", "the City", 10);
  const london = place("00000000-0000-4000-8000-000000000003", "London", 90);
  const places = [city, london, baker, { ...place("00000000-0000-4000-8000-000000000004", "Bell"), names: ["Bell", "Bell Court"] }];

  it("takes the longest whole name found as whole words, and nothing when no name is whole", () => {
    expect(matchPlace(places, "221B Baker Street at dawn")?.id).toBe(baker.id);
    expect(matchPlace(places, "Vane’s agency, the City, London")?.id).toBe(city.id);
    expect(matchPlace(places, "The sitting-room at Bell Court")?.names).toContain("Bell Court");
    expect(matchPlace(places, "Campbell's study")).toBeNull();
    expect(matchPlace(places, "A lodging-house in Bakers Streets")).toBeNull();
  });

  it("breaks a tie of equal length by mentions, and ignores the plan's protagonist placeholder", () => {
    const a = place("00000000-0000-4000-8000-0000000000a1", "Hall", 2);
    const b = place("00000000-0000-4000-8000-0000000000b1", "hall", 9);
    expect(matchPlace([a, b], "The Hall")?.id).toBe(b.id);
    expect(matchPlace([place("00000000-0000-4000-8000-0000000000c1", "protagonist")], `${PROTAGONIST}’s study`)).toBeNull();
  });
});

describe("cost", () => {
  it("is computed from the usage the API reports, at the published rates", () => {
    expect(imageCostOf("gpt-image-2.5-flare", { textInputTokens: 120, imageInputTokens: 0, outputTokens: 439 })).toBeCloseTo((120 * 5 + 439 * 30) / 1e6, 8);
    expect(imageCostOf("gpt-image-2.5-flare", { textInputTokens: 0, imageInputTokens: 1000, outputTokens: 0 })).toBeCloseTo(0.008, 8);
    expect(imageCostOf("unknown-model", { textInputTokens: 1, imageInputTokens: 1, outputTokens: 1 })).toBeNull();
  });
});

describe("drawing place pictures", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  let dir: string;
  let worldId: string;
  const ids = { baker: randomUUID(), lane: randomUUID(), river: randomUUID() };

  const shelve = async (title: string, line: string) => {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: worldId, plan: JSON.stringify(opening(title, line)), created_at: new Date("2026-01-01") }).execute();
    // A title is listed once its first chapter and offer are written.
    await writeTemplate(db, id);
    return id;
  };
  const addPlace = (id: string, name: string, description: string) =>
    db.insertInto("entity").values({ world_id: worldId, id, kind: "place", name, description, status: "active", merged_into: null, first_block_id: null, mention_count: 5 }).execute();

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    dir = await mkdtemp(path.join(tmpdir(), "plates-"));
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Plate world" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
    await addPlace(ids.baker, "Baker Street", "A long street of tall brick houses under gas lamps.");
    await addPlace(ids.lane, "Chancery Lane", "A narrow lane of law stationers and clerks.");
    await addPlace(ids.river, "Swandam Lane", "A dark lane running down to the river.");
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  it("draws only places that open a title, records each call with its measured cost, and reuses the picture", async () => {
    const id = await shelve("Baker Title", "221B Baker Street at dawn");
    await shelve("Nowhere Title", "A place the world has no name for");
    const [title] = (await titlesInWorld(db, worldId)).filter((t) => t.planId === id);
    expect(await plateFor(db, title, dir)).toBeNull();

    const fetch = picture();
    const first = await drawPlates(db, { limit: 5, dir, apiKey: "test-key", fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(first.drawn.map((d) => d.placeName)).toEqual(["Baker Street"]);
    expect(first.unmatched.map((u) => u.line)).toEqual(["A place the world has no name for"]);
    expect(first.drawn[0].costUsd).toBeCloseTo((120 * 5 + 439 * 30) / 1e6, 8);
    expect(first.drawn[0].prompt).toContain(look.plate.direction);
    expect(first.drawn[0].prompt).toContain("A long street of tall brick houses");
    expect(first.drawn[0].prompt).toContain("No weapons drawn");

    const [call] = await db.selectFrom("model_call").selectAll().where("stage", "=", "plate").execute();
    expect(call).toMatchObject({ unit: `plate/${worldId}/${ids.baker}`, provider: "openai", model: "gpt-image-2.5-flare", output_tokens: 439, error: null });
    expect(Number(call.cost_usd)).toBeCloseTo(0.01377, 6);
    expect(JSON.stringify(call.request)).not.toContain("test-key");

    expect(await plateFor(db, title, dir)).toEqual({ src: `/plates/${worldId}/${ids.baker}.webp`, alt: "Baker Street, where the story opens" });
    expect((await platesFor(db, [title], dir))[title.slug]).not.toBeNull();

    const again = await drawPlates(db, { limit: 5, dir, apiKey: "test-key", fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(again.drawn).toEqual([]);
  });

  it("stops before a call that would pass the cap, and counts the table's spend", async () => {
    await shelve("Lane Title", "Chancery Lane in the rain");
    await shelve("River Title", "The river end of Swandam Lane");
    const spent = Number((await db.selectFrom("model_call").select((eb) => eb.fn.sum("cost_usd").as("s")).where("stage", "=", "plate").executeTakeFirstOrThrow()).s);

    const none = picture();
    const refused = await drawPlates(db, { limit: 5, capUsd: spent + PLATE_ESTIMATE_USD - 0.001, dir, apiKey: "k", fetch: none });
    expect(none).not.toHaveBeenCalled();
    expect(refused).toMatchObject({ drawn: [], stoppedBy: "cap" });
    expect(refused.spentUsd).toBeCloseTo(spent, 6);

    const one = picture();
    const capped = await drawPlates(db, { limit: 5, capUsd: spent + PLATE_ESTIMATE_USD + 0.005, dir, apiKey: "k", fetch: one });
    expect(one).toHaveBeenCalledTimes(1);
    expect(capped.drawn).toHaveLength(1);
    expect(capped.stoppedBy).toBe("cap");
  });

  it("spends nothing on a dry run, stops at the limit, and stops after repeated failures", async () => {
    const never = vi.fn();
    const dry = await drawPlates(db, { limit: 5, dryRun: true, dir, fetch: never as never });
    expect(never).not.toHaveBeenCalled();
    expect(dry.wouldDraw).toHaveLength(1);

    const failing = vi.fn(async () => new Response(JSON.stringify({ error: { message: "billing hard limit" } }), { status: 400 }));
    await shelve("Third Title", "Lincoln’s Inn Fields");
    await addPlace(randomUUID(), "Lincoln’s Inn Fields", "A square of lawns.");
    await addPlace(randomUUID(), "Hanway Street", "x");
    await shelve("Fourth Title", "Hanway Street");
    const failed = await drawPlates(db, { limit: 1, dir, apiKey: "k", fetch: failing });
    expect(failed).toMatchObject({ drawn: [], stoppedBy: "limit" });
    expect(failed.failed).toHaveLength(1);
    expect(failed.failed[0].error).toContain("billing hard limit");
    const more = await drawPlates(db, { limit: 5, dir, apiKey: "k", fetch: failing });
    expect(more.stoppedBy).toBe("failures");
    expect(more.failed).toHaveLength(2);
    expect(await readFile(path.join(dir, worldId, `${ids.baker}.webp`))).toEqual(WEBP);
  });

  describe("titles asked for", () => {
    let asked: string;
    const ask = async (key: string, plan: unknown, title?: string) => {
      const id = randomUUID();
      await db.insertInto("story_plan_pool").values({ id, world_id: asked, plan: JSON.stringify(plan), taken_at: sql`now()`, begin_key: `ask/${key}` }).execute();
      await writeTemplate(db, id);
      return title ? titleSlug(title, id) : id;
    };
    const addAskedPlace = (name: string) =>
      db.insertInto("entity").values({ world_id: asked, id: randomUUID(), kind: "place", name, description: `${name} at dusk.`, status: "active", merged_into: null, first_block_id: null, mention_count: 3 }).execute();
    const slow = () =>
      vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 80));
        return new Response(JSON.stringify({ data: [{ b64_json: WEBP.toString("base64") }], usage: { input_tokens: 100, output_tokens: 439 } }));
      });

    beforeAll(async () => {
      asked = randomUUID();
      await db.insertInto("world").values({ id: asked, name: "Asked world" }).execute();
      await db.insertInto("world_source").values({ world_id: asked, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
      await applyEdits(db, asked, [{ kind: "look.set", look, source: "published" }], actor);
      await setRating(db, asked, "everyone", actor);
      await markReady(db, asked, actor);
      for (const name of ["Mount Street", "Purvis Lodge", "Meryton"]) await addAskedPlace(name);
    });

    it("draws for an asked title that has a real plan, and not for one still planning or failed", async () => {
      await ask("planning", { ask: "planning" });
      await ask("failed", { ask: "failed", problems: ["nope"] });
      await ask("ready", opening("Asked One", "A room off Mount Street"), "Asked One");
      const fetch = picture();
      const report = await drawPlates(db, { worldId: asked, limit: 5, dir, apiKey: "k", fetch });
      expect(report.drawn.map((d) => d.placeName)).toEqual(["Mount Street"]);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("draws one title's picture on request, once, under the cap, and nothing for an unknown title", async () => {
      const slug = (await ask("two", opening("Asked Two", "Purvis Lodge, in the evening"), "Asked Two")) as string;
      const fetch = picture();
      expect((await drawPlatesForTitle(db, slug, { dir, apiKey: "k", fetch })).drawn.map((d) => d.placeName)).toEqual(["Purvis Lodge"]);
      expect((await drawPlatesForTitle(db, slug, { dir, apiKey: "k", fetch })).drawn).toEqual([]);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect((await drawPlatesForTitle(db, "nothing-00000000", { dir, apiKey: "k", fetch })).drawn).toEqual([]);

      const next = (await ask("three", opening("Asked Three", "Meryton"), "Asked Three")) as string;
      const capped = await drawPlatesForTitle(db, next, { dir, apiKey: "k", fetch, capUsd: 0.01 });
      expect(capped).toMatchObject({ drawn: [], stoppedBy: "cap" });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("lets two draws for the same place at once make it only once", async () => {
      await addAskedPlace("Hanway Court");
      const a = (await ask("race-a", opening("Race A", "Hanway Court"), "Race A")) as string;
      const b = (await ask("race-b", opening("Race B", "Hanway Court at night"), "Race B")) as string;
      const fetch = slow();
      const [first, second] = await Promise.all([drawPlatesForTitle(db, a, { dir, apiKey: "k", fetch }), drawPlatesForTitle(db, b, { dir, apiKey: "k", fetch })]);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(first.drawn.length + second.drawn.length).toBe(1);
    });
  });

  it("serves only exact picture names that exist, and refuses everything else", async () => {
    vi.stubEnv("PLATES_DIR", dir);
    const get = (world: string, name: string) => GET(new Request("http://x/plates"), { params: Promise.resolve({ world, place: name }) } as never);
    const ok = await get(worldId, `${ids.baker}.webp`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/webp");
    expect(ok.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(WEBP);
    for (const [world, name] of [
      [worldId, `${randomUUID()}.webp`],
      [worldId, `../${ids.baker}.webp`],
      [worldId, "..%2f..%2fetc%2fpasswd.webp"],
      [worldId, `${ids.baker}.png`],
      [worldId, ids.baker],
      ["..", `${ids.baker}.webp`],
      [`${worldId}/..`, `${ids.baker}.webp`],
    ]) {
      expect((await get(world, name)).status).toBe(404);
    }
    vi.unstubAllEnvs();
  });
});
