import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { shelveStory } from "@/src/story/shelf";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { titlesInWorld } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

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
    throw new Error(`unexpected model call: ${prompt.id}`);
  }),
}));

// Choosing a model needs a key, and no key is set here.
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}) }));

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
    expect(template.settings).toEqual(SETTINGS);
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
});
