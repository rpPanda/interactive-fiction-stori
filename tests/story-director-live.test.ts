// A chapter written ahead in a version 2 story is held through continuity, contradiction, developmental and output checks;
// a chapter the reader is waiting on is stored only once whole, then left to the memory step (src/story/telling/write.ts).
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { briefFor } from "@/src/story/director";
import { WORLD_VOICE } from "@/src/story/plan-telling";
import { takeAction, type Finding, type Settings } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

const seen = vi.hoisted(() => ({
  stored: [] as string[][],
  order: [] as string[],
  atGate: [] as { step: string; paragraphs: string[]; complete: boolean }[],
  text: null as string[] | null,
  checkSignal: undefined as AbortSignal | undefined,
  structured: 0,
  checked: 0,
  hang: null as "check" | "repair" | null,
  during: null as ((step: string, db: Db, storyId: string) => Promise<void>) | null,
  found: [] as unknown,
  repair: null as unknown,
  verdict: null as unknown,
}));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async (ctx: { db: Db; unit: string; signal?: AbortSignal }, prompt: { id: string }, input: { paragraphs?: string[] }) => {
    seen.structured++;
    seen.order.push(prompt.id);
    if (prompt.id === "story.output.check") {
      seen.text = input.paragraphs ?? null;
      await atGate(ctx.db, ctx.unit.split("/")[1], "output check");
      return { ok: true, output: seen.verdict, callId: "c", costUsd: 0, attemptIds: ["c"] };
    }
    if (prompt.id === "telling.chapter.editor") {
      return { ok: true, output: { faults: [], mustEvidence: [], edits: [] }, callId: "editor", costUsd: 0, attemptIds: ["editor"] };
    }
    if (prompt.id === "story.output.repair") return { ok: false, error: "stubbed", callId: "c", attemptIds: [] };
    if (prompt.id === "telling.chapter.developmental.notes") return { ok: true, output: { notes: [] }, callId: "developmental", costUsd: 0, attemptIds: ["developmental"] };
    if (prompt.id === "story.gate.consistency") return { ok: true, output: { reasoning: "Clean.", findings: [] }, callId: "gate", costUsd: 0, attemptIds: ["gate"] };
    if (prompt.id === "story.memory.repair") await atGate(ctx.db, ctx.unit.split("/")[1], "repair");
    if (seen.hang === "repair") return cutOff(ctx.signal, { ok: false, error: "aborted", callId: "c", attemptIds: [] });
    return seen.repair;
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}), namedChoice: () => ({}), siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/record", () => ({
  findContradictions: vi.fn(async (db: Db, storyId: string, _state: unknown, _chapter: unknown, _unit: unknown, signal?: AbortSignal) => {
    seen.checked++;
    seen.order.push("check");
    seen.checkSignal = signal;
    await atGate(db, storyId, "check");
    if (seen.hang === "check") return cutOff(signal, null);
    if (seen.found instanceof Error) throw seen.found;
    return seen.found;
  }),
}));

const DRAFT = ["Hester kept the letter in her pocket.", "Mr. Hurd handed her the letter at the door.", "She walked home."];
vi.mock("@/src/story/telling/stream", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/stream")>()),
  streamProse: vi.fn(async (db: Db, _model: unknown, _prompt: unknown, meta: { unit: string }) => {
    // The draft arrives in pieces, as a stream does. What a reader could see after each piece is whatever is stored for the chapter then:
    // nothing, since a chapter is stored only once it is whole and checked (write.ts), whatever the stream has produced.
    const [, storyId, number, branch] = meta.unit.split("/");
    const visible = async () =>
      (await db.selectFrom("story_chapter").select("paragraphs").where("story_id", "=", storyId).where("number", "=", Number(number)).where("branch", "=", branch).executeTakeFirstOrThrow()).paragraphs as string[];
    for (let piece = 0; piece < DRAFT.length; piece++) seen.stored.push(await visible());
    return { text: DRAFT.join("\n\n"), callIds: [], attempts: 1, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0, latencyMs: 0 };
  }),
}));

