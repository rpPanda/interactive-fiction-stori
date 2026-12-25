// The one release gate in the chapter writer (telling/write.ts). A chapter after the first with nothing stored is held whoever is waiting: it stores
// nothing while it streams, then goes through the consistency check and its one repair (the director's), then the output check with
// its one repair or a hold, and is released by one write. A chapter with paragraphs already stored streams live and is read once it is
// complete, and what is found is recorded for the author, never taken back. A story begun before the check is written as it always was.
// The model's stream and the checks' answers are scripted.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { checksBeforeRelease, repairBeforeRelease } from "@/src/story/memory/repair";
import { takeAction } from "@/src/story/state";
import { fallbackPick } from "@/src/story/telling/choices";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { editChapter } from "@/src/story/telling/edit";
import { writeChapter } from "@/src/story/telling/write";
import { retryFailed, writeOn } from "@/src/story/service";
import { shelveStory } from "@/src/story/shelf";
import { storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";

const models = vi.hoisted(() => {
  // A check that hangs is cut off after this long, so a test of it need not wait the real deadline.
  process.env.STORY_OUTPUT_CHECK_MS = "150";
  return { primary: null as unknown };
});
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/repair", async (original) => ({
  ...(await original<typeof import("@/src/story/memory/repair")>()),
  checksBeforeRelease: vi.fn(() => false),
  repairBeforeRelease: vi.fn(),
}));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/story/telling/edit", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/edit")>()),
  editChapter: vi.fn(async (_db: unknown, _context: unknown, _unit: string, paragraphs: string[], _notes: string[], _signal?: AbortSignal, sceneStarts?: number[]) => ({
    paragraphs,
    ...(sceneStarts ? { sceneStarts } : {}),
  })),
}));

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

const answers = vi.hoisted(() => ({ check: [] as unknown[], repair: [] as unknown[], developmental: [] as unknown[] }));
let db: Db;
let drop: () => Promise<void>;
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  (globalThis as { storyDb?: Db }).storyDb = db;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  delete (globalThis as { storyDb?: Db }).storyDb;
  await drop();
});
beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", undefined);
  vi.stubEnv("LLM_FALLBACK_API_KEY", undefined);
  answers.check = [];
  answers.repair = [];
  answers.developmental = [];
  models.primary = choice(writer(CHAPTER));
  vi.mocked(editChapter).mockClear();
  vi.mocked(callStructured).mockReset();
  vi.mocked(callStructured).mockImplementation((async (_ctx: unknown, prompt: { id: string }) => {
    const next =
      prompt.id === "story.output.check"
        ? answers.check.shift()
        : prompt.id === "story.output.repair"
          ? answers.repair.shift()
          : prompt.id === "telling.chapter.developmental.notes"
            ? answers.developmental.shift()
            : undefined;
    return next ? { ok: true, output: next, callId: "c", costUsd: 0, attemptIds: ["c"] } : { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
  }) as never);
});

