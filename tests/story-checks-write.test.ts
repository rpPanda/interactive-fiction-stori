// The output check where the chapter writer calls it (telling/write.ts): a new story's chapter is read before it is released,
// repaired once, or held with a sentence; a story begun without the check is written as it always was. The model's stream and the
// checks' answers are scripted.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

const models = vi.hoisted(() => ({ primary: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));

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
const none = { found: false, paragraph: 0, quote: "" };
const verdict = (over = {}) => ({ reasoning: "Read it.", rating: none, minorRomance: none, secret: none, ...over });
const flagged = verdict({ rating: { found: true, paragraph: 1, quote: "face open to the bone" } });

const answers = vi.hoisted(() => ({ check: [] as unknown[], repair: [] as unknown[] }));
let db: Db;
let drop: () => Promise<void>;
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  void vi.mocked(callStructured).mockImplementation((async (_ctx: unknown, prompt: { id: string }) => {
    const next = (prompt.id === "story.output.check" ? answers.check : answers.repair).shift();
    return next ? { ok: true, output: next, callId: "c", costUsd: 0, attemptIds: ["c"] } : { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
  }) as never);
});
afterAll(async () => drop());
beforeEach(() => {
  answers.check = [];
  answers.repair = [];
  models.primary = choice(writer(CHAPTER));
});

async function planned(settings: object) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Checked world" }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, ...settings } }, "test");
  await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(briefFor(await loadStory(db, storyId))), title: "One" }).execute();
  return storyId;
}
const chapter = (storyId: string) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "lease_until"]).where("story_id", "=", storyId).executeTakeFirstOrThrow();
const write = (storyId: string) => writeChapter(db, { storyId, number: 1, branch: "" });
const checkCalls = () => vi.mocked(callStructured).mock.calls.filter((c) => (c[1] as { id: string }).id.startsWith("story.output"));

describe("a chapter of a story begun with the output check", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("is released as written when the reading is clean", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: ["The ferryman came up the slip with his face open to the bone.", "Hester went down the stair for the constable."] });
    expect(checkCalls()).toHaveLength(1);
  });

  it("is repaired once, and the repaired paragraph is what the reader gets", async () => {
    answers.check = [flagged, verdict()];
    answers.repair = [{ reasoning: "Toned down.", rewrites: [{ index: 1, text: "The ferryman came up the slip, pale and cut about the face, and Hester looked away." }] }];
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: ["The ferryman came up the slip, pale and cut about the face, and Hester looked away.", "Hester went down the stair for the constable."] });
    expect(checkCalls().map((c) => (c[1] as { id: string }).id)).toEqual(["story.output.check", "story.output.repair", "story.output.check"]);
  });

  it("is held with a plain sentence when the repair does not clear it: no paragraphs, not complete, the lease let go", async () => {
    answers.check = [flagged, flagged];
    answers.repair = [{ reasoning: "Tried.", rewrites: [{ index: 1, text: "The ferryman came up the slip with his face open to the bone, again, and Hester stared." }] }];
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toEqual({ complete: false, error: "This chapter was held back because it went beyond this world's rating.", paragraphs: [], lease_until: null });
  });
});

describe("a chapter of a story begun before the check", () => {
  it("is written as it always was, with no reading", async () => {
    vi.mocked(callStructured).mockClear();
    const storyId = await planned({});
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null });
    expect(checkCalls()).toHaveLength(0);
  });
});
