// Engine H: what an author sets reaches the story. Defaults and limits (H4), fixed facts and lore rules (H2), the title desk (H5)
// and the actions' authorization. Models are mocked; what is tested is where each control lands: the plan's settings, the
// cast the planner may use, the shelf a reader sees, and who may do what.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestConfirmedBook } from "./rights-fixture";
import type { Db } from "@/src/db";
import { newShareKey } from "@/src/publishing/visibility";
import { callStructured } from "@/src/llm/call";
import { castProblems } from "@/src/story/book";
import { DEFAULT_CAST } from "@/src/story/cast-policy";
import { loadCastingMaterial } from "@/src/story/casting";
import type { StoryTags } from "@/src/story/tags";
import { allowedGenres } from "@/src/story/genres";
import { flagChapter, flaggedIn } from "@/src/story/checks/flags";
import { limitProblems } from "@/src/story/limits";
import { narrationFor, planAhead, planAsked, planFromPremise, PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { planStory } from "@/src/story/planner";
import { titleBySlug, deskTitles, findTitle, titlesInWorld } from "@/src/story/titles";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { loadWorldMaterial } from "@/src/story/world";
import { briefFor } from "@/src/story/director";
import { emptyStory } from "@/src/story/state";
import { chapterContext, voiceProfile } from "@/src/story/telling/context";
import { writerPrompt } from "@/src/story/telling/prompt";
import { controlsAt, controlsFor, deskOf } from "@/src/world/controls-read";
import { applyEdits } from "@/src/world/edits";
import type { WorldControls } from "@/src/world/operations";
import { markReady, setRating } from "@/src/world/ready";
import { shelvePlan } from "./shelf-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

type TestReader = { id: string; kind: "user" | "anonymous"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };

const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/headers", async (original) => ({
  ...(await original<typeof import("next/headers")>()),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));
// No model is reached: the planner and every check read a scripted answer.
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));
vi.mock("@/src/story/planner", async (original) => ({ ...(await original<typeof import("@/src/story/planner")>()), planStory: vi.fn() }));
const coverLeaks = vi.hoisted(() => vi.fn());
vi.mock("@/src/story/leaks", async (original) => ({ ...(await original<typeof import("@/src/story/leaks")>()), coverLeaks }));

const call = vi.mocked(callStructured);
const planner = vi.mocked(planStory);
const look = Object.values(PUBLISHED)[0];
const actor = "author:test";
const user = (id: string, flags: Partial<Pick<TestReader, "isSuperadmin">> = {}): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: true, ...flags });
const ids = { owner: "userOwner", reader: "userReader", other: "userOther", admin: "userAdmin" };
const as = (who: keyof typeof ids | null) => void (mocked.reader = who ? user(ids[who], { isSuperadmin: who === "admin" }) : null);
const PLANNED_TAGS: StoryTags = {
  kind: ["Whodunit"],
  moods: ["Wry", "Hopeful"],
  pace: ["Steady"],
  era: ["Victorian"],
  setting: ["City"],
  themes: ["Loyalty"],
  bonds: [],
  tropes: [],
  plot: [],
  stakes: ["A fortune or livelihood"],
  protagonist: [],
  structure: [],
  ending: ["Bittersweet"],
  notices: [],
};
const AUTHOR_TAGS: StoryTags = {
  kind: ["Magic system"],
  moods: ["Tense", "Tender"],
  pace: ["Fast"],
  era: ["Future"],
  setting: ["Coast or island"],
  themes: ["Ambition"],
  bonds: ["Old friends"],
  tropes: ["Found family"],
  plot: [],
  stakes: ["Freedom"],
  protagonist: [],
  structure: ["Several endings"],
  ending: ["Happy"],
  notices: ["Violence (not graphic)"],
};

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const saved = { WORLD_EDITING: process.env.WORLD_EDITING, STORY_BEGINS_PER_HOUR: process.env.STORY_BEGINS_PER_HOUR };