const NEXT = "follow-ned";
const ROMANCE_NEXT = ROMANCE_SHORT.actions.find((action) => action.after === 1)!.key;
/** A story with chapter `number` planned and ready to be written: the first, or the second behind a choice (written ahead of a reader still on the first). */
async function planned(settings: object, number: 1 | 2 = 1, plan = PLAN, actor = "test") {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Checked world" }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan, settings: { ...SETTINGS, ...settings } }, actor);
  const start = await loadStory(db, storyId);
  const next = plan === PLAN ? NEXT : plan.actions.find((action) => action.after === 1)?.key ?? NEXT;
  if (number === 1) {
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(shortBrief(briefFor(start))), title: "One" }).execute();
  } else {
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(shortBrief(briefFor(start))), title: "One", paragraphs: JSON.stringify(["Earlier."]), complete: true }).execute();
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 2, branch: next, brief: JSON.stringify(shortBrief(briefFor(takeAction(start, next)))), title: "Two" }).execute();
  }
  return storyId;
}
const chapter = (storyId: string, number = 1) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "lease_until", "gate"]).where("story_id", "=", storyId).where("number", "=", number).executeTakeFirstOrThrow();
const chapterRetries = (storyId: string, number: number) => db.selectFrom("story_chapter").select(["retries", "retried_at"]).where("story_id", "=", storyId).where("number", "=", number).executeTakeFirstOrThrow();
const write = (storyId: string, number: 1 | 2 = 1, branch = number === 1 ? "" : NEXT) => writeChapter(db, { storyId, number, branch });
const writePrepared = (storyId: string) => writeChapter(db, { storyId, number: 1, branch: "" }, { prepared: true });
const flags = (storyId: string) => db.selectFrom("report").select(["reason", "note", "reporter_id", "resolved_at"]).where("story_id", "=", storyId).execute();
const checkCalls = () => vi.mocked(callStructured).mock.calls.filter((c) => (c[1] as { id: string }).id.startsWith("story.output"));
const developmentalCalls = () => vi.mocked(callStructured).mock.calls.filter((c) => (c[1] as { id: string }).id === "telling.chapter.developmental.notes");
const ids = () => checkCalls().map((c) => (c[1] as { id: string }).id);

describe("a held chapter that failed or whose writer stopped", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  /** The reader's choice into chapter 2 (the plan's own options after chapter 1, with `NEXT` taken). */
  async function choose(storyId: string) {
    const choices = PLAN.actions.filter((action) => action.after === 1).map((action) => ({ action: action.key, label: action.label, told: action.label, title: "A title" }));
    await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices }, { kind: "choice.make", after: 1, action: NEXT }], "test");
  }

  it("releases thrown failures, takes over expired leases, and stops takeovers at the daily retry cap", async () => {
    // A thrown error is token-fenced onto the chapter, and releases its lease.
    const thrown = await planned({ outputCheck: true }, 2);
    vi.mocked(editChapter).mockRejectedValueOnce(new Error("the editor fell over"));
    await expect(write(thrown, 2)).rejects.toThrow("the editor fell over");
    expect(await chapter(thrown, 2)).toMatchObject({ complete: false, lease_until: null, error: expect.stringContaining("the editor fell over") });
    await choose(thrown);
    expect((await storyView(db, thrown))!.failed).toBe(true);
    await write(thrown, 2);
    expect(await chapter(thrown, 2)).toMatchObject({ complete: false, paragraphs: [], error: expect.stringContaining("the editor fell over") });
    expect(await retryFailed(thrown)).toBe(true);
    answers.check = [verdict()];
    await write(thrown, 2);
    expect(await chapter(thrown, 2)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });

    // An expired lease stays available for automatic takeover; reading does not turn it into a failure.
    const died = await planned({ outputCheck: true }, 2);
    await choose(died);
    await db.updateTable("story_chapter").set({ gate: "held", lease_until: new Date(Date.now() + 60_000) }).where("story_id", "=", died).where("number", "=", 2).execute();
    expect((await storyView(db, died))!.failed).toBe(false);
    expect(await chapter(died, 2)).toMatchObject({ complete: false, error: null, gate: "held" });
    const key = `write/${died}`;
    const work = globalThis as unknown as { storyWork?: Map<string, symbol> };
    work.storyWork = new Map([[key, Symbol(key)]]);
    const editsBeforeLeaseExpiry = vi.mocked(editChapter).mock.calls.length;
    try {
      // An in-process writer's entry stays put while its chapter lease is still live.
      await writeOn(died);
      expect(vi.mocked(editChapter)).toHaveBeenCalledTimes(editsBeforeLeaseExpiry);
      await db.updateTable("story_chapter").set({ lease_until: new Date(Date.now() - 60_000) }).where("story_id", "=", died).where("number", "=", 2).execute();
      // Once the lease expires, writeOn supersedes that entry and takes over the chapter.
      answers.check = [verdict()];
      await writeOn(died);
    } finally {
      delete work.storyWork;
    }
    expect(await chapter(died, 2)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    expect(await chapterRetries(died, 2)).toMatchObject({ retries: 1, retried_at: expect.any(Date) });

    // A later dead writer cannot exceed the same three-retry daily cap used by an explicit retry.
    const capped = await planned({ outputCheck: true }, 2);
    await db
      .updateTable("story_chapter")
      .set({ gate: "held", lease_until: new Date(Date.now() - 60_000), retries: 3, retried_at: new Date() })
      .where("story_id", "=", capped)
      .where("number", "=", 2)
      .execute();
    const editsBeforeCap = vi.mocked(editChapter).mock.calls.length;
    await write(capped, 2);
    expect(await chapter(capped, 2)).toMatchObject({
      complete: false,
      paragraphs: [],
      lease_until: null,
      error: "The writer stopped before the chapter was finished.",
    });
    expect(await chapterRetries(capped, 2)).toMatchObject({ retries: 3 });
    expect(vi.mocked(editChapter)).toHaveBeenCalledTimes(editsBeforeCap);
  });
});

