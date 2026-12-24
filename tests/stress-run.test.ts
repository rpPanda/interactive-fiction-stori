// A stress run that stopped goes on from its story: a chapter it finished is kept, not written, checked or paid for again, and a
// chapter it wrote but did not finish is remembered without being written again. The writer and the memory calls are scripted;
// nothing reaches a provider.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { checkPlants, ledgerSince, runStart, runStress, stressBudget } from "@/eval/stress/run";
import { Script } from "@/eval/stress/script";
import type { Db } from "@/src/db";
import { BuildHalt, withBudget } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { PLAN } from "@/fixtures/stories/settlement";
import { checkChapter, findContradictions } from "@/src/story/memory/record";
import { createStory, loadStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

const models = vi.hoisted(() => ({ choice: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({
  ...(await original<typeof import("@/src/llm/providers")>()),
  namedChoice: () => models.choice,
  roleChoice: () => models.choice,
  roleChoiceAt: () => models.choice,
  siteFallback: () => null,
  siteProseFallback: () => null,
}));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
// The checks run the real code unless a test makes one's call refused, as admitCall refuses it.
vi.mock("@/src/story/memory/record", async (original) => {
  const actual = await original<typeof import("@/src/story/memory/record")>();
  return { ...actual, checkChapter: vi.fn(actual.checkChapter), findContradictions: vi.fn(actual.findContradictions) };
});

let writes = 0;
const sent: string[] = [];
const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
/** A writer that streams one chapter and reports `reported` as its usage. */
const streamed = (reported: typeof usage) =>
  new MockLanguageModelV4({
    doStream: async () => {
      writes++;
      sent.push("write");
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start" as const, warnings: [] },
            { type: "text-start" as const, id: "t" },
            { type: "text-delta" as const, id: "t", delta: "Agnes waited at the window.\n\n" },
            { type: "text-delta" as const, id: "t", delta: "Mrs. Hudson came up with the post." },
            { type: "text-end" as const, id: "t" },
            { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage: reported },
          ],
          chunkDelayInMs: null,
        }),
      };
    },
  });
const writer = streamed(usage);
models.choice = { provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel: writer } as ModelChoice;

const recorded = { ok: true, output: { reasoning: "Nothing new.", facts: [], retire: [] }, callId: "call", costUsd: 0, attemptIds: [] };
/** What the recorder records of the writer's second paragraph: one fact, quoted from the chapter. */
const HUDSON = { quote: "Mrs. Hudson came up with the post.", subject: "Mrs. Hudson", text: "Mrs. Hudson brought the post up.", kind: "event", holder: null, cites: [], knownToProtagonist: true, importance: 2 };
const BEAT = { place: "221 Baker Street", time: "January", present: [], events: ["Agnes waits at the window."], callback: "none", hook: "A knock comes at the door." };
const SCRIPT = Script.parse({ protagonist: { name: "Agnes Marlowe", about: "a pawnbroker's clerk" }, cast: [], beats: [BEAT, BEAT, BEAT] });

/** A call recorded in the ledger now, unless `createdAt` says when: its cost, or none. */
const recordCost = (db: Db, cost: string | null, createdAt?: Date) =>
  db
    .insertInto("model_call")
    .values({ id: randomUUID(), stage: "cap-test", unit: "cap-test", prompt_id: "p", prompt_version: 1, provider: "openai", model: "gpt-6-luna", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: cost, ...(createdAt ? { created_at: createdAt } : {}) })
    .execute();
const aDayAgo = () => new Date(Date.now() - 86_400_000);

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

describe("a stress run under a cap", () => {
  it("stops at the stop line before the next chapter's call, and keeps the chapter it wrote", async () => {
    const { db, drop } = await createTestDb();
    const choice = models.choice;
    try {
      writes = 0;
      const worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
      // A $5 call recorded before the run began is not in its cap.
      await recordCost(db, "5.000000", aDayAgo());
      // Chapter 1's call reports a million input tokens: on Luna that is about $0.20, past the stop line of a $0.10 cap.
      models.choice = { ...(choice as ModelChoice), languageModel: streamed({ ...usage, inputTokens: { total: 1_000_000, noCache: 1_000_000, cacheRead: 0, cacheWrite: 0 } }) };
      vi.mocked(callStructured).mockReset().mockResolvedValue(recorded as never);
      const budget = stressBudget(db, 0.1, await runStart(db));

      const { storyId, results } = await withBudget(budget, () => runStress(db, worldId, SCRIPT, { chapters: 3, budget }));

      expect(budget.halt?.reason).toBe("stopped");
      expect(writes).toBe(1);
      expect(results.map((r) => [r.number, r.remembered])).toEqual([[1, true]]);
      expect((await loadStory(db, storyId)).recorded).toEqual([1]);
    } finally {
      models.choice = choice;
      await drop();
    }
  });

  it("under a cap that holds, makes the same calls in the same order as under none", async () => {
    const once = async (capUsd: number | null) => {
      const { db, drop } = await createTestDb();
      try {
        sent.length = 0;
        const worldId = randomUUID();
        await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
        vi.mocked(callStructured).mockReset().mockImplementation(async (call) => {
          sent.push(`record ${String(call.unit).replace(/^story\/[^/]+\//, "")}`);
          return recorded as never;
        });
        const budget = capUsd === null ? null : stressBudget(db, capUsd, await runStart(db));
        const run = () => runStress(db, worldId, SCRIPT, { chapters: 3, budget: budget ?? undefined });
        const { results } = budget ? await withBudget(budget, run) : await run();
        return { results, calls: [...sent], halt: budget?.halt ?? null };
      } finally {
        await drop();
      }
    };
    const free = await once(null);
    expect(free.calls).toEqual(["write", "record memory/1", "write", "record memory/2", "write", "record memory/3"]);
    expect(await once(1000)).toEqual(free);
  });
});