const personalised = (title: string, over: Record<string, unknown> = {}) => {
  const copy = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  return { ...copy, title, telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" }, ...over };
};

let bookId = "";
/** A ready world whose owner is `ids.owner`, built from the one book, with a look. */
async function readyWorld(name: string, visibility: "private" | "public" = "public") {
  const id = randomUUID();
  await db.insertInto("world").values({ id, name, owner_id: ids.owner, share_key: newShareKey() }).execute();
  await db.insertInto("world_source").values({ world_id: id, work_id: bookId, publication_order: 1, in_world_order: 1 }).execute();
  await db.updateTable("world").set({ visibility }).where("id", "=", id).execute();
  await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
  await setRating(db, id, "teens", actor);
  await markReady(db, id, actor);
  return id;
}

const setControls = async (worldId: string, controls: WorldControls) => {
  const { rejected } = await applyEdits(db, worldId, [{ kind: "world.controls.set", controls }], actor);
  return rejected.map((r) => r.reason);
};

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
  process.env.WORLD_EDITING = "on";
  process.env.STORY_BEGINS_PER_HOUR = "1000";
  for (const [key, id] of Object.entries(ids)) {
    await db.insertInto("auth_user").values({ id, name: key, email: `${key}@example.com`, role: key === "admin" ? "superadmin" : "author", site_keys: true }).execute();
  }
  bookId = (await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "shared-book", rightsBasis: "public_domain_us" })).workId;
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  delete (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb;
  delete (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb;
  await testDb.drop();
});

beforeEach(() => {
  call.mockReset();
  planner.mockReset();
  coverLeaks.mockReset();
  as(null);
});

describe("the world's defaults and limits are operations of its log", () => {
  it("refuses what cannot be true of the world, and says nothing changed for what is already so", async () => {
    const world = await buildWorld(db);
    const { agnes, lantern } = world.id;
    expect(await setControls(world.worldId, { limits: [{ entityId: randomUUID(), rule: "never-appears" }] })).toEqual([expect.stringMatching(/not an active entity/)]);
    expect(await setControls(world.worldId, { limits: [{ entityId: lantern, rule: "never-appears" }] })).toEqual([expect.stringMatching(/./)]);
    expect(await setControls(world.worldId, { firmness: "fixed", canon: "depart" })).toEqual([expect.stringMatching(/does not allow/)]);
    expect(await setControls(world.worldId, { firmness: "derailed", canon: "depart", tone: "wry", limits: [{ entityId: agnes, rule: "never-culprit" }] })).toEqual([]);
    expect(await setControls(world.worldId, { firmness: "derailed", canon: "depart", tone: "wry", limits: [{ entityId: agnes, rule: "never-culprit" }] })).toEqual(["nothing changed"]);
    // Empty settings are left out, so taking everything back is one value.
    expect(await setControls(world.worldId, { genres: [], approval: false })).toEqual([]);
    expect(await controlsAt(db, world.worldId, null)).toEqual({});
  });

  it("reaches new stories with the version they pin, not before", async () => {
    const id = await readyWorld("Pinned");
    expect(await setControls(id, { tone: "dark" })).toEqual([]);
    await applyEdits(db, id, [{ kind: "version.publish", label: "One" }], actor);
    expect((await controlsFor(db, id)).tone).toBe("dark");
    expect(await setControls(id, { tone: "light" })).toEqual([]);
    expect((await controlsFor(db, id)).tone).toBe("dark");
    expect((await controlsAt(db, id, null)).tone).toBe("light");
    await applyEdits(db, id, [{ kind: "version.publish", label: "Two" }], actor);
    expect((await controlsFor(db, id)).tone).toBe("light");
  });

  it("limits the genres a world offers, the default first", async () => {
    const id = await readyWorld("Genres");
    expect((await allowedGenres(db, id)).length).toBeGreaterThan(1);
    await setControls(id, { genres: ["romance"] });
    expect(await allowedGenres(db, id)).toEqual(["romance"]);
    await setControls(id, { genres: ["romance", "mystery"] });
    expect((await allowedGenres(db, id))[0]).toBe("mystery");
  });
});