const finding: Finding = { kind: "contradiction", factId: "f1", quote: "Mr. Hurd handed her the letter", explanation: "Hurd never had it." };
const rewritten = "Hester handed Mr. Hurd the letter at the door.";
const repaired = { ok: true, output: { reasoning: "x", paragraphs: [{ index: 1, text: rewritten }] }, attemptIds: [] };
const none = { found: false, paragraph: 0, quote: "" };
const clean = { reasoning: "Read it.", rating: none, minorRomance: none, secret: none };

/** The real AbortSignal.timeout, kept before a test may replace it. */
const realTimeout = AbortSignal.timeout.bind(AbortSignal);
/** Resolves with `value` once the signal aborts, as a call cut off by its deadline does; at once if it has already aborted. */
const cutOff = (signal: AbortSignal | undefined, value: unknown) =>
  new Promise((resolve) => (signal?.aborted ? resolve(value) : signal?.addEventListener("abort", () => resolve(value), { once: true })));

/** The chapter as the row holds it at a step of the gate, then whatever the test does at that step. */
const atGate = async (db: Db, storyId: string, step: string) => {
  const row = await db.selectFrom("story_chapter").select(["paragraphs", "complete"]).where("story_id", "=", storyId).where("number", "=", 2).where("branch", "=", "search-room").executeTakeFirstOrThrow();
  seen.atGate.push({ step, paragraphs: row.paragraphs as string[], complete: row.complete });
  await seen.during?.(step, db, storyId);
};

