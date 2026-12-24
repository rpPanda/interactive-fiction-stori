// A streamed chapter on the site's key gets the fallback provider after two failed attempts on its own model, continuing
// from the paragraphs already stored; a reader's own key never falls back. Mock models stand in for both providers.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import type { Settings } from "@/src/story/state";
import { createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";

const models = vi.hoisted(() => ({ primary: null as unknown, fallback: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({
  ...(await original<typeof import("@/src/llm/providers")>()),
  roleChoice: () => models.primary,
  siteFallback: () => models.fallback,
  siteProseFallback: () => models.fallback,
}));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };

/** A model whose each call streams the next scripted text, then stops normally or fails the way a dropped connection does. */
const streaming = (script: { text: string; ends: "stop" | "error" | "refused" }[]) => {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const { text, ends } = script[Math.min(i++, script.length - 1)];
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start" as const, warnings: [] },
            { type: "text-start" as const, id: "t" },
            ...text.split(/(?<=\n\n)/).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
            { type: "text-end" as const, id: "t" },
            ...(ends === "error"
              ? [{ type: "error" as const, error: new Error("overloaded") }]
              : [{ type: "finish" as const, finishReason: { unified: ends === "refused" ? ("content-filter" as const) : ("stop" as const), raw: undefined }, usage }]),
          ],
          chunkDelayInMs: null,
        }),
      };
    },
  });
};

const choice = (languageModel: MockLanguageModelV4, provider: string, model: string, keyOwner: string | null = null): ModelChoice => ({
  provider,
  model,
  reasoningEffort: "high",
  transport: "openai-compatible",
  keyOwner,
  languageModel,
});

let db: Db;
let drop: () => Promise<void>;
beforeAll(async () => ({ db, drop } = await createTestDb()));
afterAll(async () => drop());
beforeEach(() => {
  models.primary = null;
  models.fallback = null;
});

/** A story with its first chapter planned, ready to be written. A version 2 chapter is held until whole (write.ts), so a live stream needs a version 1 story. */
async function planned(settings: Settings = SETTINGS) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Fallback world" }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings }, "test");
  await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(shortBrief(briefFor(await loadStory(db, storyId)))), title: "One" }).execute();
  return storyId;
}
const chapter = (storyId: string) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "lease_until"]).where("story_id", "=", storyId).executeTakeFirstOrThrow();
const calls = (storyId: string) =>
  db.selectFrom("model_call").select(["provider", "model", "attempt", "fallback_used", "error", "key_owner"]).where("unit", "=", `story/${storyId}/1/start`).where("stage", "=", "story-chapter").orderBy("attempt").execute();
const promptOf = (model: MockLanguageModelV4, call: number) => JSON.stringify(model.doStreamCalls[call].prompt);