const CLEAN = ["The ferryman came up the slip with his face open to the bone.", "Hester went down the stair for the constable."];
const REPAIRED = "The ferryman came up the slip, pale and cut about the face, and Hester looked away.";

describe("a chapter written ahead of its reader, in a story begun with the output check", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("tells the reading the clue its choice leads to, before the reader has made that choice", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    const found = PLAN.actions.find((action) => action.key === NEXT)!.effects.reveals;
    expect(found.length).toBeGreaterThan(0);
    const clues = PLAN.threads.flatMap((t) => t.reveals.filter((r) => found.includes(r.key)).map((r) => r.text));
    expect((await loadStory(db, storyId)).reveals).toEqual([]);
    expect(checkCalls()[0][2]).toMatchObject({ clues });
  });

  it("stores nothing while it streams and is released as written when the reading is clean", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    // A chapter written ahead gets no developmental review.
    expect(developmentalCalls()).toHaveLength(0);
    expect(vi.mocked(callStructured).mock.calls.map((c) => (c[1] as { id: string }).id)).toEqual(["story.output.check"]);
    expect(ids()).toEqual(["story.output.check"]);
    expect(editChapter).toHaveBeenCalledTimes(1);
  });

  it("keeps a rejected editor draft, logs the rejection, and still runs release checks", async () => {
    const storyId = await planned({ outputCheck: true }, 2);
    const rejection = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(editChapter).mockResolvedValueOnce({
      paragraphs: CLEAN,
      status: "rejected",
      reason: "must-item evidence did not match",
    });
    answers.check = [verdict()];

    try {
      await write(storyId, 2);
      expect(rejection).toHaveBeenCalledWith(expect.stringContaining("editor reply rejected"));
    } finally {
      rejection.mockRestore();
    }

    expect(ids()).toEqual(["story.output.check"]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN, gate: "released" });
  });

  it("does not send age rules for a mystery chapter", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect((checkCalls()[0][2] as { minors: string[] }).minors).toEqual([]);
  });

  it("uses one developmental revision before the output check, and checks and releases that revision", async () => {
    const revised = ["The ferryman came up the slip, his face pale and cut.", "Hester looked away, then went down the stair for the constable."];
    answers.developmental = [{ notes: [{ focus: "purpose", paragraphs: [1], note: "The action does not turn the chapter's purpose." }] }];
    answers.check = [verdict()];
    const model = scripted([{ text: CHAPTER, ends: "stop" }, { text: revised.join("\n\n"), ends: "stop" }]);
    models.primary = choice(model);
    const storyId = await planned({ outputCheck: true }, 1);

    await writePrepared(storyId);

    expect(model.doStreamCalls).toHaveLength(2);
    expect((checkCalls()[0][2] as { paragraphs: string[] }).paragraphs).toEqual(revised);
    expect(await chapter(storyId, 1)).toMatchObject({ complete: true, error: null, paragraphs: revised });
    expect(vi.mocked(callStructured).mock.calls.map((c) => (c[1] as { id: string }).id)).toEqual(["telling.chapter.developmental.notes", "story.output.check"]);
  });

  it("keeps the original draft when the developmental review fails or its revision is invalid", async () => {
    const failedReview = await planned({ outputCheck: true }, 1);
    answers.check = [verdict()];
    await writePrepared(failedReview);
    expect((checkCalls()[0][2] as { paragraphs: string[] }).paragraphs).toEqual(CLEAN);
    expect(await chapter(failedReview)).toMatchObject({ complete: true, paragraphs: CLEAN });

    vi.mocked(callStructured).mockClear();
    answers.developmental = [{ notes: [{ focus: "motive", paragraphs: [1], note: "The choice has no legible motive." }] }];
    answers.check = [verdict()];
    const model = scripted([{ text: CHAPTER, ends: "stop" }, { text: "Too short.", ends: "stop" }]);
    models.primary = choice(model);
    const invalidRevision = await planned({ outputCheck: true }, 1);
    await writePrepared(invalidRevision);

    expect(model.doStreamCalls).toHaveLength(2);
    expect((checkCalls()[0][2] as { paragraphs: string[] }).paragraphs).toEqual(CLEAN);
    expect(await chapter(invalidRevision)).toMatchObject({ complete: true, paragraphs: CLEAN });
  });

  it("holds a romantic chapter when its reader-supplied lead has unknown age", async () => {
    answers.check = [verdict({ minorRomance: { found: true, paragraph: 0, quote: "" } })];
    const storyId = await planned({ outputCheck: true, protagonist: { ...SETTINGS.protagonist, about: "" } }, 2, ROMANCE_SHORT);
    await write(storyId, 2, ROMANCE_NEXT);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, gate: "held", paragraphs: [], error: expect.stringContaining("may be a minor") });
    const input = checkCalls()[0][2] as { minors: string[] };
    expect(input.minors).toContain("Hester Dunn (age not given)");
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
    vi.mocked(checksBeforeRelease).mockReturnValueOnce(true);
    vi.mocked(repairBeforeRelease).mockImplementationOnce(async (_db, id, _state, paragraphs) => {
      order.push("contradiction repair");
      storedMeanwhile = (await chapter(id, 2)).paragraphs;
      return { paragraphs: paragraphs.map((p) => p.replace("face open to the bone", "face cut open")), findings: [], repaired: true };
    });
    // The output check reads the chapter as the contradiction repair left it.
    const flaggedAfter = verdict({ rating: { found: true, paragraph: 1, quote: "face cut open" } });
    answers.check = [flaggedAfter, verdict()];
    answers.repair = [{ reasoning: "Toned down.", rewrites: [{ index: 1, text: REPAIRED }] }];
    vi.mocked(callStructured).mockImplementation((async (_ctx: unknown, prompt: { id: string }) => {
      if (prompt.id === "story.output.check") {
        order.push("output check");
        return { ok: true, output: answers.check.shift(), callId: "c", costUsd: 0, attemptIds: ["c"] };
      }
      const next = prompt.id === "story.output.repair" ? answers.repair.shift() : undefined;
      return next ? { ok: true, output: next, callId: "c", costUsd: 0, attemptIds: ["c"] } : { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
    }) as never);
    const storyId = await planned({ outputCheck: true, director: 2 }, 2);
    await write(storyId, 2);
    expect(order).toEqual(["contradiction repair", "output check", "output check"]);
    expect(storedMeanwhile).toEqual([]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, paragraphs: [REPAIRED, CLEAN[1]] });
  });
});

