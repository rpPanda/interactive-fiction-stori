// H1: an author publishes a version of the world; new stories pin to it, edits after it reach no story until the next
// publish, and a rollback is the earlier version published again.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { createStory } from "@/src/story/store";
import { loadWorldMaterial } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { replay } from "@/src/world/reducer";
import { pinFor, publishedVersions, snapshotAt } from "@/src/world/snapshot";
import { show } from "./show-page";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

type TestReader = { id: string; kind: "user"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));

const user = (id: string, flags: Partial<TestReader> = {}): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: false, ...flags });
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let world: Awaited<ReturnType<typeof buildWorld>>;
const saved = { DATABASE_URL: process.env.DATABASE_URL, WORLD_EDITING: process.env.WORLD_EDITING };

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  process.env.DATABASE_URL = testDb.url;
  world = await buildWorld(db);
  for (const id of ["owner", "stranger"]) await db.insertInto("auth_user").values({ id, name: id, email: `${id}@example.com`, role: "author", site_keys: false }).execute();
  await db.updateTable("world").set({ owner_id: "owner" }).where("id", "=", world.worldId).execute();
});
afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});
beforeEach(() => {
  process.env.WORLD_EDITING = "on";
  mocked.reader = null;
});

const describeHarrow = (description: string) => applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.harrow, description }], world.actor);
const publish = (label: string, of?: number) => applyEdits(db, world.worldId, [{ kind: "version.publish", label, ...(of ? { of } : {}) }], world.actor);
const harrowIn = async (seq: number) => (await loadWorldMaterial(db, world.worldId, seq)).characters.find((c) => c.name === "Captain Harrow")?.description;

