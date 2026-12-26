// RX-D2: a candidate's saved reading experience, and what publishing freezes from it. Nothing here reaches a model.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { authorExperienceAction, publishAuthorStoryAction, saveAuthorExperienceAction } from "@/app/worlds/author-story-actions";
import { knownGenre } from "@/lib/catalogue";
import { PUBLISHED } from "@/lib/published-looks";
import { effectForGenre } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { currentKitForWorld } from "@/src/looks/current";
import { publishCandidate, requestAuthorStory } from "@/src/story/author-story";
import { StoryPlan } from "@/src/story/plan";
import { PROTAGONIST } from "@/src/story/pool";
import { advanceAuthorStory } from "@/src/story/service";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { confirmFixtureBook, ingestConfirmedBook } from "./rights-fixture";
import { createTestDb } from "./test-db";

// Nothing here may reach a model: the planner and the writer are answered below.
vi.mock("@/src/story/planner", async (original) => ({
  ...(await original<typeof import("@/src/story/planner")>()),
  planStory: vi.fn(async () => ({ ok: true, plan: candidatePlan(), callIds: [] })),
}));
vi.mock("@/src/llm/call", () => ({ callStructured: vi.fn(async () => ({ ok: false, error: "stubbed", attemptIds: [] })) }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}), roleChoice: () => ({}) }));
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async (db: Db, k: { storyId: string; number: number; branch: string }) => {
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["The lamps went out on Brook Street at nine."]), complete: true, error: null, gate: "released" }).where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).execute();
  }),
}));

type TestReader = { id: string; kind: "user"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("@/src/identity/reader", async (original) => ({ ...(await original<typeof import("@/src/identity/reader")>()), currentReader: async () => mocked.reader }));

// The save floor, which a kit already logged may no longer pass: one test switches it on to publish against such a kit.
const floor = vi.hoisted(() => ({ rejecting: false }));
vi.mock("@/lib/kit", async (original) => {
  const actual = await original<typeof import("@/lib/kit")>();
  return { ...actual, checkKitForSave: (kit: Parameters<typeof actual.checkKitForSave>[0]) => (floor.rejecting ? { kit: null, problems: [{ field: "fonts", message: "This kit no longer passes the save floor." }] } : actual.checkKitForSave(kit)) };
});

const imageKinds = vi.hoisted(() => ({ override: null as string[] | null }));
const chapterOptions = vi.hoisted(() => ({ override: null as number[] | null }));
vi.mock("@/lib/experience-art", async (original) => {
  const actual = await original<typeof import("@/lib/experience-art")>();
  return {
    ...actual,
    selectedIllustrationChapterNumbers: (planned: number, kinds: readonly string[], enabled: boolean) =>
      chapterOptions.override ?? actual.selectedIllustrationChapterNumbers(planned, kinds, enabled),
  };
});
vi.mock("@/src/plates/style", async (original) => {
  const actual = await original<typeof import("@/src/plates/style")>();
  return {
    ...actual,
    styleAt: async (...args: Parameters<typeof actual.styleAt>) => {
      const style = await actual.styleAt(...args);
      return imageKinds.override ? { ...style, kinds: imageKinds.override as typeof style.kinds } : style;
    },
  };
});

const AUTHOR = "reading-experience-author";
const OTHER_AUTHOR = "reading-experience-other";
const actor = "author:test";
const premise = "A lodger who reads other people's letters";
const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const STALE = "This story changed. Reload the saved version before publishing.";
/** A draft that wears the world's own look: the server supplies the kit, so the kit the form sends is never used. */
const worldDraft = { version: 1, source: "world", recipe: null, kit: {}, interlude: "memory", effect: "lantern", interior: "existing", chapters: [], allowPronouns: false };

/** A plan the planner makes ahead: the protagonist is the placeholder and the viewpoint is the title's own, as shelf plans are. */
const candidatePlan = () => {
  const swapped = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Harriet Long").join(PROTAGONIST).split("Hester").join(PROTAGONIST).split("Harriet").join(PROTAGONIST));
  return { ...swapped, title: "A Candidate Asked For", telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A lodger." }], person: "third", span: null } };
};
const user = (id: string, flags: Partial<TestReader> = {}): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: false, ...flags });
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