describe("a chapter that cannot be written on the writer's own model", () => {
  it("on the site's key, is finished on the fallback provider from the paragraphs already stored, with the same brief and context", async () => {
    const primary = streaming([
      { text: "The cab stopped at the corner.\n\nHester paid the driver.\n\nShe was cut off here", ends: "error" },
      { text: "A light burned upstairs.\n\nAnd then it fail", ends: "error" },
    ]);
    const fallback = streaming([{ text: "Mr. Farrant opened the door.\n\nHe said nothing at all.", ends: "stop" }]);
    models.primary = choice(primary, "openai", "gpt-6.1-terra");
    models.fallback = choice(fallback, "anthropic", "claude-haiku-5-5");
    const storyId = await planned({ ...SETTINGS, director: 1 });

    await writeChapter(db, { storyId, number: 1, branch: "" });

    expect(primary.doStreamCalls).toHaveLength(2);
    expect(fallback.doStreamCalls).toHaveLength(1);
    // Everything stored before a failure stays, and the third attempt carries on after it.
    expect(await chapter(storyId)).toMatchObject({
      complete: true,
      error: null,
      lease_until: null,
      paragraphs: ["The cab stopped at the corner.", "Hester paid the driver.", "A light burned upstairs.", "Mr. Farrant opened the door.", "He said nothing at all."],
    });
    const third = promptOf(fallback, 0);
    for (const kept of ["The cab stopped at the corner.", "Hester paid the driver.", "A light burned upstairs."]) expect(third).toContain(kept);
    expect(third).not.toContain("cut off here");
    expect(third).toContain("already_written");
    // The same brief and context as the first attempt: only the closing instruction differs.
    const first = promptOf(primary, 0);
    const context = first.slice(0, first.lastIndexOf("Write the chapter."));
    expect(context.length).toBeGreaterThan(500);
    expect(third.startsWith(context)).toBe(true);

    expect(await calls(storyId)).toEqual([
      { provider: "openai", model: "gpt-6.1-terra", attempt: 1, fallback_used: false, error: "overloaded", key_owner: null },
      { provider: "openai", model: "gpt-6.1-terra", attempt: 2, fallback_used: false, error: "overloaded", key_owner: null },
      { provider: "anthropic", model: "claude-haiku-5-5", attempt: 3, fallback_used: true, error: null, key_owner: null },
    ]);
  });

  it("does not reach the fallback when its own model finishes the chapter, or when the second attempt does", async () => {
    const fallback = streaming([{ text: "Never written.", ends: "stop" }]);
    models.fallback = choice(fallback, "anthropic", "claude-haiku-5-5");
    const primary = streaming([
      { text: "One.\n\nTwo is cut", ends: "error" },
      { text: "Three was a long walk up the stair to the landing.\n\nFour came after, and the door stayed shut.", ends: "stop" },
    ]);
    models.primary = choice(primary, "openai", "gpt-6.1-terra");
    const storyId = await planned({ ...SETTINGS, director: 1 });
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect(await chapter(storyId)).toMatchObject({ complete: true, paragraphs: ["One.", "Three was a long walk up the stair to the landing.", "Four came after, and the door stayed shut."] });
    expect(fallback.doStreamCalls).toHaveLength(0);
    expect((await calls(storyId)).map((c) => c.fallback_used)).toEqual([false, false]);
  });

  it("on a reader's own key, stops after two attempts and stores nothing of the failed attempts: that key pays for its own provider only", async () => {
    const primary = streaming([
      { text: "Kept one.\n\nCut off", ends: "error" },
      { text: "Kept two.\n\nCut off", ends: "error" },
    ]);
    const fallback = streaming([{ text: "Never written.", ends: "stop" }]);
    models.primary = choice(primary, "openai", "gpt-6.1-terra", "reader-1");
    models.fallback = choice(fallback, "anthropic", "claude-haiku-5-5");
    const storyId = await planned();

    await writeChapter(db, { storyId, number: 1, branch: "" });

    expect(fallback.doStreamCalls).toHaveLength(0);
    expect(primary.doStreamCalls).toHaveLength(2);
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: "overloaded", paragraphs: [], lease_until: null });
    expect((await calls(storyId)).map((c) => [c.provider, c.fallback_used, c.key_owner])).toEqual([["openai", false, "reader-1"], ["openai", false, "reader-1"]]);
  });

  it("on the site's key with no fallback configured, keeps today's two attempts and then the error", async () => {
    const primary = streaming([
      { text: "Kept one.\n\nCut off", ends: "error" },
      { text: "Kept two.\n\nCut off", ends: "error" },
    ]);
    models.primary = choice(primary, "openai", "gpt-6.1-terra");
    const storyId = await planned();
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect(primary.doStreamCalls).toHaveLength(2);
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: "overloaded", paragraphs: [] });
  });

  it("does not carry a short clean stop into the next attempt: the chapter goes on from its start, and nothing of the short one is stored", async () => {
    // Nine words in two paragraphs: under the chapter's floor, and a normal stop, so it is the model's own ending and no text to go on from.
    const primary = streaming([
      { text: "Hester paid the driver.\n\nShe was gone by then.", ends: "stop" },
      { text: "Three was a long walk up the stair to the landing.\n\nFour came after, and the door stayed shut.", ends: "stop" },
    ]);
    models.primary = choice(primary, "openai", "gpt-6.1-terra");
    const storyId = await planned();
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect(primary.doStreamCalls).toHaveLength(2);
    expect(JSON.stringify(primary.doStreamCalls[1].prompt)).not.toContain("Hester paid the driver.");
    expect(await chapter(storyId)).toMatchObject({
      complete: true,
      error: null,
      paragraphs: ["Three was a long walk up the stair to the landing.", "Four came after, and the door stayed shut."],
    });
  });

  it("does not carry a refusal into the next attempt, and stores none of it", async () => {
    const primary = streaming([
      { text: "I can't write this chapter.\n\nIt is not something I will do.", ends: "refused" },
      { text: "Three was a long walk up the stair to the landing.\n\nFour came after, and the door stayed shut.", ends: "stop" },
    ]);
    models.primary = choice(primary, "openai", "gpt-6.1-terra");
    const storyId = await planned();
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect(primary.doStreamCalls).toHaveLength(2);
    expect(JSON.stringify(primary.doStreamCalls[1].prompt)).not.toContain("I can't write this chapter.");
    expect(await chapter(storyId)).toMatchObject({
      complete: true,
      error: null,
      paragraphs: ["Three was a long walk up the stair to the landing.", "Four came after, and the door stayed shut."],
    });
  });

  it("keeps the error when the fallback fails too", async () => {
    models.primary = choice(
      streaming([
        { text: "Kept one.\n\nCut off", ends: "error" },
        { text: "Kept two.\n\nCut off", ends: "error" },
      ]),
      "openai",
      "gpt-6.1-terra",
    );
    const fallback = streaming([{ text: "Kept three.\n\nCut off again", ends: "error" }]);
    models.fallback = choice(fallback, "anthropic", "claude-haiku-5-5");
    const storyId = await planned();
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: "overloaded", paragraphs: [] });
    expect((await calls(storyId)).map((c) => [c.attempt, c.fallback_used])).toEqual([[1, false], [2, false], [3, true]]);
  });
});