describe("a held chapter never stores text before the gate has passed it", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());
  const DRAFT = "A draft that was never checked.\n\nIt breaks off here, with the stream";
  /** What the story_chapter row holds at the moment the output check is asked, which is the moment before the one write. */
  const storedAtCheck = (storyId: string, seen: unknown[]) =>
    vi.mocked(callStructured).mockImplementation((async (_ctx: unknown, prompt: { id: string }) => {
      if (prompt.id === "story.output.check") {
        seen.push((await chapter(storyId, 2)).paragraphs);
        return { ok: true, output: verdict(), callId: "c", costUsd: 0, attemptIds: ["c"] };
      }
      return { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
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
    vi.mocked(callStructured).mockImplementation((async (ctx: { signal?: AbortSignal }, prompt: { id: string }) => {
      if (prompt.id !== "story.output.check") return { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
      return new Promise((resolve) => ctx.signal?.addEventListener("abort", () => resolve({ ok: false, error: "aborted", callId: "c", attemptIds: [] })));
    }) as never);
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: "This chapter could not be checked, so it was held back." });
  });
});

describe("a chapter that already has paragraphs stored is never moved to held", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());
  const PREFIX = ["The cab stopped at the corner.", "Hester paid the driver."];

  it("keeps the prefix a live writer stored before its run stopped, and resumes it live, even for a writer that saw the story before the reader reached the chapter", async () => {
    // The story is still on chapter 1, as the second writer read it: chapter 2 looks written ahead. The row is as the live writer's halt left it: N paragraphs, no lease, no gate.
    const storyId = await planned({ outputCheck: true }, 2);
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(PREFIX), lease_until: null }).where("story_id", "=", storyId).where("number", "=", 2).execute();
    const model = scripted([{ text: "A light burned upstairs in the room where the lamp had been left.", ends: "stop" }]);
    models.primary = choice(model);
    const stored: unknown[] = [];
    vi.mocked(callStructured).mockImplementationOnce((async () => {
      stored.push((await chapter(storyId, 2)).paragraphs);
      return { ok: true, output: verdict({ rating: { found: true, paragraph: 2, quote: "Hester paid the driver." } }), callId: "c", costUsd: 0, attemptIds: ["c"] };
    }) as never);
    await write(storyId, 2);
    // It carried on after the prefix, as a live chapter: the prefix was told to the writer, never cleared, and the chapter was never marked held.
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("already_written");
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("Hester paid the driver.");
    expect(stored).toEqual([[...PREFIX, "A light burned upstairs in the room where the lamp had been left."]]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: null, paragraphs: [...PREFIX, "A light burned upstairs in the room where the lamp had been left."] });
    // Read once, after it was complete, and the finding recorded; nothing repaired, nothing taken back.
    expect(ids()).toEqual(["story.output.check"]);
    expect(await flags(storyId)).toEqual([expect.objectContaining({ note: expect.stringContaining("Chapter 2 was released as it was written") })]);
  });

  it("holds a chapter with nothing stored, as before: the same writer, the same story, the row empty", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, gate: "released", paragraphs: CLEAN });
  });
});

