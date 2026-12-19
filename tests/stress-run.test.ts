// A stress run that stopped goes on from its story: a chapter it finished is kept, not written, checked or paid for again, and a
// chapter it wrote but did not finish is remembered without being written again. The writer and the memory calls are scripted;
// nothing reaches a provider.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { runStress } from "@/eval/stress/run";
import { Script } from "@/eval/stress/script";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { PLAN } from "@/fixtures/stories/settlement";
import { createStory, loadStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

const models = vi.hoisted(() => ({ choice: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({
  ...(await original<typeof import("@/src/llm/providers")>()),
  namedChoice: () => models.choice,
  roleChoice: () => models.choice,
  roleChoiceAt: () => models.choice,
  siteFallback: () => null,
}));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));

let writes = 0;
const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const writer = new MockLanguageModelV4({
  doStream: async () => {
    writes++;
    return {
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          { type: "text-delta" as const, id: "t", delta: "Agnes waited at the window.\n\n" },
          { type: "text-delta" as const, id: "t", delta: "Mrs. Hudson came up with the post." },
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
        chunkDelayInMs: null,
      }),
    };
  },
});
models.choice = { provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel: writer } as ModelChoice;

const recorded = { ok: true, output: { reasoning: "Nothing new.", facts: [], retire: [] }, callId: "call", costUsd: 0, attemptIds: [] };
const BEAT = { place: "221 Baker Street", time: "January", present: [], events: ["Agnes waits at the window."], callback: "none", hook: "A knock comes at the door." };
const SCRIPT = Script.parse({ protagonist: { name: "Agnes Marlowe", about: "a pawnbroker's clerk" }, cast: [], beats: [BEAT, BEAT, BEAT] });

describe("a stress run that stopped", () => {
  it("refuses a story it did not make, a missing one, another world's, and fewer chapters than are stored, before any call", async () => {
    const { db, drop } = await createTestDb();
    try {
      writes = 0;
      vi.mocked(callStructured).mockClear();
      const worldId = randomUUID();
      const otherId = randomUUID();
      await db.insertInto("world").values([{ id: worldId, name: "Quell" }, { id: otherId, name: "Elsewhere" }]).execute();
      const start = { kind: "story.start" as const, plan: PLAN, settings: { protagonist: SCRIPT.protagonist, tone: "wry", person: "third" as const } };
      const readers = await createStory(db, worldId, start, "reader");
      const mine = await createStory(db, worldId, start, "stress");
      await db.insertInto("story_chapter").values({ story_id: mine, number: 1, branch: "stress", brief: "{}", title: "Chapter 1", paragraphs: JSON.stringify(["Agnes waited."]), complete: true }).execute();

      await expect(runStress(db, worldId, SCRIPT, { chapters: 3, resume: readers })).rejects.toThrow("was not made by the stress run");
      await expect(runStress(db, worldId, SCRIPT, { chapters: 3, resume: randomUUID() })).rejects.toThrow("there is no story");
      await expect(runStress(db, otherId, SCRIPT, { chapters: 3, resume: mine })).rejects.toThrow("belongs to another world");
      await expect(runStress(db, worldId, SCRIPT, { chapters: 0, resume: mine })).rejects.toThrow("fewer than the 1 chapters");
      expect(writes).toBe(0);
      expect(vi.mocked(callStructured)).not.toHaveBeenCalled();
    } finally {
      await drop();
    }
  });

  it("goes on from its story: the chapter it finished is kept, and the one it stopped in is remembered without a second write", async () => {
    const { db, drop } = await createTestDb();
    try {
      writes = 0;
      const worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
      // The memory of chapter 2 is cut off after its text is stored, as a sleeping machine would cut it off.
      vi.mocked(callStructured)
        .mockResolvedValueOnce(recorded as never)
        .mockRejectedValueOnce(new Error("connection dropped"))
        .mockResolvedValue(recorded as never);
      await expect(runStress(db, worldId, SCRIPT, { chapters: 3 })).rejects.toThrow("connection dropped");
      const { id: storyId } = await db.selectFrom("story").select("id").executeTakeFirstOrThrow();

      const { results } = await runStress(db, worldId, SCRIPT, { chapters: 3, resume: storyId });

      expect(results.map((r) => [r.number, r.remembered])).toEqual([
        [1, true],
        [2, true],
        [3, true],
      ]);
      expect(writes).toBe(3);
      expect(vi.mocked(callStructured)).toHaveBeenCalledTimes(4);
      expect((await loadStory(db, storyId)).recorded).toEqual([1, 2, 3]);
    } finally {
      await drop();
    }
  });
});