describe("an author's reading experience for a candidate: saved, checked, and frozen at publication", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;

  const world = async (name: string) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name, owner_id: AUTHOR }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, id, "teens", actor);
    await markReady(db, id, actor);
    return id;
  };
  const readyCandidate = async (name: string) => {
    const worldId = await world(name);
    const made = await requestAuthorStory(db, worldId, AUTHOR, randomUUID(), premise);
    if (!made.ok) throw new Error("the request was refused");
    expect(await advanceAuthorStory(made.id)).toBe("done");
    return { worldId, id: made.id };
  };
  const candidateRow = (id: string) =>
    db.selectFrom("author_story").select(["world_seq", "plan", "genre", "story_id", "experience", "experience_revision", "published_at", "pool_id"]).where("id", "=", id).executeTakeFirstOrThrow();
  const titlesOf = (worldId: string) => db.selectFrom("story_plan_pool").select("id").where("world_id", "=", worldId).execute();
  const save = (worldId: string, id: string, expectedRevision: string, experience: unknown) =>
    saveAuthorExperienceAction(null, form({ worldId, storyId: id, expectedRevision, experience: JSON.stringify(experience) }));
  const publish = (worldId: string, id: string, experienceRevision?: string) =>
    publishAuthorStoryAction(null, form({ worldId, storyId: id, coverChoice: "without", ...(experienceRevision === undefined ? {} : { experienceRevision }) }));

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    for (const [id, siteKeys] of [[AUTHOR, true], [OTHER_AUTHOR, false]] as const) await db.insertInto("auth_user").values({ id, name: id, email: `${id}@example.test`, role: "author", site_keys: siteKeys }).execute();
    (globalThis as { viewerDb?: Db }).viewerDb = db;
    (globalThis as { storyDb?: Db }).storyDb = db;
    vi.stubEnv("WORLD_EDITING", "on");
  });
  afterAll(async () => {
    delete (globalThis as { viewerDb?: Db }).viewerDb;
    delete (globalThis as { storyDb?: Db }).storyDb;
    vi.unstubAllEnvs();
    await drop();
  });
  beforeEach(() => {
    mocked.reader = user(AUTHOR);
    imageKinds.override = null;
    chapterOptions.override = null;
    vi.stubEnv("MEMORY_ART_LIVE", "0");
  });

  it("shows a candidate's reading experience to its own author alone, with the world's kit at its pin", async () => {
    const { worldId, id } = await readyCandidate("Loader world");
    const row = await candidateRow(id);
    expect(await authorExperienceAction(worldId, id)).toMatchObject({
      id,
      title: "A Candidate Asked For",
      genre: knownGenre(row.genre),
      plannedChapters: StoryPlan.parse(row.plan).acts.length,
      saved: { experience: null, revision: 0, damaged: false },
      readOnlyReason: null,
    });
    expect((await authorExperienceAction(worldId, id))?.worldKit).toEqual(await currentKitForWorld(worldId, { seq: Number(row.world_seq), db }));

    const elsewhere = await world("Elsewhere world");
    mocked.reader = user("ordinary-reader", { isAuthor: false });
    expect(await authorExperienceAction(worldId, id)).toBeNull();
    expect(await save(worldId, id, "0", worldDraft)).toMatchObject({ ok: false });
    expect(await publishAuthorStoryAction(null, form({ worldId, storyId: id, coverChoice: "without" }))).toMatchObject({ ok: false });
    mocked.reader = user(OTHER_AUTHOR);
    expect(await authorExperienceAction(worldId, id)).toBeNull();
    expect(await save(worldId, id, "0", worldDraft)).toMatchObject({ ok: false });
    mocked.reader = user(AUTHOR);
    expect(await authorExperienceAction(elsewhere, id)).toBeNull();
    expect(await save(elsewhere, id, "0", worldDraft)).toEqual({ ok: false, error: "That story is not one of this world's." });
    expect(await candidateRow(id)).toMatchObject({ experience: null, experience_revision: 0, published_at: null });
  });

  it("saves at the revision its author loaded, lets the world's own kit stand whatever the form sent, and refuses a stale save even when two race", async () => {
    const { worldId, id } = await readyCandidate("Save world");
    expect(await save(worldId, id, "0", { ...worldDraft, kit: { name: "Forged look" }, effect: "lantern" })).toEqual({ ok: true, revision: 1 });
    expect(await save(worldId, id, "0", worldDraft)).toEqual({ ok: false, error: STALE });
    const view = await authorExperienceAction(worldId, id);
    expect(view?.saved).toEqual({ experience: { ...worldDraft, kit: view?.worldKit }, revision: 1, damaged: false, unavailable: false });

    const racing = await Promise.all([
      saveAuthorExperienceAction(null, form({ worldId, storyId: id, expectedRevision: "1", experience: JSON.stringify({ ...worldDraft, effect: "fog" }) })),
      saveAuthorExperienceAction(null, form({ worldId, storyId: id, expectedRevision: "1", experience: JSON.stringify({ ...worldDraft, effect: "candles" }) })),
    ]);
    expect(racing.filter((result) => result?.ok)).toHaveLength(1);
    expect(racing.filter((result) => result?.ok === false && result.error === STALE)).toHaveLength(1);
    expect(await candidateRow(id)).toMatchObject({ experience_revision: 2 });
  });

  it("refuses a draft that changes the world's own look, selects illustrations, or names a chapter the plan does not have, and saves nothing", async () => {
    const { worldId, id } = await readyCandidate("Checked draft world");
    imageKinds.override = ["place"];
    vi.stubEnv("MEMORY_ART_LIVE", "1");
    const plannedChapters = StoryPlan.parse((await candidateRow(id)).plan).acts.length;
    const worldKit = (await authorExperienceAction(worldId, id))?.worldKit;
    const custom = { version: 1, source: "custom", recipe: "quiet-reading", kit: worldKit, interlude: "quiet", effect: "still", interior: "off", chapters: [], allowPronouns: false };

    expect(await save(worldId, id, "0", { ...custom, kit: { ...worldKit, name: "Another look" } })).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.objectContaining({ field: "kit.name" })]) });
    expect(await save(worldId, id, "0", { ...custom, interior: "selected", chapters: [1] })).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.objectContaining({ field: "interior" })]) });
    expect(await save(worldId, id, "0", { ...custom, interior: "selected", chapters: [] })).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.objectContaining({ field: "chapters" })]) });
    expect(await save(worldId, id, "0", { ...custom, interior: "selected", chapters: [plannedChapters] })).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.objectContaining({ field: "chapters.0" })]) });
    expect(await candidateRow(id)).toMatchObject({ experience: null, experience_revision: 0 });
    expect(await save(worldId, id, "0", custom)).toEqual({ ok: true, revision: 1 });
  });

  it("offers nonfinal chapters only when the pinned style and server switch allow them, then rechecks on save and publish", async () => {
    const { worldId, id } = await readyCandidate("Selected illustration world");
    imageKinds.override = ["place", "memory"];
    const selected = { ...worldDraft, interior: "selected", chapters: [2] };

    expect((await authorExperienceAction(worldId, id))?.selectedIllustrationChapters).toEqual([]);
    expect(await save(worldId, id, "0", selected)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([expect.objectContaining({ field: "interior" })]),
    });

    vi.stubEnv("MEMORY_ART_LIVE", "1");
    chapterOptions.override = [1];
    expect((await authorExperienceAction(worldId, id))?.selectedIllustrationChapters).toEqual([1]);
    expect(await save(worldId, id, "0", selected)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([expect.objectContaining({ field: "chapters" })]),
    });
    chapterOptions.override = null;
    const view = await authorExperienceAction(worldId, id);
    expect(view?.selectedIllustrationChapters).toEqual([1, 2]);
    expect(await save(worldId, id, "0", selected)).toEqual({ ok: true, revision: 1 });

    vi.stubEnv("MEMORY_ART_LIVE", "0");
    expect((await authorExperienceAction(worldId, id))?.saved).toMatchObject({
      experience: expect.objectContaining({ interior: "selected", chapters: [2] }),
      damaged: false,
      unavailable: true,
    });
    expect(await publish(worldId, id, "1")).toEqual({
      ok: false,
      error: "Selected chapter illustrations are unavailable right now. Choose another picture mode and save it again before publishing.",
    });
    expect(await titlesOf(worldId)).toEqual([]);

    vi.stubEnv("MEMORY_ART_LIVE", "1");
    expect(await publish(worldId, id, "1")).toEqual({ ok: true, id });
    const [title] = await titlesOf(worldId);
    expect(await db.selectFrom("story_plan_pool_experience").select("experience").where("pool_id", "=", title.id).executeTakeFirstOrThrow()).toEqual({
      experience: expect.objectContaining({ interior: "selected", chapters: [2] }),
    });
    const frozen = await db.selectFrom("story_plan_pool_experience").select("experience").where("pool_id", "=", title.id).executeTakeFirstOrThrow();
    await db.updateTable("author_story").set({ experience: null }).where("id", "=", id).execute();
    vi.stubEnv("MEMORY_ART_LIVE", "0");
    expect((await authorExperienceAction(worldId, id))?.saved).toEqual({
      experience: frozen.experience,
      revision: 1,
      damaged: false,
      unavailable: false,
    });
  });

  it("refuses a save once its world is closed, has moved on from the candidate's pin, or has unconfirmed rights", async () => {
    const { worldId, id } = await readyCandidate("Open world check");
    await db.updateTable("world").set({ archived_at: new Date() }).where("id", "=", worldId).execute();
    expect(await save(worldId, id, "0", worldDraft)).toEqual({ ok: false, error: "This world is not open to new stories, so its reading experience cannot be changed now." });
    expect(await publish(worldId, id)).toEqual({ ok: false, error: "This world is not open to new stories. Check its Ready page before publishing this story." });
    expect((await authorExperienceAction(worldId, id))?.readOnlyReason).toContain("This world is not open to new stories.");
    await db.updateTable("world").set({ archived_at: null }).where("id", "=", worldId).execute();

    await db.updateTable("work").set({ rights_confirmed_by: null, rights_confirmed_at: null }).where("id", "=", workId).execute();
    expect(await save(worldId, id, "0", worldDraft)).toMatchObject({ ok: false, error: expect.stringContaining("not confirmed") });
    expect(await publish(worldId, id)).toEqual({
      ok: false,
      error: "The rights to this world's books are not confirmed. Confirm them under “Who can read it” before publishing this story.",
    });
    expect((await authorExperienceAction(worldId, id))?.readOnlyReason).toContain("Confirm the rights to");
    await confirmFixtureBook(db, workId);

    await applyEdits(db, worldId, [{ kind: "world.controls.set", controls: { genres: ["romance"] } }], actor);
    await applyEdits(db, worldId, [{ kind: "version.publish", label: "After a change" }], actor);
    expect(await save(worldId, id, "0", worldDraft)).toEqual({ ok: false, error: "The world changed since this story was asked for. Ask again." });
    expect((await authorExperienceAction(worldId, id))?.readOnlyReason).toContain("The world changed after this story was planned.");
    expect(await publish(worldId, id)).toEqual({ ok: false, error: "The world changed since this story was asked for. Ask again." });
    expect(await candidateRow(id)).toMatchObject({ experience: null, experience_revision: 0 });
  });

  it("publishes the saved draft as the title's own experience, refuses a publish from a stale or missing revision, and puts the title on the shelf once", async () => {
    const { worldId, id } = await readyCandidate("Publish draft world");
    expect(await save(worldId, id, "0", { ...worldDraft, effect: "fog" })).toEqual({ ok: true, revision: 1 });
    expect(await publish(worldId, id)).toEqual({ ok: false, error: STALE });
    expect(await publish(worldId, id, "0")).toEqual({ ok: false, error: STALE });
    expect(await titlesOf(worldId)).toEqual([]);

    expect(await publish(worldId, id, "1")).toEqual({ ok: true, id });
    const [title] = await titlesOf(worldId);
    expect(await db.selectFrom("story_plan_pool_experience").select("experience").where("pool_id", "=", title.id).executeTakeFirstOrThrow()).toEqual({ experience: expect.objectContaining({ source: "world", effect: "fog" }) });
    expect(await save(worldId, id, "1", worldDraft)).toEqual({ ok: false, error: "This story is already on the shelf, so its reading experience cannot change." });
    expect(await publish(worldId, id, "1")).toEqual({ ok: false, error: "This story is already on the shelf." });
    expect(await titlesOf(worldId)).toHaveLength(1);
  });

  it("publishes a candidate with no saved draft as the world's own reading experience, frozen at its pin", async () => {
    const { worldId, id } = await readyCandidate("Legacy publish world");
    const row = await candidateRow(id);
    const published = await publishCandidate(db, worldId, id, false);
    if (!published.ok) throw new Error("the candidate was not published");
    expect(await db.selectFrom("story_plan_pool").select(["plan", "story_id", "world_seq"]).where("id", "=", published.poolId).executeTakeFirstOrThrow()).toEqual({ plan: row.plan, story_id: row.story_id, world_seq: row.world_seq });
    expect(await db.selectFrom("story_plan_pool_experience").select("experience").where("pool_id", "=", published.poolId).executeTakeFirstOrThrow()).toEqual({
      experience: {
        version: 1,
        source: "world",
        recipe: null,
        kit: await currentKitForWorld(worldId, { seq: Number(row.world_seq), db }),
        interlude: "memory",
        effect: effectForGenre(knownGenre(row.genre)),
        interior: "existing",
        chapters: [],
        allowPronouns: false,
      },
    });
  });

  it("publishes without a snapshot when the inherited world snapshot no longer passes the save floor, unless a custom draft is saved", async () => {
    const plain = await readyCandidate("Floor plain world");
    const worldDrafted = await readyCandidate("Floor world draft world");
    const customDrafted = await readyCandidate("Floor custom draft world");
    expect(await save(worldDrafted.worldId, worldDrafted.id, "0", worldDraft)).toEqual({ ok: true, revision: 1 });
    const worldKit = (await authorExperienceAction(customDrafted.worldId, customDrafted.id))?.worldKit;
    expect(await save(customDrafted.worldId, customDrafted.id, "0", { version: 1, source: "custom", recipe: "quiet-reading", kit: worldKit, interlude: "quiet", effect: "still", interior: "off", chapters: [], allowPronouns: false })).toEqual({ ok: true, revision: 1 });

    floor.rejecting = true;
    try {
      expect(await publish(plain.worldId, plain.id)).toEqual({ ok: true, id: plain.id });
      expect(await publish(worldDrafted.worldId, worldDrafted.id, "1")).toEqual({ ok: true, id: worldDrafted.id });
      expect(await publish(customDrafted.worldId, customDrafted.id, "1")).toEqual({ ok: false, error: "The saved reading experience no longer checks, so this story cannot be published. Save it again." });
    } finally {
      floor.rejecting = false;
    }
    expect(await titlesOf(customDrafted.worldId)).toEqual([]);
    for (const { worldId } of [plain, worldDrafted]) {
      const [title] = await titlesOf(worldId);
      expect(await db.selectFrom("story_plan_pool_experience").select("pool_id").where("pool_id", "=", title.id).executeTakeFirst()).toBeUndefined();
    }
  });

  it("rolls the title, its frozen experience and the candidate's publication back together when the experience cannot be written", async () => {
    const { worldId, id } = await readyCandidate("Rollback world");
    await sql`create function refuse_snapshot() returns trigger language plpgsql as $$ begin raise exception 'snapshot refused'; end $$`.execute(db);
    await sql`create trigger refuse_snapshot before insert on story_plan_pool_experience for each row execute function refuse_snapshot()`.execute(db);
    try {
      await expect(publishCandidate(db, worldId, id, false)).rejects.toThrow("snapshot refused");
      expect(await titlesOf(worldId)).toEqual([]);
      expect(await db.selectFrom("author_story").select(["published_at", "pool_id"]).where("id", "=", id).executeTakeFirstOrThrow()).toEqual({ published_at: null, pool_id: null });
    } finally {
      await sql`drop trigger refuse_snapshot on story_plan_pool_experience`.execute(db);
      await sql`drop function refuse_snapshot()`.execute(db);
    }
    expect(await publishCandidate(db, worldId, id, false)).toMatchObject({ ok: true });
    expect(await titlesOf(worldId)).toHaveLength(1);
  });
});