describe("the cap counts the calls recorded since the run began", () => {
  it("does not count a call recorded before the run, and does count one recorded after it", async () => {
    const { db, drop } = await createTestDb();
    try {
      await recordCost(db, "5.000000", aDayAgo());
      const budget = stressBudget(db, 1, await runStart(db));
      (await budget.admit(0.01))();
      await recordCost(db, "0.900000");
      await expect(budget.admit(0.01)).rejects.toBeInstanceOf(BuildHalt);
      expect(budget.halt?.reason).toBe("stopped");
    } finally {
      await drop();
    }
  });

  it("halts on a call recorded since the run began that has no cost, rather than counting it as zero", async () => {
    const { db, drop } = await createTestDb();
    try {
      const since = await runStart(db);
      await recordCost(db, null);
      expect(await ledgerSince(db, since)).toEqual({ usd: 0, unpriced: 1 });
      const budget = stressBudget(db, 1, since);
      await expect(budget.admit(0.01)).rejects.toBeInstanceOf(BuildHalt);
      expect(budget.halt?.reason).toBe("stopped");
    } finally {
      await drop();
    }
  });
});

describe("a halt inside a check ends the run at its next safe point", () => {
  it("writes no chapter after it: the chapter whose check was refused stays unremembered", async () => {
    const { db, drop } = await createTestDb();
    try {
      writes = 0;
      vi.mocked(findContradictions).mockClear();
      vi.mocked(callStructured).mockReset().mockResolvedValue(recorded as never);
      const worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
      const budget = stressBudget(db, 1000, await runStart(db));
      // The check's call and its retry are both refused, as admitCall refuses them: the check swallows the refusal and returns null.
      const refused = async () => {
        await budget.admit(1e9).catch(() => undefined);
        return null;
      };
      vi.mocked(findContradictions).mockImplementationOnce(refused).mockImplementationOnce(refused);

      const { storyId, results } = await withBudget(budget, () => runStress(db, worldId, SCRIPT, { chapters: 3, budget }));

      expect(budget.halt?.reason).toBe("cap");
      expect(writes).toBe(1);
      expect((await loadStory(db, storyId)).chapter).toBe(1);
      expect(vi.mocked(findContradictions)).toHaveBeenCalledTimes(2);
      expect(results.map((r) => [r.number, r.remembered])).toEqual([[1, false]]);
    } finally {
      await drop();
    }
  });

  it("scores no plant after it: the plant whose check was refused is the last one scored", async () => {
    const { db, drop } = await createTestDb();
    try {
      const worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
      // The recorder records one fact per chapter, so the plants have facts to target.
      vi.mocked(callStructured).mockReset().mockResolvedValue({ ...recorded, output: { reasoning: "Notes.", facts: [HUDSON], retire: [] } } as never);
      const unhalted = stressBudget(db, 1000, await runStart(db));
      const { storyId } = await withBudget(unhalted, () => runStress(db, worldId, SCRIPT, { chapters: 3, budget: unhalted }));
      const facts = Object.values((await loadStory(db, storyId)).facts).sort((a, b) => a.chapter - b.chapter);
      const set = {
        about: "a fact is planted against",
        story: storyId,
        plants: [
          { factId: facts[0].id, kind: "event" as const, host: 2, sentence: "Agnes sent for a constable at once.", source: "test" },
          { factId: facts[1].id, kind: "event" as const, host: 3, sentence: "Agnes sent for a constable at once.", source: "test" },
        ],
      };
      const budget = stressBudget(db, 1000, await runStart(db));
      const refused = async () => {
        await budget.admit(1e9).catch(() => undefined);
        return null;
      };
      vi.mocked(checkChapter).mockClear().mockImplementationOnce(refused).mockImplementationOnce(refused);

      const scored = await withBudget(budget, () => checkPlants(db, set, "stress/plants", { budget }));

      expect(scored.map((r) => r.factId)).toEqual([facts[0].id]);
      expect(vi.mocked(checkChapter)).toHaveBeenCalledTimes(2);
      expect(budget.halt?.reason).toBe("cap");
    } finally {
      await drop();
    }
  });
});

describe("scripts/stress.ts", () => {
  const run = promisify(execFile);

  it("refuses a paid run without --max-usd, and a cap too small for its first call halts it with exit 2 before any call", async () => {
    const { db, url, drop } = await createTestDb();
    const env = { ...process.env, DATABASE_URL: url, OPENAI_API_KEY: "placeholder-not-a-key", ANTHROPIC_API_KEY: "" };
    try {
      const refused = await run("npx", ["tsx", "scripts/stress.ts"], { env, cwd: process.cwd() }).then(
        () => null,
        (e: { stderr: string; code: number }) => e,
      );
      expect(refused).toMatchObject({ code: 1 });
      expect(refused?.stderr).toMatch(/--max-usd is required/);

      await db.insertInto("world").values({ id: randomUUID(), name: "The Adventures of Sherlock Holmes" }).execute();
      const halted = await run("npx", ["tsx", "scripts/stress.ts", "--max-usd", "0.0001"], { env, cwd: process.cwd() }).then(
        () => null,
        (e: { stdout: string; code: number }) => e,
      );
      expect(halted).toMatchObject({ code: 2 });
      expect(halted?.stdout).toMatch(/STOPPED: the cap of \$0\.0001 would be passed by the next call/);
      expect(halted?.stdout).toMatch(/--resume /);
      const calls = await db.selectFrom("model_call").select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
      expect(Number(calls.n)).toBe(0);
      expect(await db.selectFrom("story").select("id").execute()).toHaveLength(1);
    } finally {
      await drop();
    }
  }, 180_000);
});
