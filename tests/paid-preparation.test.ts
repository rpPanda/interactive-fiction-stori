import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { reservedSpend } from "@/src/llm/spend";
import type { Viewer } from "@/src/publishing/visibility";
import { previewOf } from "@/src/story/prepared";
import { PROTAGONIST } from "@/src/story/pool";
import { titleSlug } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { ingestConfirmedBook } from "./rights-fixture";
import { shelvePlan } from "./shelf-fixture";
import { createTestDb } from "./test-db";

// The title of a story's first chapter is the one paid call a begin makes here, when the reader's terms differ from the title's
// own template. It is counted, and can be held open so that a second request for the same begin key runs while the first is
// still preparing its story.
const model = vi.hoisted(() => ({ titles: 0, entered: null as null | (() => void), hold: null as null | Promise<void> }));
vi.mock("@/src/story/telling/choices", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/choices")>()),
  titleChapter: vi.fn(async () => {
    model.titles += 1;
    model.entered?.();
    await model.hold;
    return { title: "Chapter one", callIds: [] };
  }),
  wordChoices: vi.fn(async () => {
    throw new Error("no choice is worded before its chapter is written");
  }),
}));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const viewpoint = { name: "Agnes Pell", about: "A typewriter girl at a City shipping office, who reads every letter she copies." };
const shelved = (title: string) => ({ ...placeholdered, title, telling: { mode: "close", viewpoints: [viewpoint], person: "third" } });
const reader: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a begin key's paid preparation", () => {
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

  /** Holds the begin lock a new story is created under, so requests that have passed the key check queue behind it; returns the release. */
  async function holdBeginLock(): Promise<() => Promise<void>> {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let taken!: () => void;
    const isTaken = new Promise<void>((resolve) => (taken = resolve));
    const holding = db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtext('edition-of-one:story-begin'))`.execute(trx);
      taken();
      await gate;
    });
    await isTaken;
    return async () => {
      release();
      await holding;
    };
  }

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

  it("gives a replayed begin key the story it already began, with no second preparation", async () => {
    const planId = await shelvePlan(db, worldId, shelved("Replayed Start"));
    const slug = titleSlug("Replayed Start", planId);
    const key = randomUUID();
    const first = await service.begin(slug, { tone: "wry" }, key);
    expect(first).toMatchObject({ ok: true });
    expect(await service.begin(slug, { tone: "wry" }, key)).toEqual(first);
    expect(model.titles).toBe(1);
  });

  it("lets two requests with one begin key race into one story and one paid preparation", async () => {
    const planId = await shelvePlan(db, worldId, shelved("Raced Start"));
    const slug = titleSlug("Raced Start", planId);
    const key = randomUUID();
    const entered = new Promise<void>((resolve) => (model.entered = resolve));
    let release!: () => void;
    model.hold = new Promise<void>((resolve) => (release = resolve));

    // Both requests pass the key check before either has a story, and queue behind the story-creation lock.
    const unlock = await holdBeginLock();
    const first = service.begin(slug, { tone: "wry" }, key);
    const replay = service.begin(slug, { tone: "wry" }, key);
    await pause(200);
    await unlock();
    // The first request is now in its paid call; the replay gets its turn while it is held there.
    await entered;
    await pause(200);
    release();
    const [began, replayed] = await Promise.all([first, replay]);

    expect(began).toMatchObject({ ok: true });
    expect(replayed).toEqual(began);
    expect(model.titles).toBe(1);
    expect(await reservedSpend(db)).toBe(0);
  });
});