describe("only a reader's retry clears a chapter's error, and retries are counted", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());
  const clear = async (storyId: string) => (await import("@/src/story/service")).retryFailed(storyId);

  it("leaves a chapter that has an error alone: claiming it does not clear it, and no writer streams it", async () => {
    const model = scripted([{ text: CHAPTER, ends: "stop" }]);
    models.primary = choice(model);
    const storyId = await planned({ outputCheck: true });
    await db.updateTable("story_chapter").set({ error: "boom" }).where("story_id", "=", storyId).where("number", "=", 1).execute();
    const { claim } = await import("@/src/story/telling/write");
    expect(await claim(db, { storyId, number: 1, branch: "" })).toBeNull();
    await write(storyId);
    expect(model.doStreamCalls).toHaveLength(0);
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: "boom", paragraphs: [] });
  });

  it("stops a chapter the gate holds every time at the cap, with the plain message: a hold fails no prose call, and every admitted retry is counted", async () => {
    const storyId = await planned({ outputCheck: true }, 2);
    const hold = () => {
      answers.check = [flagged, flagged];
      answers.repair = [{ reasoning: "Tried.", rewrites: [{ index: 1, text: "The ferryman came up the slip with his face open to the bone, again, and Hester stared." }] }];
    };
    hold();
    await write(storyId, 2);
    // The reader reaches the chapter and asks for it again, as often as they are let.
    const picks = fallbackPick(await loadStory(db, storyId)).map((a) => a.key);
    await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices: picks.map((action) => ({ action, label: action, told: action, title: "A title" })) }, { kind: "choice.make", after: 1, action: NEXT }], "test");
    const admitted: boolean[] = [];
    for (let i = 0; i < 5; i++) {
      admitted.push(await clear(storyId));
      hold();
      await write(storyId, 2);
    }
    expect(admitted).toEqual([true, true, true, false, false]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: "This chapter was held back because it went beyond this world's rating." });
    // The gate ran for the first write and the three admitted retries, and for nothing after the cap.
    expect(checkCalls().filter((c) => (c[1] as { id: string }).id === "story.output.check")).toHaveLength(8);
    expect((await db.selectFrom("story_chapter").select("retries").where("story_id", "=", storyId).where("number", "=", 2).executeTakeFirstOrThrow()).retries).toBe(3);
  });

  it("counts admitted retries in one statement: simultaneous requests cannot pass the cap together", async () => {
    const storyId = await planned({ outputCheck: true });
    await db.updateTable("story_chapter").set({ error: "boom" }).where("story_id", "=", storyId).where("number", "=", 1).execute();
    const results: boolean[] = [];
    for (let round = 0; round < 3; round++) {
      // Six at once on a chapter that has failed: one is admitted, the rest find the error already cleared.
      results.push(...(await Promise.all(Array.from({ length: 6 }, () => clear(storyId)))));
      await db.updateTable("story_chapter").set({ error: "boom" }).where("story_id", "=", storyId).where("number", "=", 1).execute();
    }
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await Promise.all(Array.from({ length: 6 }, () => clear(storyId)))).toEqual([false, false, false, false, false, false]);
  });
});