describe("publishing a version", () => {
  let first: number;
  let second: number;

  it("pins a new story to the published version, and edits after it reach no story until the next publish", async () => {
    expect((await describeHarrow("Version one.")).rejected).toEqual([]);
    const published = await publish("First read-through");
    expect(published.rejected).toEqual([]);
    first = published.applied[0].seq;
    expect(await pinFor(db, world.worldId)).toBe(first);

    expect((await describeHarrow("Edited after publishing.")).rejected).toEqual([]);
    expect(await pinFor(db, world.worldId)).toBe(first);
    const begun = await createStory(db, world.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    const story = await db.selectFrom("story").select("world_seq").where("id", "=", begun).executeTakeFirstOrThrow();
    expect(Number(story.world_seq)).toBe(first);
    expect(await harrowIn(Number(story.world_seq))).toBe("Version one.");
    expect((await loadWorldMaterial(db, world.worldId)).characters.find((c) => c.name === "Captain Harrow")?.description).toBe("Edited after publishing.");

    second = (await publish("Second pass")).applied[0].seq;
    expect(await pinFor(db, world.worldId)).toBe(second);
    // The story begun before keeps the version it began with.
    expect(await harrowIn(Number(story.world_seq))).toBe("Version one.");
    expect(await harrowIn(second)).toBe("Edited after publishing.");
  });

  it("refuses to publish when nothing has changed since the version in use", async () => {
    const again = await publish("Same again");
    expect(again.applied).toEqual([]);
    expect(again.rejected[0].reason).toMatch(/nothing has changed/);
  });

  it("lists the published versions newest first, with the one in use marked", async () => {
    expect((await publishedVersions(db, world.worldId)).map((v) => [v.seq, v.label, v.inUse])).toEqual([
      [second, "Second pass", true],
      [first, "First read-through", false],
    ]);
  });

  it("rolls back by publishing the earlier version again: stories pin to it, the log keeps everything, and a later publish moves on", async () => {
    const opsBefore = (await loadOperations(db, world.worldId)).length;
    const back = await publish("Back to First read-through", first);
    expect(back.rejected).toEqual([]);
    expect(await pinFor(db, world.worldId)).toBe(first);
    expect(await harrowIn(await pinFor(db, world.worldId))).toBe("Version one.");
    expect((await loadOperations(db, world.worldId)).length).toBe(opsBefore + 1);
    expect(replay(await loadOperations(db, world.worldId)).versions.map((v) => v.of ?? null)).toEqual([null, null, first]);
    // A rollback makes no version of its own; it changes which one is in use.
    expect((await publishedVersions(db, world.worldId)).map((v) => [v.label, v.inUse])).toEqual([["Second pass", false], ["First read-through", true]]);
    expect((await snapshotAt(db, world.worldId, first)).state.versions).toEqual([{ label: "First read-through", seq: first }]);

    // The draft still has the edits, so publishing it again is allowed, and rolling forward is a rollback to the later version.
    const forward = await publish("Back to Second pass", second);
    expect(forward.rejected).toEqual([]);
    expect(await pinFor(db, world.worldId)).toBe(second);
  });

  it("refuses a rollback to something that is not a published version, or to the version already in use", async () => {
    const inUse = await publish("Back to Second pass", second);
    expect(inUse.rejected[0].reason).toMatch(/already the one in use/);
    for (const of of [first + 1, 1, 999_999]) {
      const refused = await publish("Back to nowhere", of);
      expect(refused.rejected[0].reason, String(of)).toMatch(/did not publish a version/);
    }
    expect(await pinFor(db, world.worldId)).toBe(second);
  });
});

describe("the publish actions", () => {
  const as = (who: TestReader | null) => void (mocked.reader = who);
  const count = async () => (await loadOperations(db, world.worldId)).length;

  it("let the world's owner publish and roll back, and refuse everyone else without writing anything", async () => {
    const { publishVersion, rollBackToVersion } = await import("@/app/worlds/ready-actions");
    await describeHarrow("A change worth publishing.");
    const before = await count();
    const fields = { worldId: world.worldId, label: "Owner's version" };

    // Nobody signed in, a reader, another author, editing off: all refused, nothing written.
    as(null);
    expect((await publishVersion(null, form(fields)))?.ok).toBe(false);
    as(user("owner", { isAuthor: false }));
    expect((await publishVersion(null, form(fields)))?.ok).toBe(false);
    as(user("stranger"));
    expect((await publishVersion(null, form(fields)))?.ok).toBe(false);
    expect((await rollBackToVersion(null, form({ worldId: world.worldId, version: "1" })))?.ok).toBe(false);
    as(user("owner"));
    process.env.WORLD_EDITING = "off";
    expect((await publishVersion(null, form(fields)))?.ok).toBe(false);
    process.env.WORLD_EDITING = "on";
    expect(await count()).toBe(before);

    expect(await publishVersion(null, form({ worldId: world.worldId, label: "  " }))).toMatchObject({ ok: false, error: expect.stringContaining("Give this version a name") });
    expect(await publishVersion(null, form(fields))).toEqual({ ok: true });
    const mine = (await publishedVersions(db, world.worldId))[0];
    expect(mine).toMatchObject({ label: "Owner's version", inUse: true });
    expect(await pinFor(db, world.worldId)).toBe(mine.seq);
    // Its snapshot is kept already: no reader waits to have it made.
    expect((await db.selectFrom("world_snapshot").select("seq").where("world_id", "=", world.worldId).where("seq", "=", String(mine.seq)).execute()).length).toBe(1);

    // Nothing changed since, so a second publish says why.
    expect(await publishVersion(null, form({ worldId: world.worldId, label: "Again" }))).toEqual({ ok: false, error: "Nothing has changed since the version in use was published." });

    const earlier = (await publishedVersions(db, world.worldId)).find((v) => v.label === "First read-through")!;
    expect(await rollBackToVersion(null, form({ worldId: world.worldId, version: String(earlier.seq) }))).toEqual({ ok: true });
    expect(await pinFor(db, world.worldId)).toBe(earlier.seq);
    expect(await rollBackToVersion(null, form({ worldId: world.worldId, version: "999999" }))).toEqual({ ok: false, error: "That is not a version you published." });
  });
});

describe("the Ready page", () => {
  it("explains versions in one sentence, and says which version new stories read and that later changes are not in it", async () => {
    mocked.reader = user("owner");
    const page = await show(() => import("@/app/worlds/[worldId]/ready/page"), { params: Promise.resolve({ worldId: world.worldId }), searchParams: Promise.resolve({}) });
    expect(page).toContain("Stories you begin from now read the version you published last, and a story already begun keeps the one it began with.");
    // The last thing done was a rollback to the first version, so its name is the one in use and the draft is ahead of it.
    expect(page.replace(/\s+/g, " ")).toContain("You have changed Quell since “First read-through” ; no new story reads those changes until you publish.");
    expect(page).not.toContain("Nothing is published yet");
  });
});
