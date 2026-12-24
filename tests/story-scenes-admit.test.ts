// What a writer run does around the reader's chapter (src/story/play.ts keepWriting): it writes the chapter the reader is on, offers the
// choices after it and records what was read. The chapters behind the choices are planned (brief and title) so the page can show them, but
// none is written until the reader has chosen it, and a chapter already written is used when it is chosen. Nothing here reaches a model:
// the writer streams a scripted chapter, every structured call is refused, so the choices are worded by code.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { Brief } from "@/src/story/brief";
import { briefFor } from "@/src/story/director";
import { keepWriting, makeChoice } from "@/src/story/play";
import { createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";

const models = vi.hoisted(() => ({ primary: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/record", async (original) => ({ ...(await original<typeof import("@/src/story/memory/record")>()), remember: vi.fn(async () => ({ done: true, findings: [], facts: [] })) }));

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const writer = (text: string) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          ...text.split(/(?<=\n\n)/).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
        chunkDelayInMs: null,
      }),
    }),
  });
const choice = (languageModel: MockLanguageModelV4): ModelChoice => ({ provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel });

const CHAPTER = "The ferryman came up the slip with his face open to the bone.\n\nHester went down the stair for the constable.";
const CLEAN = ["The ferryman came up the slip with his face open to the bone.", "Hester went down the stair for the constable."];

let db: Db;
let drop: () => Promise<void>;
let model: MockLanguageModelV4;
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});
beforeEach(() => {
  model = writer(CHAPTER);
  models.primary = choice(model);
  vi.mocked(callStructured).mockReset();
  vi.mocked(callStructured).mockImplementation((async () => ({ ok: false, error: "no answer scripted", callId: "c", attemptIds: [] })) as never);
});

/** A new story, as a reader's begins, with its first chapter planned and not written. */
async function newStory() {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: `Unwritten world ${worldId}` }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
  const start = await loadStory(db, storyId);
  await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(shortBrief(briefFor(start))), title: "One" }).execute();
  return storyId;
}

/** The chapter behind a choice is a few sentences here, so its brief asks for a few words, as the writer's own tests do. */
async function shorten(storyId: string, branch: string) {
  const row = await db.selectFrom("story_chapter").select("brief").where("story_id", "=", storyId).where("number", "=", 2).where("branch", "=", branch).executeTakeFirstOrThrow();
  await db.updateTable("story_chapter").set({ brief: JSON.stringify(shortBrief(Brief.parse(row.brief))) }).where("story_id", "=", storyId).where("number", "=", 2).where("branch", "=", branch).execute();
}

const chapter = (storyId: string, number: number, branch: string) =>
  db.selectFrom("story_chapter").select(["paragraphs", "complete", "lease_until"]).where("story_id", "=", storyId).where("number", "=", number).where("branch", "=", branch).executeTakeFirstOrThrow();

describe("the chapter a reader is on, and the choices after it", () => {
  it("writes nothing behind the choices it offers, and writes the chapter the reader chooses", async () => {
    const storyId = await newStory();
    await keepWriting(db, storyId);
    expect(await chapter(storyId, 1, "")).toMatchObject({ complete: true, paragraphs: CLEAN });

    const offered = (await loadStory(db, storyId)).offered[1];
    const behind = await db.selectFrom("story_chapter").select(["branch", "paragraphs", "complete", "lease_until"]).where("story_id", "=", storyId).where("number", "=", 2).execute();
    // Each choice has its chapter planned, so the page can show it; none has text or a lease until the reader chooses it.
    expect(behind.map((row) => row.branch).sort()).toEqual(offered.map((c) => c.action).sort());
    for (const row of behind) expect(row).toMatchObject({ paragraphs: [], complete: false, lease_until: null });

    const [{ action }, ...others] = offered;
    await makeChoice(db, storyId, action, { models: false });
    await shorten(storyId, action);
    await keepWriting(db, storyId);
    expect(await chapter(storyId, 2, action)).toMatchObject({ complete: true, paragraphs: CLEAN });
    for (const other of others) expect(await chapter(storyId, 2, other.action)).toMatchObject({ complete: false, paragraphs: [], lease_until: null });
  });

  it("uses a chapter an existing story already wrote ahead, when the reader chooses it, without writing it again", async () => {
    const storyId = await newStory();
    await keepWriting(db, storyId);
    const [{ action }] = (await loadStory(db, storyId)).offered[1];
    // A story begun before writing ahead stopped holds the chapter behind this choice already.
    await shorten(storyId, action);
    await writeChapter(db, { storyId, number: 2, branch: action });
    const streams = model.doStreamCalls.length;

    await makeChoice(db, storyId, action, { models: false });
    await keepWriting(db, storyId);
    expect(model.doStreamCalls).toHaveLength(streams);
    expect(await chapter(storyId, 2, action)).toMatchObject({ complete: true, paragraphs: CLEAN });
  });
});
