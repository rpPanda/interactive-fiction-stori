// The chapter writer reads the world as a story that begins at a seat may: the plan's asOf cuts the voice passages and the
// cadence anchor it is given, so the prose cannot take its voice from, or be told, what the book tells after the seat.
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { createStory, loadStory } from "@/src/story/store";
import { cadenceText } from "@/src/story/telling/cadence";
import { writeChapter } from "@/src/story/telling/write";
import * as storyWorld from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";
import { buildWorld, para, part } from "./world-fixture";

const models = vi.hoisted(() => ({ primary: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const writing = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          { type: "text-delta" as const, id: "t", delta: "The cab stopped at the corner of Holt Lane in the grey light.\n\nHester paid the driver and went in." },
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
        chunkDelayInMs: null,
      }),
    }),
  });

describe("a chapter written for a story that begins at a seat", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const w = await buildWorld(db);
    worldId = w.worldId;
    const edited = await applyEdits(
      db,
      worldId,
      [
        // One voice line cited early, one cited late, and an anchor that cites an early and a late passage: with a seat, only the first is read.
        { kind: "world.voice.set", aspect: "rhythm", text: "Short, then a long one.", passages: [para(1, 1)] },
        { kind: "world.voice.set", aspect: "diction", text: "A late turn of phrase.", passages: [para(3, 1)] },
        { kind: "world.voice.set", aspect: "anchor", text: cadenceText({ dialogue: 40, sentenceMean: 18, noDialogueCap: 500 }), passages: [para(1, 1), para(3, 1)] },
        { kind: "sheet.set", entityId: w.id.agnes, field: "speech", text: "Dry and exact.", passages: [para(1, 2), para(3, 1)] },
      ],
      w.actor,
    );
    expect(edited.rejected).toEqual([]);
  });
  afterAll(async () => drop());

  const promptFor = async (asOf?: string) => {
    const model = writing();
    models.primary = { provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel: model } satisfies ModelChoice;
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: { ...PLAN, ...(asOf ? { asOf } : {}) }, settings: SETTINGS }, "test");
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(shortBrief(briefFor(await loadStory(db, storyId)))), title: "One" }).execute();
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect((await db.selectFrom("story_chapter").select("complete").where("story_id", "=", storyId).executeTakeFirstOrThrow()).complete).toBe(true);
    return JSON.stringify(model.doStreamCalls[0].prompt);
  };

  it("is given the book's voice up to the seat's part, and ignores unchecked speech citations", async () => {
    const [early, later] = await storyWorld.passageTexts(db, [para(1, 1), para(3, 1)]);
    expect(early.length).toBeGreaterThan(10);
    expect(later.length).toBeGreaterThan(10);
    const whole = await promptFor();
    expect(whole).toContain(JSON.stringify(early).slice(1, -1));
    expect(whole).toContain(JSON.stringify(later).slice(1, -1));
    expect(whole).not.toContain("Speech samples (register and rhythm only");
    const cut = await promptFor(part(1));
    expect(cut).toContain(JSON.stringify(early).slice(1, -1));
    expect(cut).not.toContain(JSON.stringify(later).slice(1, -1));
  });

  it("logs a sample-read failure and still writes the chapter", async () => {
    const loadSamples = vi.spyOn(storyWorld, "loadSpeechSamples").mockRejectedValue(new Error("sample read failed"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await promptFor();
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][0]).toContain(worldId);
    } finally {
      loadSamples.mockRestore();
      logged.mockRestore();
    }
  });
});
