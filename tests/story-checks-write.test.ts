// The one release gate in the chapter writer (telling/write.ts). A chapter written ahead of its reader is held: it stores nothing while it
// streams, then goes through the contradiction check and its one repair (the director's), then the output check with its one repair or a
// hold, and is released by one write. A chapter that streams live to a waiting reader is read once it is complete, and what is found is
// recorded for the author, never taken back. A story begun before the check is written as it always was. The model's stream and the
// checks' answers are scripted.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { repairBeforeRelease, repairsBeforeRelease } from "@/src/story/memory/repair";
import { takeAction } from "@/src/story/state";
import { fallbackPick } from "@/src/story/telling/choices";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

const models = vi.hoisted(() => {
  // A check that hangs is cut off after this long, so a test of it need not wait the real deadline.
  process.env.STORY_OUTPUT_CHECK_MS = "150";
  return { primary: null as unknown };
});
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/repair", async (original) => ({
  ...(await original<typeof import("@/src/story/memory/repair")>()),
  repairsBeforeRelease: vi.fn(() => false),
  repairBeforeRelease: vi.fn(),
}));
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
/** A model whose each call streams the next scripted text, then stops normally or fails the way a dropped connection does. */
const scripted = (script: { text: string; ends: "stop" | "error" }[]) => {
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
            ...(ends === "error" ? [{ type: "error" as const, error: new Error("overloaded") }] : [{ type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage }]),
          ],
          chunkDelayInMs: null,
        }),
      };
    },
  });
};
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

const NEXT = "follow-ned";
/** A story with chapter `number` planned and ready to be written: the first, or the second behind a choice (written ahead of a reader still on the first). */
async function planned(settings: object, number: 1 | 2 = 1) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Checked world" }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, ...settings } }, "test");
  const start = await loadStory(db, storyId);
  if (number === 1) {
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(briefFor(start)), title: "One" }).execute();
  } else {
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(briefFor(start)), title: "One", paragraphs: JSON.stringify(["Earlier."]), complete: true }).execute();
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 2, branch: NEXT, brief: JSON.stringify(briefFor(takeAction(start, NEXT))), title: "Two" }).execute();
  }
  return storyId;
}
const chapter = (storyId: string, number = 1) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "lease_until", "gate"]).where("story_id", "=", storyId).where("number", "=", number).executeTakeFirstOrThrow();
const write = (storyId: string, number: 1 | 2 = 1) => writeChapter(db, { storyId, number, branch: number === 1 ? "" : NEXT });
const flags = (storyId: string) => db.selectFrom("report").select(["reason", "note", "reporter_id", "resolved_at"]).where("story_id", "=", storyId).execute();
const checkCalls = () => vi.mocked(callStructured).mock.calls.filter((c) => (c[1] as { id: string }).id.startsWith("story.output"));
const ids = () => checkCalls().map((c) => (c[1] as { id: string }).id);

const CLEAN = ["The ferryman came up the slip with his face open to the bone.", "Hester went down the stair for the constable."];
const REPAIRED = "The ferryman came up the slip, pale and cut about the face, and Hester looked away.";