describe("defaults flow into planning and beginning", () => {
  it("passes the published author direction to each short-story planning path", async () => {
    const id = await readyWorld("Directed");
    await setControls(id, { intentions: { text: "Let trust develop slowly." } });
    await applyEdits(db, id, [{ kind: "version.publish", label: "One" }], actor);
    await setControls(id, { intentions: { text: "Something else." } });
    planner.mockResolvedValue({ ok: false, problems: ["stub"], callIds: [] });

    await planAhead(db, id);
    await planFromPremise(db, id, "A missing letter.");
    await planAsked(db, randomUUID(), id, undefined, "short");
    expect(planner).toHaveBeenCalledTimes(3);
    for (const [, input] of planner.mock.calls) {
      expect(input.intentions).toMatchObject({ text: "Let trust develop slowly.", withheld: false });
    }
  });

  it("plans a shelf title under the author's tone, closeness and cast presence", async () => {
    const id = await readyWorld("Planned");
    await setControls(id, { tone: "wry", canon: "depart", firmness: "derailed", cast: { default: "leads-central", presence: {} } });
    planner.mockResolvedValue({ ok: false, problems: ["stub"], callIds: [] });
    expect(await planAhead(db, id)).toBe(false);
    const input = planner.mock.calls.at(-1)![1];
    expect(input.settings).toMatchObject({ tone: "wry", canon: "depart", cast: { default: "leads-central" } });
  });

  it("refuses a reader's ask for a closeness the world's firmness does not open", async () => {
    const id = await readyWorld("Firm");
    await setControls(id, { firmness: "fixed" });
    const result = await planAsked(db, randomUUID(), id, "after");
    expect(result).toEqual({ ok: false, problems: [expect.stringMatching(/has not opened stories at that closeness/)] });
    expect(planner).not.toHaveBeenCalled();
  });

  it("begins a reader who chose nothing at the author's closeness and mood, and refuses one outside the firmness", async () => {
    const id = await readyWorld("Begun");
    const planId = await shelvePlan(db, id, personalised("The Open Door"));
    const plain = await startFromTitle(db, planId, {}, randomUUID());
    expect((await loadStory(db, (plain as { storyId: string }).storyId)).settings).toMatchObject({ canon: "keep", tone: "tense" });
    await setControls(id, { tone: "light", canon: "depart", firmness: "derailed" });
    const planTwo = await shelvePlan(db, id, personalised("The Shut Door"));
    const oldTemplateId = (await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", planTwo).executeTakeFirstOrThrow()).story_id!;
    const oldTemplate = await loadStory(db, oldTemplateId);
    if (!oldTemplate.plan || !oldTemplate.settings) throw new Error("shelf template has no story start");
    const templateId = await createStory(db, id, {
      kind: "story.start",
      plan: oldTemplate.plan,
      settings: { ...oldTemplate.settings, canon: "depart" },
    }, "shelf");
    const opening = await db.selectFrom("story_chapter").select(["brief", "title", "paragraphs", "complete", "gate"]).where("story_id", "=", oldTemplateId).where("number", "=", 1).where("branch", "=", "").executeTakeFirstOrThrow();
    await db.insertInto("story_chapter").values({
      story_id: templateId,
      number: 1,
      branch: "",
      brief: JSON.stringify(opening.brief),
      title: opening.title,
      paragraphs: JSON.stringify(opening.paragraphs),
      complete: opening.complete,
      gate: opening.gate,
    }).execute();
    const offer = oldTemplate.offered[1];
    if (!offer) throw new Error("shelf template has no first-chapter offer");
    await appendStoryOperations(db, templateId, [{ kind: "choice.offer", after: 1, choices: offer }], "director");
    await db.updateTable("story_plan_pool").set({ story_id: templateId }).where("id", "=", planTwo).execute();
    const begun = await startFromTitle(db, planTwo, {}, randomUUID());
    const begunId = (begun as { storyId: string }).storyId;
    expect((await loadStory(db, begunId)).settings).toMatchObject({ canon: "depart" });
    expect(await db.selectFrom("story_chapter").select(["complete", "paragraphs"]).where("story_id", "=", begunId).where("number", "=", 1).where("branch", "=", "").executeTakeFirst()).toMatchObject({
      complete: true,
      paragraphs: opening.paragraphs,
    });
    await setControls(id, { firmness: "fixed", canon: undefined });
    const fallback = await startFromTitle(db, planTwo, {}, randomUUID());
    if (!("storyId" in fallback)) throw new Error(`title did not use the allowed default: ${fallback.none}`);
    expect((await loadStory(db, fallback.storyId)).settings).toMatchObject({ canon: "keep" });
    expect(await db.selectFrom("story_chapter").select("number").where("story_id", "=", fallback.storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirst()).toBeUndefined();
    expect(await startFromTitle(db, planTwo, { canon: "depart" }, randomUUID())).toEqual({ none: "terms" });
  });

  it("drops a voice the author did not allow, as a voice no pack has", () => {
    const plan = personalised("x") as never;
    const asked = { author: "gothic", person: "third" } as const;
    expect(narrationFor(plan, asked)?.author).toBe("gothic");
    expect(narrationFor(plan, asked, ["comic"])?.author).toBeUndefined();
  });
});

describe("a limit on a character", () => {
  it("keeps one who never appears out of the planner's lists and every name the story may use", async () => {
    const world = await buildWorld(db);
    expect(await setControls(world.worldId, { limits: [{ entityId: world.id.agnes, rule: "never-appears" }, { entityId: world.id.harrow, rule: "never-culprit" }] })).toEqual([]);
    const material = await loadCastingMaterial(db, world.worldId);
    expect(material.candidates.map((c) => c.name)).not.toContain("Agnes Pell");
    expect(material.candidates.map((c) => c.name)).toContain("Captain Harrow");
    expect(material.later).toContain("Agnes Pell");
    expect((await loadWorldMaterial(db, world.worldId)).characters.map((c) => c.name)).not.toContain("Agnes Pell");
  });

  it("refuses a plan that makes the one ruled out the answer, or casts the one who never appears", () => {
    const limits = [
      { name: "Captain Harrow", rule: "never-culprit" as const },
      { name: "Agnes Pell", rule: "never-appears" as const },
    ];
    const plan = {
      cast: [
        { key: "harrow", name: "Captain Harrow", worldName: "Captain Harrow" },
        { key: "agnes", name: "Mrs Pell", worldName: "Agnes Pell" },
        { key: "cole", name: "Cole", worldName: null },
      ],
      threads: [{ answer: { target: "harrow" } }],
    };
    expect(limitProblems(plan, limits)).toEqual([expect.stringMatching(/"Captain Harrow" cannot be the one the story's answer names/), expect.stringMatching(/"Mrs Pell" is kept out of every story/)]);
    expect(limitProblems({ ...plan, threads: [{ answer: { target: "cole" } }] }, limits)).toHaveLength(1);
    expect(limitProblems(plan, undefined)).toEqual([]);
    // castProblems holds a new plan to them; a replay (no rules) is not.
    const material = { candidates: [], bonds: [], limits } as never;
    expect(castProblems(plan as never, material, { roles: [], policy: DEFAULT_CAST }).some((p) => /cannot be the one the story's answer names/.test(p))).toBe(true);
    expect(castProblems(plan as never, material).some((p) => /cannot be the one/.test(p))).toBe(false);
  });
});

describe("fixed facts and lore rules", () => {
  it("refuses a new plan that contradicts what the author fixed, and keeps one that does not", async () => {
    const world = await buildWorld(db);
    await applyEdits(db, world.worldId, [{ kind: "look.set", look, source: "published" }], actor);
    const plan = personalised("The Lamps");
    planner.mockResolvedValue({ ok: true, plan, callIds: [] });
    const verdict = (contradicts: boolean) => ({ ok: true, output: { facts: [{ index: 0, reasoning: "Agnes Pell and the lamps.", contradicts, quote: contradicts ? "Agnes Pell" : "" }] }, callId: "c", costUsd: 0, attemptIds: ["c"] }) as never;
    call.mockResolvedValueOnce(verdict(true));
    expect(await planAhead(db, world.worldId)).toBe(false);
    expect(await db.selectFrom("story_plan_pool").select("id").where("world_id", "=", world.worldId).execute()).toEqual([]);
    call.mockResolvedValueOnce(verdict(false));
    expect(await planAhead(db, world.worldId)).toBe(true);
    // The check has a deadline: the call is given a signal that is cut off.
    expect((call.mock.calls[0][0] as { signal?: AbortSignal }).signal).toBeInstanceOf(AbortSignal);
    // The one fact the plan touches was asked about, as data.
    expect((call.mock.calls[0][2] as { facts: { text: string }[] }).facts).toEqual([{ kind: "invariant", text: "Agnes Pell keeps the lamps" }]);
  });

  it("leaves the writer's prompt of a story begun before the controls byte for byte as it was, lore-bearing world or not", async () => {
    const world = await buildWorld(db);
    const lore = await loadWorldMaterial(db, world.worldId);
    expect(lore.rules).toEqual(["Nobody answers a knock after dark"]);
    const prompt = (material: typeof lore, settings: typeof SETTINGS & { outputCheck?: true }) => {
      const state = { ...emptyStory(), plan: PLAN, settings };
      const p = writerPrompt(chapterContext(state, briefFor(state), material, [], "This is the first chapter.", false));
      return { hash: createHash("sha256").update(p.system).update("\0").update(p.prompt).digest("hex"), text: p.prompt };
    };
    const legacy = prompt({ ...lore, rules: undefined }, SETTINGS);
    expect(prompt(lore, SETTINGS).hash).toBe(legacy.hash);
    expect(legacy.text).not.toContain("How this world works");
    const fresh = prompt(lore, { ...SETTINGS, outputCheck: true });
    expect(fresh.text).toContain("How this world works: Nobody answers a knock after dark");
    expect(fresh.hash).not.toBe(legacy.hash);
  });

  it("gives the writer's voice sheet the rules that only shape the telling", async () => {
    const world = await buildWorld(db);
    const material = await loadWorldMaterial(db, world.worldId);
    expect(material.rules).toEqual(["Nobody answers a knock after dark"]);
    expect(voiceProfile(material, true)).toContain("How this world works: Nobody answers a knock after dark");
    expect(voiceProfile(material)).not.toContain("How this world works");
  });
});

describe("the title desk", () => {
  let worldId = "";
  let slug = "";
  let planId = "";
  beforeAll(async () => {
    worldId = await readyWorld("Desk");
    planId = await shelvePlan(db, worldId, personalised("Tale of the Desk", { tags: PLANNED_TAGS }));
    slug = (await titlesInWorld(db, worldId))[0].slug;
  });

  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  const decide = async (status: string) => (await import("@/app/worlds/desk-actions")).decideTitle(null, form({ worldId, planId, status }));
  const copy = async (fields: Record<string, string>) => (await import("@/app/worlds/desk-actions")).changeBackCover(null, form({ worldId, planId, ...fields }));
  const changeTags = async (tags: unknown) => (await import("@/app/worlds/desk-actions")).changeTags(null, form({ worldId, planId, tags: JSON.stringify(tags) ?? "" }));
  const changeTagFields = async (tags: Record<string, string[]>) => {
    const submitted = form({ worldId, planId });
    for (const [key, values] of Object.entries(tags)) for (const value of values) submitted.append(key, value);
    return (await import("@/app/worlds/desk-actions")).changeTags(null, submitted);
  };
  const restoreTags = async () => (await import("@/app/worlds/desk-actions")).changeTags(null, form({ worldId, planId, restore: "1" }));

  it("lists in a reader's shelf only the stories the shelf would take, by their first chapter's gate", async () => {
    const { shelvable } = await import("@/src/story/desk");
    const story = async (settings: object, chapter: { gate: string | null; error?: string; paragraphs?: string[] }) => {
      const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, ...settings } }, "reader");
      await db.updateTable("story").set({ reader_id: ids.reader }).where("id", "=", storyId).execute();
      await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify({}), title: "One", paragraphs: JSON.stringify(chapter.paragraphs ?? ["Written."]), complete: true, error: chapter.error ?? null, gate: chapter.gate }).execute();
      return storyId;
    };
    const released = await story({ outputCheck: true }, { gate: "released" });
    const older = await story({}, { gate: null });
    await story({ outputCheck: true }, { gate: null });
    await story({}, { gate: null, error: "could not be checked" });
    await story({ outputCheck: true }, { gate: "released", paragraphs: [] });
    expect((await shelvable(db, worldId, ids.reader)).map((s) => s.storyId).sort()).toEqual([released, older].sort());
  });

  it("is for the world's owner and an admin: anyone else is told they cannot find it", async () => {
    for (const who of [null, "other", "reader"] as const) {
      as(who);
      expect(await decide("unlisted")).toEqual({ ok: false, error: expect.stringMatching(/can't find this world|Sign in/) });
    }
    expect(await deskOf(db, worldId)).toEqual({});
    as("owner");
    expect(await decide("approved")).toEqual({ ok: true });
    as("admin");
    expect(await decide("")).toEqual({ ok: true });
    expect(await deskOf(db, worldId)).toEqual({});
  });

  it("takes a title off the shelf at once, and puts it back", async () => {
    as("owner");
    expect(await decide("unlisted")).toEqual({ ok: true });
    expect((await titlesInWorld(db, worldId)).map((t) => t.slug)).toEqual([]);
    expect(await titleBySlug(db, slug)).toBeNull();
    expect((await deskTitles(db, worldId))[0]).toMatchObject({ planId, state: "unlisted", why: "you took it off the shelf" });
    expect(await decide("unlisted")).toEqual({ ok: false, error: "It is already so." });
    expect(await decide("")).toEqual({ ok: true });
    expect((await titlesInWorld(db, worldId)).map((t) => t.slug)).toEqual([slug]);
  });

  it("holds new titles for approval when the author asked, and lists only the approved", async () => {
    as("owner");
    await setControls(worldId, { approval: true });
    expect(await titlesInWorld(db, worldId)).toEqual([]);
    expect((await deskTitles(db, worldId))[0]).toMatchObject({ state: "approval", why: "it waits for your approval" });
    expect(await decide("approved")).toEqual({ ok: true });
    expect((await titlesInWorld(db, worldId)).map((t) => t.slug)).toEqual([slug]);
    await setControls(worldId, { approval: false });
    expect(await decide("")).toEqual({ ok: true });
  });

  it("changes the back cover only with words that pass the spoiler checks, and readers see the author's words", async () => {
    as("owner");
    const words = { blurb: "A copyist, a locked room and a Saturday deadline.", stakes: "Her place and her brother's school fees." };
    coverLeaks.mockResolvedValueOnce({ problems: ["the cast sheets, action wording or cover give the solution away (\"x\"): it names him"], callIds: [] });
    expect(await copy(words)).toEqual({ ok: false, error: expect.stringMatching(/give the story away/) });
    expect(await deskOf(db, worldId)).toEqual({});
    // A check that cannot be made, or hangs past its deadline, keeps nothing: the words are not kept.
    coverLeaks.mockResolvedValueOnce({ problems: ["the spoiler check failed: aborted"], callIds: [] });
    expect(await copy(words)).toEqual({ ok: false, error: expect.stringMatching(/could not be checked just now, so they were not kept/) });
    expect(coverLeaks.mock.calls.at(-1)![3]).toBeInstanceOf(AbortSignal);
    expect(await deskOf(db, worldId)).toEqual({});
    coverLeaks.mockClear();
    // Code's own check comes first: words that repeat what the story keeps are refused without a model call.
    const secret = PLAN.threads[0].answer.text;
    expect(await copy({ ...words, blurb: secret })).toEqual({ ok: false, error: expect.stringMatching(/give away what the story keeps/) });
    expect(coverLeaks).not.toHaveBeenCalled();
    const original = (await deskTitles(db, worldId))[0].written!.blurb;
    coverLeaks.mockResolvedValueOnce({ problems: [], callIds: [] });
    expect(await copy(words)).toEqual({ ok: true });
    expect((await titleBySlug(db, slug))?.blurb).toBe(words.blurb);
    expect((await deskTitles(db, worldId))[0].written?.blurb).toBe(original);
    expect(await copy({ restore: "1" })).toEqual({ ok: true });
    expect((await titleBySlug(db, slug))?.blurb).toBe(original);
  });

  it("sets title tags and notices, and later status or back-cover changes keep them", async () => {
    as("owner");
    expect(await changeTagFields(AUTHOR_TAGS)).toEqual({ ok: true });
    expect(await changeTagFields(AUTHOR_TAGS)).toEqual({ ok: true });
    expect((await deskOf(db, worldId))[planId]?.tags).toEqual(AUTHOR_TAGS);
    expect((await titleBySlug(db, slug))?.tags).toEqual(AUTHOR_TAGS);

    expect(await decide("approved")).toEqual({ ok: true });
    expect((await deskOf(db, worldId))[planId]?.tags).toEqual(AUTHOR_TAGS);

    coverLeaks.mockResolvedValueOnce({ problems: [], callIds: [] });
    expect(await copy({ blurb: "A copyist faces a Saturday deadline.", stakes: "Her place and her brother's school fees." })).toEqual({ ok: true });
    expect((await deskOf(db, worldId))[planId]).toMatchObject({ status: "approved", copy: expect.any(Object), tags: AUTHOR_TAGS });
    expect((await titleBySlug(db, slug))?.tags).toEqual(AUTHOR_TAGS);

    expect(await copy({ restore: "1" })).toEqual({ ok: true });
    expect((await deskOf(db, worldId))[planId]).toMatchObject({ status: "approved", tags: AUTHOR_TAGS });
    expect(await decide("")).toEqual({ ok: true });
    expect((await deskOf(db, worldId))[planId]?.tags).toEqual(AUTHOR_TAGS);
    expect(await restoreTags()).toEqual({ ok: true });
    expect((await deskOf(db, worldId))[planId]).toBeUndefined();
  });

  it("refuses tag changes from anyone other than the world's owner or admin", async () => {
    for (const who of [null, "other", "reader"] as const) {
      as(who);
      expect(await changeTagFields(AUTHOR_TAGS)).toEqual({ ok: false, error: expect.stringMatching(/can't find this world|Sign in/) });
    }
    expect(await deskOf(db, worldId)).toEqual({});
  });

  it("clearing the author's tags returns the planned tags", async () => {
    as("owner");
    expect(await changeTags(AUTHOR_TAGS)).toEqual({ ok: true });
    expect((await titleBySlug(db, slug))?.tags).toEqual(AUTHOR_TAGS);
    expect(await restoreTags()).toEqual({ ok: true });
    expect((await titleBySlug(db, slug))?.tags).toEqual(PLANNED_TAGS);
    expect(await deskOf(db, worldId)).toEqual({});
  });

  it("refuses tags that fail the Teen-romance or world-rating rules", async () => {
    as("owner");
    expect(await changeTags({ ...AUTHOR_TAGS, kind: ["Slow burn"], protagonist: ["Teen"] })).toEqual({
      ok: false,
      error: "Those tags do not fit this world's rating and tag rules.",
    });
    expect(await changeTags({ ...AUTHOR_TAGS, moods: ["Dark", "Tender"] })).toEqual({
      ok: false,
      error: "Those tags do not fit this world's rating and tag rules.",
    });
    expect(await deskOf(db, worldId)).toEqual({});
    expect((await titleBySlug(db, slug))?.tags).toEqual(PLANNED_TAGS);
  });

  it("refuses invalid multi-select tag fields on the server", async () => {
    as("owner");
    expect(await changeTagFields({ ...AUTHOR_TAGS, pace: ["Slow", "Fast"] })).toEqual({
      ok: false,
      error: "Those tags do not fit this world's rating and tag rules.",
    });
    expect(await deskOf(db, worldId)).toEqual({});
  });

  it("rejects a direct title-desk operation with tags that fail the shared rules", async () => {
    as("owner");
    const invalid: StoryTags = {
      ...AUTHOR_TAGS,
      kind: ["Slow burn"],
      protagonist: ["Teen"],
    };

    const { rejected } = await applyEdits(db, worldId, [{ kind: "title.desk.set", planId, desk: { tags: invalid } }], actor);

    expect(rejected).toHaveLength(1);
    expect(await deskOf(db, worldId)).toEqual({});
  });

  it("replays a title-desk operation written before tags were added", async () => {
    as("owner");
    const { rejected } = await applyEdits(db, worldId, [{ kind: "title.desk.set", planId, desk: { status: "unlisted" } }], actor);
    expect(rejected).toEqual([]);
    const old = await db.selectFrom("operation").select("payload").where("world_id", "=", worldId).where("kind", "=", "title.desk.set").orderBy("seq", "desc").executeTakeFirstOrThrow();
    expect(old.payload).toEqual({ kind: "title.desk.set", planId, desk: { status: "unlisted" } });
    expect(await decide("")).toEqual({ ok: true });
    expect(await deskOf(db, worldId)).toEqual({});
  });

  it("says why a title is not shown, instead of dropping it", async () => {
    const world = await readyWorld("Failures");
    await shelvePlan(db, world, personalised("Never Written"), new Date("2026-01-02"), false);
    const broke = await shelvePlan(db, world, personalised("Broke Down"), new Date("2026-01-03"));
    await db.updateTable("story_chapter").set({ complete: false, error: "boom" }).where("story_id", "=", (await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", broke).executeTakeFirstOrThrow()).story_id!).execute();
    const leaky = await shelvePlan(db, world, personalised("Gives It Away", { hook: PLAN.threads[0].answer.text.split(" ").slice(0, 10).join(" ") }), new Date("2026-01-04"));
    const rows = await deskTitles(db, world);
    expect(rows.find((r) => r.name === "Never Written")).toMatchObject({ state: "writing", why: expect.stringMatching(/still being written/) });
    expect(rows.find((r) => r.planId === broke)).toMatchObject({ state: "failed", why: "its first chapter failed to write" });
    expect(rows.find((r) => r.planId === leaky)).toMatchObject({ state: "failed", why: expect.stringMatching(/^its public text repeats what the story keeps for later/) });
    expect(await findTitle(db, `gives-it-away-${leaky.replace(/-/g, "").slice(0, 8)}`)).toEqual({ ok: false, reason: "no-title" });
  });
});

describe("what the output check found in a chapter a reader had read", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  /** A story a reader began in a world, flagged on its second chapter; private unless `shared`. */
  const make = async (name: string, shared = false) => {
    const worldId = await readyWorld(name);
    const planId = await shelvePlan(db, worldId, personalised(`Tale of ${name}`));
    const begun = await startFromTitle(db, planId, {}, randomUUID(), Infinity, { readerId: ids.reader, keyOwner: null });
    const storyId = (begun as { storyId: string }).storyId;
    if (shared) await db.updateTable("story").set({ visibility: "unlisted" }).where("id", "=", storyId).execute();
    await flagChapter(db, storyId, 2, [{ kind: "minor", paragraph: null, why: "x" }]);
    return { worldId, storyId };
  };
  const settle = async (worldId: string, reportId: string, intent: string) => (await import("@/app/worlds/desk-actions")).resolveFlag(null, form({ worldId, reportId, intent }));
  const NOTE = "Chapter 2 was released as it was written, and the output check found that it puts someone who may be a minor in a romance.";
  const removed = async (storyId: string) => (await db.selectFrom("story").select(["removed_at", "removed_by"]).where("id", "=", storyId).executeTakeFirstOrThrow());

  it("shows the world's author a finding on a shared story, without the story or its reader, and lets them settle it", async () => {
    const { worldId, storyId } = await make("Flagged", true);
    const [flag] = await flaggedIn(db, worldId, false);
    expect(flag).toMatchObject({ note: NOTE, takenDown: false, shared: true });
    expect(JSON.stringify(flag)).not.toContain(storyId);
    for (const who of [null, "other", "reader"] as const) {
      as(who);
      expect((await settle(worldId, flag.id, "dismiss"))?.ok).toBe(false);
    }
    expect(await flaggedIn(db, worldId, false)).toHaveLength(1);
    as("owner");
    expect(await settle(worldId, flag.id, "dismiss")).toEqual({ ok: true });
    expect(await flaggedIn(db, worldId, true)).toEqual([]);
    expect(await settle(worldId, flag.id, "dismiss")).toEqual({ ok: false, error: expect.stringMatching(/already settled/) });
    expect((await removed(storyId)).removed_at).toBeNull();
  });

  it("keeps a finding on a private story from the world's author: not listed, and not theirs to settle", async () => {
    const { worldId, storyId } = await make("Private flagged");
    expect(await flaggedIn(db, worldId, false)).toEqual([]);
    const [seen] = await flaggedIn(db, worldId, true);
    as("owner");
    for (const intent of ["dismiss", "takedown"]) expect(await settle(worldId, seen.id, intent)).toEqual({ ok: false, error: expect.stringMatching(/already settled|not in this world/) });
    expect((await removed(storyId)).removed_at).toBeNull();
    expect(await flaggedIn(db, worldId, true)).toHaveLength(1);
  });

  it("follows the story's visibility as it stands: made private again, a finding leaves the author's desk and returns when it is shared", async () => {
    const { worldId, storyId } = await make("Visibility flips", true);
    expect(await flaggedIn(db, worldId, false)).toHaveLength(1);
    await db.updateTable("story").set({ visibility: "private" }).where("id", "=", storyId).execute();
    expect(await flaggedIn(db, worldId, false)).toEqual([]);
    await db.updateTable("story").set({ visibility: "public" }).where("id", "=", storyId).execute();
    expect(await flaggedIn(db, worldId, false)).toHaveLength(1);
  });

  it("shows the superadmin every finding in a world, marks the private ones, and lets them settle any", async () => {
    const shared = await make("Admin sees shared", true);
    const priv = await make("Admin sees private");
    for (const { worldId } of [shared, priv]) expect(await flaggedIn(db, worldId, true)).toHaveLength(1);
    expect((await flaggedIn(db, priv.worldId, true))[0]).toMatchObject({ shared: false });
    as("admin");
    const [flag] = await flaggedIn(db, priv.worldId, true);
    expect(await settle(priv.worldId, flag.id, "takedown")).toEqual({ ok: true });
    expect((await removed(priv.storyId)).removed_by).toBe(ids.admin);
    const [other] = await flaggedIn(db, shared.worldId, true);
    expect(await settle(shared.worldId, other.id, "dismiss")).toEqual({ ok: true });
    expect(await flaggedIn(db, shared.worldId, true)).toEqual([]);
  });

  it("lets the author take a shared story down, which settles the finding; another world's author cannot", async () => {
    const { worldId, storyId } = await make("Taken down", true);
    const other = await make("Another world", true);
    const [flag] = await flaggedIn(db, worldId, false);
    as("owner");
    expect(await settle(other.worldId, flag.id, "takedown")).toEqual({ ok: false, error: expect.stringMatching(/not in this world/) });
    expect(await settle(worldId, flag.id, "takedown")).toEqual({ ok: true });
    expect((await removed(storyId)).removed_by).toBe(ids.owner);
    expect(await flaggedIn(db, worldId, false)).toEqual([]);
  });
});