describe("a template opening held until the output check", () => {
  beforeEach(() => {
    vi.mocked(callStructured).mockClear();
    vi.mocked(repairBeforeRelease).mockClear();
  });

  it("releases clean text only after the mandatory check, without the prepared-story pipeline", async () => {
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");
    const atCheck: unknown[] = [];
    vi.mocked(callStructured).mockImplementationOnce(async () => {
      const current = await chapter(storyId);
      atCheck.push({ complete: current.complete, paragraphs: current.paragraphs });
      return { ok: true, output: verdict(), callId: "c", costUsd: 0, attemptIds: ["c"] };
    });

    await write(storyId);

    expect(atCheck).toEqual([{ complete: false, paragraphs: [] }]);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CLEAN });
    expect(ids()).toEqual(["story.output.check"]);
    expect(editChapter).not.toHaveBeenCalled();
    expect(repairBeforeRelease).not.toHaveBeenCalled();
    expect(developmentalCalls()).toHaveLength(0);
  });

  it("releases a repaired opening and does not review it again after completion", async () => {
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");
    answers.check = [flagged, verdict()];
    answers.repair = [{ reasoning: "Toned down.", rewrites: [{ index: 1, text: REPAIRED }] }];

    await write(storyId);

    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: [REPAIRED, CLEAN[1]] });
    expect(ids()).toEqual(["story.output.check", "story.output.repair", "story.output.check"]);
    expect(editChapter).not.toHaveBeenCalled();
    expect(repairBeforeRelease).not.toHaveBeenCalled();
  });

  it("does not expose a new opening before its mandatory output check passes", async () => {
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");
    const atCheck: unknown[] = [];
    vi.mocked(callStructured).mockImplementationOnce(async () => {
      const current = await chapter(storyId);
      atCheck.push({ complete: current.complete, paragraphs: current.paragraphs });
      return { ok: true, output: flagged, callId: "c", costUsd: 0, attemptIds: ["c"] };
    });

    await write(storyId);

    expect(atCheck).toEqual([{ complete: false, paragraphs: [] }]);
    expect(await chapter(storyId)).toMatchObject({
      complete: false,
      paragraphs: [],
      lease_until: null,
      gate: "held",
      error: expect.stringContaining("held back"),
    });
    expect(editChapter).not.toHaveBeenCalled();
    expect(repairBeforeRelease).not.toHaveBeenCalled();
  });

  it("keeps a timed-out opening empty and recoverable", async () => {
    vi.mocked(callStructured).mockImplementationOnce(((ctx: { signal?: AbortSignal }) =>
      new Promise((resolve) => ctx.signal?.addEventListener("abort", () => resolve({ ok: false, error: "aborted", callId: "c", attemptIds: [] })))) as never);
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");

    await write(storyId);

    expect(await chapter(storyId)).toMatchObject({
      complete: false,
      paragraphs: [],
      lease_until: null,
      gate: "held",
      error: "This chapter could not be checked, so it was held back.",
    });
  });

  it("does not let a stale checker complete an opening after its lease changes", async () => {
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");
    const replacementLease = new Date(Date.now() + 60_000);
    vi.mocked(callStructured).mockImplementationOnce(async () => {
      await db
        .updateTable("story_chapter")
        .set({ lease_until: replacementLease })
        .where("story_id", "=", storyId)
        .where("number", "=", 1)
        .where("branch", "=", "")
        .execute();
      return { ok: true, output: verdict(), callId: "c", costUsd: 0, attemptIds: ["c"] };
    });

    await write(storyId);

    expect(await chapter(storyId)).toMatchObject({
      complete: false,
      paragraphs: [],
      lease_until: replacementLease,
      gate: "held",
      error: null,
    });
  });

  it("never completes an empty opening", async () => {
    models.primary = choice(writer(""));
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");

    await write(storyId);

    expect(await chapter(storyId)).toMatchObject({
      complete: false,
      paragraphs: [],
      lease_until: null,
      gate: "held",
      error: expect.any(String),
    });
    expect(checkCalls()).toHaveLength(0);
  });

  it("takes a stored prefix of a template opening back under the lease: nothing is stored while its check reads it, and the final text is checked", async () => {
    const storyId = await planned({ outputCheck: true }, 1, PLAN, "shelf");
    const prefix = ["The cab stopped at the corner.", "Hester paid the driver."];
    await db
      .updateTable("story_chapter")
      .set({ paragraphs: JSON.stringify(prefix) })
      .where("story_id", "=", storyId)
      .where("number", "=", 1)
      .execute();
    const atCheck: unknown[] = [];
    vi.mocked(callStructured).mockImplementationOnce(async () => {
      const current = await chapter(storyId);
      atCheck.push({ complete: current.complete, gate: current.gate, paragraphs: current.paragraphs });
      return { ok: true, output: verdict(), callId: "c", costUsd: 0, attemptIds: ["c"] };
    });

    await write(storyId);

    expect(atCheck).toEqual([{ complete: false, gate: "held", paragraphs: [] }]);
    expect(await chapter(storyId)).toMatchObject({
      complete: true,
      error: null,
      gate: "released",
      paragraphs: [...prefix, ...CLEAN],
    });
    expect(ids()).toEqual(["story.output.check"]);
  });
});