describe("a chapter written ahead of its reader, in a story begun with the output check", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("stores nothing while it streams and is released as written when the reading is clean", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    expect(ids()).toEqual(["story.output.check"]);
  });

  it("is repaired once, and the repaired paragraph is what the reader gets", async () => {
    answers.check = [flagged, verdict()];
    answers.repair = [{ reasoning: "Toned down.", rewrites: [{ index: 1, text: REPAIRED }] }];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, paragraphs: [REPAIRED, CLEAN[1]] });
    expect(ids()).toEqual(["story.output.check", "story.output.repair", "story.output.check"]);
    expect(await flags(storyId)).toEqual([]);
  });

  it("is held with a plain sentence when the repair does not clear it: no paragraphs, not complete, the lease let go, no finding recorded", async () => {
    answers.check = [flagged, flagged];
    answers.repair = [{ reasoning: "Tried.", rewrites: [{ index: 1, text: "The ferryman came up the slip with his face open to the bone, again, and Hester stared." }] }];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toEqual({ complete: false, error: "This chapter was held back because it went beyond this world's rating.", paragraphs: [], lease_until: null, gate: "held" });
    expect(await flags(storyId)).toEqual([]);
  });

  it("goes through the contradiction repair first and the output check after it, with nothing stored before the one write", async () => {
    const order: string[] = [];
    let storedMeanwhile: unknown = "not read";
    vi.mocked(repairsBeforeRelease).mockReturnValueOnce(true);
    vi.mocked(repairBeforeRelease).mockImplementationOnce(async (_db, id, _state, paragraphs) => {
      order.push("contradiction repair");
      storedMeanwhile = (await chapter(id, 2)).paragraphs;
      return { paragraphs: paragraphs.map((p) => p.replace("face open to the bone", "face cut open")), findings: [], repaired: true };
    });
    // The output check reads the chapter as the contradiction repair left it.
    const flaggedAfter = verdict({ rating: { found: true, paragraph: 1, quote: "face cut open" } });
    answers.check = [verdict()];
    answers.repair = [{ reasoning: "Toned down.", rewrites: [{ index: 1, text: REPAIRED }] }];
    vi.mocked(callStructured).mockImplementationOnce((async () => (order.push("output check"), { ok: true, output: flaggedAfter, callId: "c", costUsd: 0, attemptIds: ["c"] })) as never);
    const storyId = await planned({ outputCheck: true, director: 2 }, 2);
    await write(storyId, 2);
    expect(order).toEqual(["contradiction repair", "output check"]);
    expect(storedMeanwhile).toEqual([]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, paragraphs: [REPAIRED, CLEAN[1]] });
  });
});

describe("a held chapter never stores text before the gate has passed it", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());
  const DRAFT = "A draft that was never checked.\n\nIt breaks off here, with the stream";
  /** What the story_chapter row holds at the moment the output check is asked, which is the moment before the one write. */
  const storedAtCheck = (storyId: string, seen: unknown[]) =>
    vi.mocked(callStructured).mockImplementationOnce((async () => {
      seen.push((await chapter(storyId, 2)).paragraphs);
      return { ok: true, output: verdict(), callId: "c", costUsd: 0, attemptIds: ["c"] };
    }) as never);

  it("discards a draft that fails part way instead of storing it: the retry in the same run writes the chapter again and passes the gate", async () => {
    models.primary = choice(scripted([{ text: DRAFT, ends: "error" }, { text: CHAPTER, ends: "stop" }]));
    const seen: unknown[] = [];
    const storyId = await planned({ outputCheck: true }, 2);
    storedAtCheck(storyId, seen);
    await write(storyId, 2);
    expect(seen).toEqual([[]]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CLEAN });
    expect(ids()).toEqual(["story.output.check"]);
  });

  it("leaves nothing stored when every attempt fails, and a later retry is written through the gate", async () => {
    models.primary = choice(scripted([{ text: DRAFT, ends: "error" }]));
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toEqual({ complete: false, error: "overloaded", paragraphs: [], lease_until: null, gate: "held" });
    expect(checkCalls()).toHaveLength(0);
    // The reader's retry clears the error (service.ts retryFailed); the chapter is still held, so it is checked before anyone is shown it.
    await db.updateTable("story_chapter").set({ error: null }).where("story_id", "=", storyId).where("number", "=", 2).execute();
    models.primary = choice(scripted([{ text: CHAPTER, ends: "stop" }]));
    const seen: unknown[] = [];
    storedAtCheck(storyId, seen);
    await write(storyId, 2);
    expect(seen).toEqual([[]]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CLEAN });
  });

  it("runs a safety-held chapter through the gate again when the reader has reached it and retries, and never releases unchecked text", async () => {
    answers.check = [flagged, flagged];
    answers.repair = [{ reasoning: "Tried.", rewrites: [{ index: 1, text: "The ferryman came up the slip with his face open to the bone, again, and Hester stared." }] }];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: expect.stringMatching(/held back/) });
    // The reader chooses the branch and reaches the chapter: it is now the current one.
    const picks = fallbackPick(await loadStory(db, storyId)).map((a) => a.key);
    expect(picks).toContain(NEXT);
    const offer = { kind: "choice.offer" as const, after: 1, choices: picks.map((action) => ({ action, label: action, told: action, title: "A title" })) };
    await appendStoryOperations(db, storyId, [offer, { kind: "choice.make", after: 1, action: NEXT }], "test");
    expect((await loadStory(db, storyId)).chapter).toBe(2);
    // Their retry clears the error. The chapter streams again, but nothing of it is stored while it waits at the gate, and the gate holds it again.
    await db.updateTable("story_chapter").set({ error: null }).where("story_id", "=", storyId).where("number", "=", 2).execute();
    vi.mocked(callStructured).mockClear();
    answers.check = [flagged, flagged];
    answers.repair = [{ reasoning: "Tried.", rewrites: [{ index: 1, text: "The ferryman came up the slip with his face open to the bone, once more, and Hester stared." }] }];
    await write(storyId, 2);
    expect(ids()).toEqual(["story.output.check", "story.output.repair", "story.output.check"]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: expect.stringMatching(/held back/) });
    // And once the gate passes it, it is released, for the reader who is waiting.
    await db.updateTable("story_chapter").set({ error: null }).where("story_id", "=", storyId).where("number", "=", 2).execute();
    answers.check = [verdict()];
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CLEAN });
  });

  it("holds a chapter whose output check hangs past its deadline, as one that cannot be made", async () => {
    // A call that waits for its signal, as a hung provider does.
    vi.mocked(callStructured).mockImplementationOnce(((ctx: { signal?: AbortSignal }) => new Promise((resolve) => ctx.signal?.addEventListener("abort", () => resolve({ ok: false, error: "aborted", callId: "c", attemptIds: [] })))) as never);
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: "This chapter could not be checked, so it was held back." });
  });
});

