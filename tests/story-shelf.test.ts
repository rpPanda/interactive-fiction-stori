import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { askForTitle } from "@/src/story/ask";
import { PROTAGONIST } from "@/src/story/pool";
import { shelveStory } from "@/src/story/shelf";
import { DIRECTOR_VERSION } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { titleSlug, titlesInWorld } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";
import { writeTemplate } from "./shelf-fixture";

// Every model call is answered here: nothing in this file may reach a provider.
const answers = vi.hoisted(() => ({
  calls: [] as string[],
  leaks: false,
  cover: { reasoning: "r", blurb: "Hester Dunn copies deeds in Chancery Lane, and a settlement has gone from a locked room. Who took it, and for whom?", stakes: "Her place hangs on it." },
}));
vi.mock("@/src/llm/call", () => ({
  callStructured: vi.fn(async (_ctx: unknown, prompt: { id: string }) => {
    answers.calls.push(prompt.id);
    if (prompt.id === "story.cover") return { ok: true, output: answers.cover, attemptIds: [] };
    if (prompt.id === "story.plan.leaks") {
      return { ok: true, output: { briefs: [], sheets: { reasoning: "r", leaks: answers.leaks, quote: answers.leaks ? "the clerk did it" : "" } }, attemptIds: [] };
    }
    // Anything else (a chapter's title, the wording of choices) fails, and the engine falls back to its own.
    return { ok: false, error: "stubbed", attemptIds: [] };
  }),
}));
// The writer streams a chapter from a model; here it files a chapter of its own and counts the call.
const written = vi.hoisted(() => ({ chapters: [] as string[], db: null as unknown }));
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async (db: Db, k: { storyId: string; number: number; branch: string }) => {
    written.chapters.push(`${k.storyId}/${k.number}`);
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["On a wet Friday, Hester Dunn climbed the stair at Hurd’s.", "The door stood open."]), complete: true }).where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).execute();
  }),
}));

// Model selection and model calls are stubbed: this test needs no provider key and makes no provider request.
vi.mock("@/src/llm/providers", async (original) => ({
  ...(await original<typeof import("@/src/llm/providers")>()),
  namedChoice: () => ({}),
  roleChoice: () => ({}),
}));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const OLD_PLAN = { ...PLAN, blurb: null, stakes: null, telling: null };
const choices = (actions: string[]) => actions.map((action) => ({ action, label: `Do ${action}`, told: `Hester did ${action}.`, title: `After ${action}` }));