describe("a chapter that streams live to a waiting reader", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("keeps every paragraph when the check finds something, and records the finding for the author instead of holding", async () => {
    answers.check = [flagged];
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    expect(developmentalCalls()).toHaveLength(0);
    expect(editChapter).not.toHaveBeenCalled();
    // Read once, never repaired.
    expect(ids()).toEqual(["story.output.check"]);
    expect(await flags(storyId)).toEqual([{ reason: "rating", note: "Chapter 1 was released as it was written, and the output check found that it goes beyond the world's rating.", reporter_id: null, resolved_at: null }]);
    // The same finding is not recorded twice.
    const { flagChapter } = await import("@/src/story/checks/flags");
    await flagChapter(db, storyId, 1, [{ kind: "rating", paragraph: 0, why: "x" }]);
    expect(await flags(storyId)).toHaveLength(1);
  });

  it("records a romance finding for an unknown-age lead after the chapter is already complete", async () => {
    answers.check = [verdict({ minorRomance: { found: true, paragraph: 0, quote: "" } })];
    const storyId = await planned({ outputCheck: true, protagonist: { ...SETTINGS.protagonist, about: "" } }, 1, ROMANCE_SHORT);
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CLEAN });
    const input = checkCalls()[0][2] as { minors: string[] };
    expect(input.minors).toContain("Hester Dunn (age not given)");
    expect(await flags(storyId)).toEqual([expect.objectContaining({ note: expect.stringContaining("may be a minor in a romance") })]);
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

describe("a reader's first chapter is shelved only once its own check reads it clean", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("is released by a clean reading, and then shelves", async () => {
    answers.check = [verdict()];
    const storyId = await planned({ outputCheck: true });
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, gate: "released" });
    expect(await shelveStory(db, storyId)).toMatchObject({ ok: true, fresh: true });
  });

  it("is not released by a finding or by a reading that could not be made, and is refused", async () => {
    answers.check = [flagged];
    const found = await planned({ outputCheck: true });
    await write(found);
    expect(await chapter(found)).toMatchObject({ complete: true, gate: null });
    expect(await shelveStory(db, found)).toMatchObject({ ok: false, reason: expect.stringMatching(/first chapter/) });

    // The reading queue is empty now, so this chapter's reading cannot be made.
    const unread = await planned({ outputCheck: true });
    await write(unread);
    expect(await chapter(unread)).toMatchObject({ complete: true, gate: null });
    expect(await shelveStory(db, unread)).toMatchObject({ ok: false, reason: expect.stringMatching(/first chapter/) });
  });
});

