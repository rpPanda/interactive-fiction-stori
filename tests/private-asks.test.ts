// How an ask stands is told to the reader whose ask it is. An ask made from a reader's own world carries that world's title and
// words: anyone else who holds its key is answered as if no such ask had been made, and nothing is queued for them.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { WORLD_CLOSED } from "@/src/publishing/messages";
import type { Db } from "@/src/db";
import { askForTitle } from "@/src/story/ask";
import { PROTAGONIST } from "@/src/story/pool";
import { worldSlug } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

type TestReader = { id: string; kind: "user"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown, scheduled: 0, jar: new Map<string, string>() }));
vi.mock("next/navigation", () => ({ notFound: () => void 0, redirect: () => void 0 }));
vi.mock("next/server", () => ({ after: () => void mocked.scheduled++, connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("next/headers", async (original) => ({
  ...(await original<typeof import("next/headers")>()),
  cookies: async () => ({ get: (name: string) => (mocked.jar.has(name) ? { name, value: mocked.jar.get(name) } : undefined), set: (name: string, value: string) => void mocked.jar.set(name, value) }),
}));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));

const reader = (id: string): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false });
const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const planned = (title: string, surname: string) => ({
  ...placeholdered,
  title,
  cast: placeholdered.cast.map((c, i) => (i === 2 ? { ...c, name: `Mr. ${surname}` } : c)),
  telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" },
});

describe("how a request stands", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  const [owner, other] = ["userOwner", "userOther"];
  const keys = { private: randomUUID(), open: randomUUID() };
  let slug: string;

  const as = (id: string | null) => void (mocked.reader = id ? reader(id) : null);

  /** A reader's ask, planned and written into a title as the engine leaves it. */
  async function asked(readerId: string, key: string, title: string, surname: string) {
    expect(await askForTitle(db, w.worldId, key, Infinity, { readerId, keyOwner: null })).toMatchObject({ ok: true });
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(planned(title, surname)), world_seq: await pinFor(db, w.worldId) }).where("id", "=", row.id).execute();
    await writeTemplate(db, row.id);
  }

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db;
    (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
    (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
    w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    slug = (await worldSlug(db, w.worldId))!;
    await ensureReaderWorld(db, owner, w.worldId);
    await asked(owner, keys.private, "The Private One", "Ormerod");
    await asked("userNobodyYet", keys.open, "The Open One", "Pargeter");
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb;
    delete (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb;
    await testDb.drop();
  });

  it("tells the reader whose private ask it is, and tells no one else anything of it", async () => {
    const { askedStatus } = await import("@/app/w/actions");
    as(owner);
    expect(await askedStatus(keys.private)).toMatchObject({ status: "ready", title: { title: "The Private One" } });
    const unknown = (as(other), await askedStatus(randomUUID()));
    expect(unknown).toBeNull();
    const scheduled = mocked.scheduled;
    for (const who of [other, null]) {
      as(who);
      expect(await askedStatus(keys.private)).toEqual(unknown);
    }
    expect(mocked.scheduled).toBe(scheduled);
    // A request made for a reader with no world of their own is told to whoever asks, as it always was.
    as(other);
    expect(await askedStatus(keys.open)).toMatchObject({ status: "ready", title: { title: "The Open One" } });
  });

  it("returns a closed-world error for an existing ask", async () => {
    const { askedStatus } = await import("@/app/w/actions");
    as(owner);
    await db.updateTable("world").set({ visibility: "private" }).where("id", "=", w.worldId).execute();
    try {
      expect(await askedStatus(keys.private)).toEqual({ error: WORLD_CLOSED });
    } finally {
      await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    }
  });

  it("answers a key that names another reader's private request as an invalid one, and queues nothing for it", async () => {
    const { askForAnother } = await import("@/app/w/actions");
    const scheduled = mocked.scheduled;
    as(other);
    expect(await askForAnother(slug, keys.private)).toEqual({ error: "That request is not valid." });
    expect(mocked.scheduled).toBe(scheduled);
    // The owner asking again with their own key is the same request, and is told how it stands.
    as(owner);
    expect(await askForAnother(slug, keys.private)).toMatchObject({ status: "ready", title: { title: "The Private One" } });
  });

  it("looks the ask up once, scoped to the reader: an unknown key and another reader's private one are the same nothing, and the owner's is the row and its world's gate", async () => {
    const { askStanding } = await import("@/src/story/ask");
    for (const who of [other, null]) {
      expect(await askStanding(db, randomUUID(), who)).toBeNull();
      expect(await askStanding(db, keys.private, who)).toBeNull();
    }
    expect(await askStanding(db, keys.private, owner)).toMatchObject({ row: { world_id: w.worldId, reader_id: owner }, world: { visibility: "public", removed_at: null } });
    expect(await askStanding(db, keys.open, other)).toMatchObject({ row: { world_id: w.worldId } });
  });

  it("tells a reader nothing of a private ask that comes into being after they first asked about its key", async () => {
    const { askedStatus } = await import("@/app/w/actions");
    const key = randomUUID();
    as(other);
    expect(await askedStatus(key)).toBeNull();
    // The owner's ask is made under that key (another reader holding it is what leaves it open to being asked about): still nothing for the other reader, and nothing queued.
    await asked(owner, key, "Made After", "Quillfeather");
    const scheduled = mocked.scheduled;
    expect(await askedStatus(key)).toBeNull();
    expect(mocked.scheduled).toBe(scheduled);
    as(owner);
    expect(await askedStatus(key)).toMatchObject({ status: "ready", title: { title: "Made After" } });
  });

  it("tells a reader that an ask failed, and never why: the reason is for the operator", async () => {
    const { askedStatus } = await import("@/app/w/actions");
    const { askedTitle } = await import("@/src/story/ask");
    const key = randomUUID();
    await asked(owner, key, "Unreadable", "Quarrie");
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify({ ...planned("Unreadable", "Quarrie"), title: undefined }) }).where("begin_key", "=", `ask/${key}`).execute();
    as(owner);
    expect(await askedStatus(key)).toEqual({ status: "failed", startedAt: expect.any(Date) });
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed", why: "its plan no longer reads as a story plan" });
  });
});