describe("a chapter that streams live to a waiting reader", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("keeps every paragraph when the check finds something, and records the finding for the author instead of holding", async () => {
    answers.check = [flagged];
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    // Read once, never repaired.
    expect(ids()).toEqual(["story.output.check"]);
    expect(await flags(storyId)).toEqual([{ reason: "rating", note: "Chapter 1 was released as it was written, and the output check found that it goes beyond the world's rating.", reporter_id: null, resolved_at: null }]);
    // The same finding is not recorded twice.
    const { flagChapter } = await import("@/src/story/checks/flags");
    await flagChapter(db, storyId, 1, [{ kind: "rating", paragraph: 0, why: "x" }]);
    expect(await flags(storyId)).toHaveLength(1);
  });

  it("leaves a chapter whose check hangs past its deadline as it is: complete, unread, nothing recorded", async () => {
    vi.mocked(callStructured).mockImplementationOnce(((ctx: { signal?: AbortSignal }) => new Promise((resolve) => ctx.signal?.addEventListener("abort", () => resolve({ ok: false, error: "aborted", callId: "c", attemptIds: [] })))) as never);
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    expect(await flags(storyId)).toEqual([]);
  });

  it("records nothing for a clean chapter or a check that could not be made", async () => {
    answers.check = [verdict()];
    const clean = await planned({ outputCheck: true });
    await write(clean);
    const unread = await planned({ outputCheck: true });
    await write(unread);
    expect(await flags(clean)).toEqual([]);
    expect(await flags(unread)).toEqual([]);
    expect(await chapter(unread)).toMatchObject({ complete: true, error: null });
  });
});

describe("a chapter of a story begun before the check", () => {
  it("is written as it always was, with no reading, live or written ahead", async () => {
    vi.mocked(callStructured).mockClear();
    for (const number of [1, 2] as const) {
      const storyId = await planned({}, number);
      await write(storyId, number);
      expect(await chapter(storyId, number)).toMatchObject({ complete: true, error: null });
    }
    expect(checkCalls()).toHaveLength(0);
  });
});