describe("writing a chapter ahead under the version 2 director", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());
  beforeEach(() => {
    seen.stored = [];
    seen.order = [];
    seen.atGate = [];
    seen.text = null;
    seen.checkSignal = undefined;
    seen.structured = 0;
    seen.checked = 0;
    seen.hang = null;
    seen.during = null;
    seen.found = [finding];
    seen.repair = repaired;
    seen.verdict = clean;
  });

  /**
   * A story with chapter 1 written and remembered, and chapter 2 planned behind two choices; `chosen` makes the reader take one.
   * `over` changes the settings, or leaves out the one fact the ledger holds.
   */
  async function story(chosen: boolean, over: { settings?: Partial<Settings>; fact?: boolean } = {}) {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Live world" }).execute();
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, director: 2, ...over.settings } }, "test");
    expect((await loadStory(db, storyId)).settings?.director).toBe(over.settings?.director ?? 2);
    const fact = { id: "f1", subject: "letter", text: "Hester kept the letter", kind: "event" as const, holder: null, cites: [], knownToProtagonist: true, importance: 2 as const, quote: "Hester kept the letter in her pocket" };
    await appendStoryOperations(
      db,
      storyId,
      [
        ...(over.fact === false ? [] : [{ kind: "fact.record" as const, chapter: 1, facts: [fact] }]),
        { kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map((action) => ({ action, label: `Do ${action}`, told: "Told.", title: "Next" })) },
        ...(chosen ? [{ kind: "choice.make" as const, after: 1, action: "search-room" }] : []),
      ],
      "test",
    );
    const state = await loadStory(db, storyId);
    const rows = [{ number: 1, branch: "", brief: briefFor({ ...state, chapter: 1, chosen: [] }) }, ...["search-room", "follow-ned"].map((branch) => ({ number: 2, branch, brief: briefFor(takeAction({ ...state, chapter: 1, chosen: [] }, branch)) }))];
    for (const r of rows) await db.insertInto("story_chapter").values({ story_id: storyId, ...r, brief: JSON.stringify(r.brief), title: "T", complete: r.number === 1 }).execute();
    return storyId;
  }
  const stored = async (storyId: string) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "gate", "lease_until"]).where("story_id", "=", storyId).where("number", "=", 2).where("branch", "=", "search-room").executeTakeFirstOrThrow();

  it("replays a stored version 3 story under its original relationship brief", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Legacy director world" }).execute();
    const first = PLAN.actions.find((action) => action.after === 1)!;
    const plan = {
      ...PLAN,
      book: {
        bonds: [{ from: "hurd", toward: "ned", standings: [{ axis: "trust" as const, word: "trusts" }], moment: "They have worked together for years." }],
        notes: [],
      },
      actions: PLAN.actions.map((action) =>
        action.key === first.key
          ? {
              ...action,
              present: ["hurd", "ned"],
              effects: { ...action.effects, standings: [{ from: "hurd", toward: "ned", axis: "trust" as const, word: "distrusts" }] },
            }
          : action,
      ),
    };
    const storyId = await createStory(db, worldId, { kind: "story.start", plan, settings: { ...SETTINGS, director: 3 } }, "test");
    await appendStoryOperations(
      db,
      storyId,
      [{
        kind: "choice.offer",
        after: 1,
        choices: ["search-room", "follow-ned"].map((action) => ({ action, label: `Do ${action}`, told: "Told.", title: "Next" })),
      }],
      "test",
    );
    await appendStoryOperations(db, storyId, [{ kind: "choice.make", after: 1, action: first.key }], "test");

    const replayed = await loadStory(db, storyId);
    expect(replayed.settings?.director).toBe(3);
    expect(replayed.standings).toEqual([{ from: "hurd", toward: "ned", axis: "trust", word: "distrusts" }]);
    expect(briefFor(replayed).should).toContain(
      "In the book, Mr. Josiah Hurd stands toward Ned Kettle: trusts (They have worked together for years.). Let it show in how they speak and act toward each other, never stated as a rating.",
    );
    expect(briefFor(replayed).should.some((line) => line.startsWith("In this story"))).toBe(false);
  });

  it("stores nothing while it checks, repairs the flagged paragraph once, and releases the repaired chapter", async () => {
    const storyId = await story(false);
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.stored).toEqual(DRAFT.map(() => []));
    // One ledger check, and three structured calls: the editor, the consistency check and the repair.
    expect(seen.checked).toBe(1);
    expect(seen.structured).toBe(3);
    expect(seen.atGate.slice(0, 2).map(({ step, paragraphs }) => [step, paragraphs])).toEqual([
      ["check", []],
      ["repair", []],
    ]);
    const row = await stored(storyId);
    expect(row.complete).toBe(true);
    expect(row.paragraphs).toEqual([DRAFT[0], rewritten, DRAFT[2]]);
  });

  it("runs the contradiction check, then its one repair, then the output check, and releases the repaired chapter once", async () => {
    const storyId = await story(false, { settings: { outputCheck: true } });
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.order).toEqual(["telling.chapter.editor", "check", "story.gate.consistency", "story.memory.repair", "story.output.check"]);
    expect(seen.atGate.slice(0, 2).map(({ step, complete, paragraphs }) => [step, complete, paragraphs])).toEqual([
      ["check", false, []],
      ["repair", false, []],
    ]);
    expect(seen.atGate.find(({ step }) => step === "output check")).toEqual({ step: "output check", complete: false, paragraphs: [] });
    // The output check reads the chapter as the repair left it.
    expect(seen.text).toEqual([DRAFT[0], rewritten, DRAFT[2]]);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: [DRAFT[0], rewritten, DRAFT[2]] });
  });

  it("holds the chapter when the output check still finds it beyond the rating after the live repair, and stores none of the repaired text", async () => {
    seen.verdict = { ...clean, rating: { found: true, paragraph: 3, quote: "She walked home" } };
    const storyId = await story(false, { settings: { outputCheck: true } });
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.order).toEqual(["telling.chapter.editor", "check", "story.gate.consistency", "story.memory.repair", "story.output.check", "story.output.repair"]);
    expect(await stored(storyId)).toMatchObject({ complete: false, error: "This chapter was held back because it went beyond this world's rating.", gate: "held", paragraphs: [] });
  });

  it("is not released by a writer whose lease was taken over during the output check: the fenced write is refused and nothing is stored", async () => {
    seen.during = async (step, conn, storyId) => {
      if (step === "output check") await conn.updateTable("story_chapter").set({ lease_until: new Date(0) }).where("story_id", "=", storyId).where("number", "=", 2).execute();
    };
    const storyId = await story(false, { settings: { outputCheck: true } });
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(await stored(storyId)).toMatchObject({ complete: false, error: null, gate: "held", paragraphs: [] });
  });

  it("keeps the original when the repair fails, and does not try again", async () => {
    const storyId = await story(false);
    seen.repair = { ok: false, error: "stubbed", attemptIds: [] };
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.structured).toBe(3);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: DRAFT });
  });

  it("keeps the original when the repair returns the paragraph unchanged, and releases it", async () => {
    const storyId = await story(false);
    seen.repair = { ok: true, output: { reasoning: "x", paragraphs: [{ index: 1, text: DRAFT[1] }] }, attemptIds: [] };
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.order).toEqual(["telling.chapter.editor", "check", "story.gate.consistency", "story.memory.repair"]);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: DRAFT });
  });

  it.each<[string, Finding[] | Error | null]>([
    ["the check cannot be made", null],
    ["the check throws", new Error("stubbed")],
  ])("releases the original when %s, with no repair and nothing held", async (_, found) => {
    seen.found = found;
    const storyId = await story(false);
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.order).toEqual(["telling.chapter.editor", "check", "story.gate.consistency"]);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", lease_until: null, paragraphs: DRAFT });
  });

  it("stores a chapter the reader is already waiting on only once it is whole, at once, and leaves it to the memory step", async () => {
    const storyId = await story(true);
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.stored).toEqual(DRAFT.map(() => []));
    expect(seen.checked).toBe(0);
    expect(seen.order).toEqual([]);
    expect(await stored(storyId)).toMatchObject({ paragraphs: DRAFT, gate: null });
  });

  it.each<[string, Parameters<typeof story>[1]]>([
    ["the story has a whole teller", { settings: { narration: { tense: "past", teller: { kind: "chronicler", name: "Mr. Hurd" }, author: WORLD_VOICE } } }],
    ["the ledger holds no fact yet", { fact: false }],
  ])("checks a chapter, and releases it once it passes, when %s", async (_, over) => {
    seen.found = [];
    const storyId = await story(false, over);
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.order).toEqual(["telling.chapter.editor", "check", "story.gate.consistency"]);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: DRAFT });
  });

  it("streams a chapter live, with no check and no hold, under the version 1 director", async () => {
    const storyId = await story(false, { settings: { director: 1 } });
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.order).toEqual([]);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: null, paragraphs: DRAFT });
  });

  // The live deadline is 90 seconds; a test runs it out in 50 milliseconds and checks that the writer asked for 90 seconds.
  let deadline: { mockRestore: () => void } | undefined;
  afterEach(() => deadline?.mockRestore());
  const cutLiveDeadline = () => (deadline = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => realTimeout(ms === 90_000 ? 50 : ms)));

  it("cuts off a live check that runs past its 90-second deadline, and releases the chapter as written", async () => {
    seen.hang = "check";
    const storyId = await story(false);
    const timeout = cutLiveDeadline();
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(timeout).toHaveBeenCalledWith(90_000);
    expect(seen.checkSignal?.aborted).toBe(true);
    expect(seen.structured).toBe(2);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: DRAFT });
  });

  it("cuts off a live repair that runs past the same deadline, and releases the chapter as written", async () => {
    seen.hang = "repair";
    const storyId = await story(false);
    const timeout = cutLiveDeadline();
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(timeout).toHaveBeenCalledWith(90_000);
    expect(seen.order).toEqual(["telling.chapter.editor", "check", "story.gate.consistency", "story.memory.repair"]);
    expect(await stored(storyId)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: DRAFT });
  });
});
