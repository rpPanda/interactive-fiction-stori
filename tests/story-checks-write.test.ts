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
import { createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

const models = vi.hoisted(() => ({ primary: null as unknown }));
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
const chapter = (storyId: string, number = 1) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "lease_until"]).where("story_id", "=", storyId).where("number", "=", number).executeTakeFirstOrThrow();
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
    expect(await chapter(storyId, 2)).toEqual({ complete: false, error: "This chapter was held back because it went beyond this world's rating.", paragraphs: [], lease_until: null });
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