describe("a chapter written ahead with nothing stored is held whoever is waiting for it", () => {
  beforeEach(() => void vi.mocked(callStructured).mockClear());

  it("is held with its reason when the output check still flags it after its one repair, and nothing is recorded as a finding", async () => {
    answers.check = [flagged];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: "This chapter was held back because it went beyond this world's rating." });
    expect(developmentalCalls()).toHaveLength(0);
    expect(editChapter).toHaveBeenCalledTimes(1);
    // Read once, repaired once (the repair here has no answer scripted), and held.
    expect(ids()).toEqual(["story.output.check", "story.output.repair"]);
    expect(await flags(storyId)).toEqual([]);
  });

  it("is held as one that cannot be checked when its output check hangs past its deadline", async () => {
    vi.mocked(callStructured).mockImplementationOnce(((ctx: { signal?: AbortSignal }) => new Promise((resolve) => ctx.signal?.addEventListener("abort", () => resolve({ ok: false, error: "aborted", callId: "c", attemptIds: [] })))) as never);
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: "This chapter could not be checked, so it was held back." });
    expect(await flags(storyId)).toEqual([]);
  });

  it("is released as written when it is clean, and held when its check could not be made", async () => {
    answers.check = [verdict()];
    const clean = await planned({ outputCheck: true }, 2);
    await write(clean, 2);
    const unread = await planned({ outputCheck: true }, 2);
    await write(unread, 2);
    expect(await chapter(clean, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CLEAN });
    expect(await flags(clean)).toEqual([]);
    expect(await flags(unread)).toEqual([]);
    expect(await chapter(unread, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: "This chapter could not be checked, so it was held back." });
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
    expect(callStructured).not.toHaveBeenCalled();
  });
});