describe("shelving a story already made", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  /** A finished-first-chapter story, with the reader's own choice and a later chapter written behind it. */
  const madeStory = async (settings = SETTINGS) => {
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: OLD_PLAN, settings }, "reader");
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify({ chapter: { number: 1, of: 3 } }), title: "The Locked Room", paragraphs: JSON.stringify(["Hester came to Hurd's at nine.", "The door was locked."]), complete: true }).execute();
    await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices: choices(["search-room", "follow-ned"]) }], "director");
    await appendStoryOperations(db, storyId, [{ kind: "choice.make", after: 1, action: "follow-ned" }], "reader");
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 2, branch: "follow-ned", brief: JSON.stringify({}), title: "Ned", paragraphs: JSON.stringify(["SECRET SECOND CHAPTER."]), complete: true }).execute();
    return storyId;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Shelf world" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
  });
  afterAll(async () => drop());
  beforeEach(() => {
    answers.calls.length = 0;
    written.chapters.length = 0;
    answers.leaks = false;
  });

  it("makes a title of the story: close on its protagonist, a checked cover, its first chapter and nothing after it", async () => {
    const storyId = await madeStory();
    const shelved = await shelveStory(db, storyId);
    expect(shelved).toMatchObject({ ok: true, fresh: true });
    expect(answers.calls).toEqual(["story.cover", "story.plan.leaks"]);

    const [title] = await titlesInWorld(db, worldId);
    expect(title).toMatchObject({ title: PLAN.title, tellingLine: "Through Hester Dunn’s eyes", blurb: answers.cover.blurb, stakes: answers.cover.stakes });
    expect(JSON.stringify(title)).not.toContain(storyId);

    // The title keeps a template of its own, never the source story, with chapter one and the offer, and no later prose.
    const row = await db.selectFrom("story_plan_pool").select(["story_id", "taken_at"]).where("id", "=", title.planId).executeTakeFirstOrThrow();
    expect(row.taken_at).toBeNull();
    expect(row.story_id).not.toBe(storyId);
    const template = await loadStory(db, row.story_id!);
    expect(template.settings).toEqual({ ...SETTINGS, director: DIRECTOR_VERSION });
    expect(template.chapter).toBe(1);
    expect(template.offered[1].map((c) => c.action)).toEqual(["search-room", "follow-ned"]);
    const chapters = await db.selectFrom("story_chapter").select(["number", "branch", "paragraphs", "complete"]).where("story_id", "=", row.story_id!).orderBy("number").orderBy("branch").execute();
    expect(chapters.map((c) => [c.number, c.branch, c.complete])).toEqual([[1, "", true], [2, "follow-ned", false], [2, "search-room", false]]);
    expect(JSON.stringify(chapters)).not.toContain("SECRET SECOND CHAPTER");
  });

  it("is idempotent per story, and writes the cover once", async () => {
    const storyId = await madeStory();
    const first = await shelveStory(db, storyId);
    answers.calls.length = 0;
    const again = await shelveStory(db, storyId);
    expect(first.ok && again.ok && again.planId === first.planId && !again.fresh).toBe(true);
    expect(answers.calls).toEqual([]);
  });

  it("refuses a cover the spoiler check fails twice, a story under the old rules and one with no first chapter", async () => {
    answers.leaks = true;
    const storyId = await madeStory();
    const refused = await shelveStory(db, storyId);
    expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching(/refused twice/) });
    expect(answers.calls).toEqual(["story.cover", "story.plan.leaks", "story.cover", "story.plan.leaks"]);
    expect(await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `shelve/${storyId}`).execute()).toEqual([]);

    const old = randomUUID();
    await db.insertInto("story").values({ id: old, world_id: worldId }).execute();
    await db.insertInto("story_operation").values({ story_id: old, seq: 1, id: randomUUID(), kind: "story.start", schema_version: 1, payload: JSON.stringify({ kind: "story.start", plan: {}, settings: {} }), actor: "reader" }).execute();
    expect(await shelveStory(db, old)).toMatchObject({ ok: false, reason: expect.stringMatching(/old rules/) });

    const unwritten = await createStory(db, worldId, { kind: "story.start", plan: OLD_PLAN, settings: SETTINGS }, "reader");
    expect(await shelveStory(db, unwritten)).toMatchObject({ ok: false, reason: expect.stringMatching(/first chapter/) });
  });

  it("opens a shelved title with its first chapter and offer already in the reader's own story, and writes fresh on other terms", async () => {
    (globalThis as { storyDb?: Db }).storyDb = db;
    const { begin } = await import("@/src/story/service");
    const source = await madeStory();
    const shelved = await shelveStory(db, source);
    const [title] = (await titlesInWorld(db, worldId)).filter((t) => shelved.ok && t.planId === shelved.planId);
    expect(title).toMatchObject({ defaults: { tone: "tense" }, firstSentence: "Hester came to Hurd's at nine." });
    answers.calls.length = 0;

    const [a, b] = [await begin(title.slug, {}, randomUUID()), await begin(title.slug, {}, randomUUID())];
    expect(answers.calls).toEqual([]);
    expect(written.chapters).toEqual([]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const view = async (id: string) => db.selectFrom("story_chapter").select(["number", "branch", "paragraphs", "complete"]).where("story_id", "=", id).orderBy("number").orderBy("branch").execute();
    const ra = await view(a.storyId);
    expect(ra[0]).toMatchObject({ number: 1, branch: "", complete: true, paragraphs: ["Hester came to Hurd's at nine.", "The door was locked."] });
    expect(ra.slice(1).map((c) => [c.number, c.branch, c.complete])).toEqual([[2, "follow-ned", false], [2, "search-room", false]]);
    expect((await loadStory(db, a.storyId)).offered[1].map((c) => c.action)).toEqual(["search-room", "follow-ned"]);

    // Two readers' stories share no rows they could write to, nor the template's.
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["Changed by one reader."]) }).where("story_id", "=", a.storyId).where("number", "=", 1).execute();
    expect((await view(b.storyId))[0].paragraphs).toEqual(["Hester came to Hurd's at nine.", "The door was locked."]);
    const template = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", title.planId).executeTakeFirstOrThrow();
    expect((await view(template.story_id!))[0].paragraphs).toEqual(["Hester came to Hurd's at nine.", "The door was locked."]);
    expect(new Set([a.storyId, b.storyId, template.story_id, source]).size).toBe(4);

    // The shelf's approved tone cannot be overridden, and the refusal creates no story or title work.
    const storiesBeforeRefusal = await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute();
    const callsBeforeRefusal = answers.calls.length;
    const writesBeforeRefusal = written.chapters.length;
    expect(await begin(title.slug, { tone: "wry" }, randomUUID())).toEqual({ ok: false, reason: "bad-terms", worldId });
    expect(await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute()).toHaveLength(storiesBeforeRefusal.length);
    expect(answers.calls).toHaveLength(callsBeforeRefusal);
    expect(written.chapters).toHaveLength(writesBeforeRefusal);

    // The same creative choice remains available on a request-linked title; it differs from the prepared opening.
    const askKey = randomUUID();
    expect(await askForTitle(db, worldId, askKey)).toMatchObject({ ok: true, fresh: true });
    const asked = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${askKey}`).executeTakeFirstOrThrow();
    const sourcePlan = (await db.selectFrom("story_plan_pool").select("plan").where("id", "=", title.planId).executeTakeFirstOrThrow()).plan;
    if (!sourcePlan || typeof sourcePlan !== "object" || Array.isArray(sourcePlan)) throw new Error("shelf plan was missing");
    const requestedPlan = { ...sourcePlan, title: "The Wry Ask" };
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(requestedPlan) }).where("id", "=", asked.id).execute();
    await writeTemplate(db, asked.id);
    const wry = await begin(titleSlug("The Wry Ask", asked.id), { tone: "wry" }, randomUUID());
    if (!wry.ok) throw new Error("begin failed");
    const rows = await view(wry.storyId);
    expect(rows[0]).toMatchObject({ number: 1, complete: false, paragraphs: [] });
    expect((await loadStory(db, wry.storyId)).offered[1]).toBeUndefined();
    delete (globalThis as { storyDb?: Db }).storyDb;
  });

  it("offers a title's opening only when it is released or was written before the check, and copies it released", async () => {
    (globalThis as { storyDb?: Db }).storyDb = db;
    const { begin } = await import("@/src/story/service");
    const source = await madeStory();
    const shelved = await shelveStory(db, source);
    if (!shelved.ok) throw new Error("shelving failed");
    const [title] = (await titlesInWorld(db, worldId)).filter((t) => t.planId === shelved.planId);
    const { story_id: templateId } = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", title.planId).executeTakeFirstOrThrow();
    const text = ["Hester came to Hurd's at nine.", "The door was locked."];
    const setOpening = (gate: string | null, changes: { error?: string; paragraphs?: string[] } = {}) =>
      db.updateTable("story_chapter").set({ gate, error: changes.error ?? null, paragraphs: JSON.stringify(changes.paragraphs ?? text) }).where("story_id", "=", templateId!).where("number", "=", 1).execute();
    const { templateOf } = await import("@/src/story/pool");
    const offered = async () => (await templateOf(db, templateId!)).first !== null;

    await setOpening("released");
    expect(await offered()).toBe(true);
    await setOpening(null);
    expect(await offered()).toBe(true);
    await setOpening("held");
    expect(await offered()).toBe(false);
    await setOpening("released", { error: "could not be checked" });
    expect(await offered()).toBe(false);
    await setOpening("released", { paragraphs: [] });
    expect(await offered()).toBe(false);

    await setOpening("released");
    const begun = await begin(title.slug, {}, randomUUID());
    if (!begun.ok) throw new Error(`begin failed: ${JSON.stringify(begun)}`);
    expect(await db.selectFrom("story_chapter").select(["complete", "gate", "paragraphs"]).where("story_id", "=", begun.storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirstOrThrow()).toMatchObject({ complete: true, gate: "released", paragraphs: text });

    const failed = await madeStory();
    await db.updateTable("story_chapter").set({ error: "could not be checked" }).where("story_id", "=", failed).where("number", "=", 1).execute();
    expect(await shelveStory(db, failed)).toMatchObject({ ok: false, reason: expect.stringMatching(/first chapter/) });
    delete (globalThis as { storyDb?: Db }).storyDb;
  });

  it("writes the first chapter of a planned title ahead, once, on its default tone", async () => {
    (globalThis as { storyDb?: Db }).storyDb = db;
    const { writeAhead } = await import("@/src/story/service");
    const wid = randomUUID();
    await db.insertInto("world").values({ id: wid, name: "Ahead world" }).execute();
    const { workId } = await db.selectFrom("world_source").select("work_id").where("world_id", "=", worldId).executeTakeFirstOrThrow().then((r) => ({ workId: r.work_id }));
    await db.insertInto("world_source").values({ world_id: wid, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await applyEdits(db, wid, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, wid, "teens", actor);
    await markReady(db, wid, actor);
    const ahead = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
    ahead.telling = { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl." }], person: "third" };
    const planId = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: planId, world_id: wid, plan: JSON.stringify(ahead) }).execute();

    await writeAhead(wid);
    expect(written.chapters).toHaveLength(1);
    const [title] = await titlesInWorld(db, wid);
    expect(title).toMatchObject({ firstSentence: "On a wet Friday, Hester Dunn climbed the stair at Hurd’s.", defaults: { tone: "tense" } });
    const row = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", planId).executeTakeFirstOrThrow();
    const template = await loadStory(db, row.story_id!);
    expect(template.settings?.protagonist.name).toBe("Agnes Pell");
    expect(JSON.stringify(template.plan)).not.toContain(PROTAGONIST);
    expect(template.offered[1].length).toBeGreaterThanOrEqual(2);
    // Written once: a second pass finds nothing missing.
    await writeAhead(wid);
    expect(written.chapters).toHaveLength(1);
    delete (globalThis as { storyDb?: Db }).storyDb;
  });
});
