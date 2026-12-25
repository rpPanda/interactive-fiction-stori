import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { reservedSpend } from "@/src/llm/spend";
import { askForTitle } from "@/src/story/ask";
import { prepare } from "@/src/story/play";
import type { Viewer } from "@/src/publishing/visibility";
import { previewOf } from "@/src/story/prepared";
import { PROTAGONIST } from "@/src/story/pool";
import { titleSlug } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { ingestConfirmedBook } from "./rights-fixture";
import { shelvePlan, writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";

// A story's first chapter is titled by one paid call here, counted. The call can be held open while another request runs, or fail once.
const model = vi.hoisted(() => ({ titles: 0, failNext: false, entered: null as null | (() => void), hold: null as null | Promise<void> }));
vi.mock("@/src/story/telling/choices", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/choices")>()),
  titleChapter: vi.fn(async () => {
    model.titles += 1;
    model.entered?.();
    await model.hold;
    if (model.failNext) {
      model.failNext = false;
      throw new Error("the title call failed");
    }
    return { title: "Chapter one", callIds: [] };
  }),
  wordChoices: vi.fn(async () => {
    throw new Error("no choice is worded before its chapter is written");
  }),
}));
// Chapter text is not written here: these tests are about who may prepare a story, not what it says.
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async () => {}),
}));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const viewpoint = { name: "Agnes Pell", about: "A typewriter girl at a City shipping office, who reads every letter she copies." };
const shelved = (title: string) => ({ ...placeholdered, title, telling: { mode: "close", viewpoints: [viewpoint], person: "third" } });
const reader: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };

describe("a story's paid preparation", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let service: typeof import("@/src/story/service");
  let worldId: string;

  /** What a paid start would leave behind: stories, spend still held, and model calls. */
  const snapshot = async () => ({
    stories: (await db.selectFrom("story").select("id").execute()).length,
    held: await reservedSpend(db),
    calls: (await db.selectFrom("model_call").select("id").execute()).length,
  });
  const storyOf = async (key: string) => (await db.selectFrom("story_plan_pool").select("story_id").where("begin_key", "=", key).executeTakeFirstOrThrow()).story_id!;
  const leaseOf = async (storyId: string) => (await db.selectFrom("story").select("preparing_until").where("id", "=", storyId).executeTakeFirstOrThrow()).preparing_until;
  const requestTitle = async (title: string) => {
    const askKey = randomUUID();
    expect(await askForTitle(db, worldId, askKey)).toMatchObject({ ok: true, fresh: true });
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${askKey}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(shelved(title)) }).where("id", "=", row.id).execute();
    await writeTemplate(db, row.id);
    return { planId: row.id, slug: titleSlug(title, row.id) };
  };
  /** Holds the next title call open: `entered` resolves once it has started, and `release` lets it finish. */
  const holdTitle = () => {
    let release!: () => void;
    model.hold = new Promise<void>((resolve) => (release = resolve));
    const entered = new Promise<void>((resolve) => (model.entered = resolve));
    return { entered, release };
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const { workId } = await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Preparation world" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    await applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
    (globalThis as { storyDb?: Db }).storyDb = db;
    service = await import("@/src/story/service");
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });
  beforeEach(() => {
    model.titles = 0;
    model.failNext = false;
    model.entered = null;
    model.hold = null;
  });

  it("previews a listed title's sample without starting a story, reserving spend or calling a model", async () => {
    const planId = await shelvePlan(db, worldId, shelved("Open Sample"));
    const before = await snapshot();
    const preview = await previewOf(db, titleSlug("Open Sample", planId), reader);
    expect(preview?.paragraphs.length).toBeGreaterThan(0);
    expect(await snapshot()).toEqual(before);
    expect(model.titles).toBe(0);
  });

  it("refuses a creative override on a shelf title before creating a story or calling its title model", async () => {
    const planId = await shelvePlan(db, worldId, shelved("Locked Shelf Start"));
    const before = await snapshot();
    expect(await service.begin(titleSlug("Locked Shelf Start", planId), { tone: "wry" }, randomUUID())).toEqual({
      ok: false,
      reason: "bad-terms",
      worldId,
    });
    expect(await snapshot()).toEqual(before);
    expect(model.titles).toBe(0);
  });

  it("gives concurrent begins with one key one story and one title call", async () => {
    const { slug } = await requestTitle("Raced Start");
    const key = randomUUID();
    const { entered, release } = holdTitle();

    const first = service.begin(slug, { tone: "wry" }, key);
    await entered;
    // A request with the same key, while the first is held in its title call, is answered at once with the same story.
    const replay = await service.begin(slug, { tone: "wry" }, key);
    release();
    const began = await first;

    expect(began).toMatchObject({ ok: true });
    expect(replay).toEqual(began);
    expect(await service.begin(slug, { tone: "wry" }, key)).toEqual(began);
    expect(model.titles).toBe(1);
    expect(await reservedSpend(db)).toBe(0);
  });

  it("lets a write for a story whose title is being made run without a second title call or a failure", async () => {
    const { slug } = await requestTitle("Written Start");
    const key = randomUUID();
    const { entered, release } = holdTitle();

    const began = service.begin(slug, { tone: "wry" }, key);
    await entered;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // The write the begun story schedules runs while its title is still being made: the lease is held, so it makes no call.
    await service.writeOn(await storyOf(key));
    const failures = errors.mock.calls.length;
    errors.mockRestore();
    release();

    expect(await began).toMatchObject({ ok: true });
    expect(failures).toBe(0);
    expect(model.titles).toBe(1);
  });

  it("makes the title again after a failed preparation, but not under another holder's live lease", async () => {
    const { slug } = await requestTitle("Retried Start");
    const key = randomUUID();
    model.failNext = true;
    await expect(service.begin(slug, { tone: "wry" }, key)).rejects.toThrow("the title call failed");
    const storyId = await storyOf(key);
    expect(model.titles).toBe(1);
    expect(await leaseOf(storyId)).toBeNull();

    // Another holder's lease is live: a request finds it held and makes no call.
    await db.updateTable("story").set({ preparing_until: sql<Date>`now() + interval '1 hour'` }).where("id", "=", storyId).execute();
    await prepare(db, storyId);
    expect(model.titles).toBe(1);

    // That lease has run out, as a holder that died leaves one: the next request makes the title, once, and clears its lease.
    await db.updateTable("story").set({ preparing_until: sql<Date>`now() - interval '1 second'` }).where("id", "=", storyId).execute();
    await prepare(db, storyId);
    expect(model.titles).toBe(2);
    expect(await db.selectFrom("story_chapter").select("number").where("story_id", "=", storyId).where("number", "=", 1).executeTakeFirst()).toEqual({ number: 1 });
    expect(await leaseOf(storyId)).toBeNull();
  });
});
