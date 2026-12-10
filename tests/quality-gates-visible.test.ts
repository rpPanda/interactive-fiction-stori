import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { loadChapterWaits, loadGateRows, measure, type ActTiming, type GateRow } from "@/src/quality/gates";
import { claim, fenced } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

// What a reader waits for (the stamp of the fenced write that stored a chapter's first paragraph, from the reader's choice) and what an act
// break costs (every call under its unit and the chapters that open it). No model: rows are built by hand, and the writes are the real fenced ones.
const NOW = Date.now();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the time to the first visible paragraph", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
  });
  afterAll(async () => drop());

  const story = async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: `Visible ${worldId}` }).execute();
    const storyId = randomUUID();
    await db.insertInto("story").values({ id: storyId, world_id: worldId }).execute();
    return storyId;
  };
  const op = (storyId: string, seq: number, kind: string, payload: object, ageMs: number) =>
    db.insertInto("story_operation").values({ story_id: storyId, seq: String(seq), id: randomUUID(), kind, schema_version: 3, payload: JSON.stringify({ kind, ...payload }), actor: "test", created_at: new Date(NOW - ageMs) }).execute();
  const chapter = (storyId: string, number: number, branch: string) => db.insertInto("story_chapter").values({ story_id: storyId, number, branch, brief: "{}", title: `Chapter ${number}` }).execute();
  const visibleAt = async (storyId: string, number: number, branch: string) => (await db.selectFrom("story_chapter").select("first_visible_at").where("story_id", "=", storyId).where("number", "=", number).where("branch", "=", branch).executeTakeFirstOrThrow()).first_visible_at;
  const call = (storyId: string, unit: string, firstTextMs: number) =>
    db
      .insertInto("model_call")
      .values({ id: randomUUID(), stage: "story-chapter", unit, prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: JSON.stringify({ firstTextMs }), request_sha256: "x", request: "{}", latency_ms: 40_000, attempt: 1, fallback_used: false, cost_usd: "0.050000" })
      .execute();

  it("is stamped by the fenced write that first stores a paragraph, and never moved", async () => {
    const storyId = await story();
    const k = { storyId, number: 2, branch: "go" };
    await chapter(storyId, 2, "go");
    const token = (await claim(db, k))!;
    // Nothing stored, nothing to read: no stamp (a held chapter's reset to no paragraphs, a write that only holds it).
    const held = await fenced(db, k, token, { paragraphs: [], gate: "held" });
    expect(await visibleAt(storyId, 2, "go")).toBeNull();
    const first = await fenced(db, k, held!, { paragraphs: ["The lamps went out."] });
    const stamp = await visibleAt(storyId, 2, "go");
    expect(stamp).toBeInstanceOf(Date);
    await sleep(25);
    await fenced(db, k, first!, { paragraphs: ["The lamps went out.", "Nobody spoke of it."], complete: true });
    expect((await visibleAt(storyId, 2, "go"))?.getTime()).toBe(stamp!.getTime());
  });

  it("measures a held chapter by the fenced write that released it, not by the model's first text", async () => {
    const storyId = await story();
    // The reader chose into chapter 2 ninety seconds ago, and into chapter 3 ten seconds ago.
    await op(storyId, 1, "story.start", { plan: { spine: { acts: [{ from: 1 }, { from: 4 }] } } }, 200_000);
    await op(storyId, 2, "choice.make", { after: 1, action: "go" }, 90_000);
    await op(storyId, 3, "choice.make", { after: 2, action: "on" }, 10_000);
    // Chapter 2 was written ahead and held: the model's first text came at 3 s, but nothing was stored until the gate had passed it, just now.
    await chapter(storyId, 2, "go");
    const held = { storyId, number: 2, branch: "go" };
    const heldToken = (await claim(db, held))!;
    const marked = await fenced(db, held, heldToken, { paragraphs: [], gate: "held" });
    await call(storyId, `story/${storyId}/2/go`, 3_000);
    await fenced(db, held, marked!, { paragraphs: ["The lamps went out."], complete: true, gate: "released" });
    // Chapter 3 streamed live to the reader who was waiting: its first paragraph was stored as it came.
    await chapter(storyId, 3, "on");
    const live = { storyId, number: 3, branch: "on" };
    await fenced(db, live, (await claim(db, live))!, { paragraphs: ["She went on."] });
    // Chapter 1 has no choice into it, and a chapter written ahead on a branch the reader never chose is no one's wait.
    await chapter(storyId, 1, "");
    await chapter(storyId, 3, "other");
    await fenced(db, { storyId, number: 3, branch: "other" }, (await claim(db, { storyId, number: 3, branch: "other" }))!, { paragraphs: ["Elsewhere."] });

    const since = new Date(NOW - 3_600_000);
    const waits = await loadChapterWaits(db, since, storyId);
    expect(waits.map((w) => w.number).sort()).toEqual([2, 3]);
    const m = measure(await loadGateRows(db, since, storyId), [], waits);
    // The held chapter's reader waited for the gate: from the choice, ninety seconds, not the three the model took to begin.
    expect(m.firstTextMs).toMatchObject({ n: 1, max: 3_000 });
    expect(m.firstParagraphMs.n).toBe(2);
    expect(m.firstParagraphMs.max).toBeGreaterThanOrEqual(90_000);
    expect(m.firstParagraphMs.max).toBeLessThan(100_000);
    expect(m.firstParagraphMs.p95).toBe(m.firstParagraphMs.max);
    expect(m.firstParagraphMs.mean).toBeGreaterThan(45_000);
  });

  it("counts a chapter ready before its choice as no wait, and keeps the waits apart", () => {
    const wait = (ms: number) => ({ storyId: "abc", number: 2, chosenAt: new Date(NOW), visibleAt: new Date(NOW + ms) });
    const m = measure([], [], [wait(-5_000), wait(0), wait(7_000), wait(30_000)]);
    expect(m.firstParagraphMs).toMatchObject({ n: 4, max: 30_000 });
    expect(m.firstParagraphWaitedMs).toMatchObject({ n: 2, max: 30_000 });
  });
});

describe("what an act break costs", () => {
  const T = NOW;
  const row = (unit: string, stage: string, costUsd: number, over: Partial<GateRow> = {}): GateRow => ({ stage, unit, attempt: 1, costUsd, latencyMs: 10_000, createdAt: new Date(T), error: null, firstTextMs: null, ...over });
  const act = (storyId: string, n: number, openingChapter: number | null, plannedAfterMs = 100_000): ActTiming => ({ storyId, act: n, openingChapter, queuedAt: new Date(T), plannedAt: new Date(T + plannedAfterMs), chosenAt: null, openedAt: null });

  it("sums the agent and its sub-agents, the part planner's fallback and repair, the spoiler check, every retry, and the opening chapters written ahead behind it", () => {
    const rows = [
      // Act 2 of story abc: the agent failed once and was tried again, its sub-agents, then the part planner stood in and was repaired; the spoiler check ran.
      row("story/abc/act/2/showrunner/2", "agent-showrunner", 0.08, { error: "timed out" }),
      row("story/abc/act/2/showrunner/2", "agent-showrunner", 0.1, { attempt: 2 }),
      row("story/abc/act/2/showrunner/2/research/1", "agent-research", 0.02),
      row("story/abc/act/2/showrunner/2/continuity/1", "agent-continuity", 0.01),
      row("story/abc/act/2", "story-plan", 0.07),
      row("story/abc/act/2", "story-plan", 0.03, { attempt: 2 }),
      row("story/abc/act/2/leaks", "story-plan", 0.01),
      // The openings written ahead behind the break: chapter 4 on each branch, with polish and release checks. Not the memory and choices made when it is read.
      row("story/abc/4/a", "story-chapter", 0.2, { firstTextMs: 4_000 }),
      row("story/abc/4/b", "story-chapter", 0.2, { firstTextMs: 5_000 }),
      row("story/abc/4/a/polish", "story-polish", 0.02),
      row("story/abc/4/a/check", "story-review", 0.01),
      row("story/abc/memory/4", "story-memory", 0.03),
      row("story/abc/choices/4", "story-choices", 0.01),
      // Act 3 of the same story, its own plan and its own opening (chapter 7).
      row("story/abc/act/3", "story-plan", 0.05),
      row("story/abc/7/a", "story-chapter", 0.1),
      // Another story's act 2, with no row: its calls alone.
      row("story/def/act/2", "story-plan", 0.5),
      // A part planned at the ask is a run of the showrunner of its own.
      row("ask/xyz/showrunner/1", "agent-showrunner", 0.3),
    ];
    const m = measure(rows, [act("abc", 2, 4), act("abc", 3, 7, 50_000)]);
    // abc act 2: 0.08 + 0.10 + 0.02 + 0.01 + 0.07 + 0.03 + 0.01 = 0.32 of plan, and 0.2 + 0.2 + 0.02 + 0.01 = 0.43 of openings.
    const costs = [0.75, 0.15, 0.5, 0.3];
    expect(m.actBreakCostUsd.n).toBe(4);
    expect(m.actBreakCostUsd.max).toBeCloseTo(0.75, 6);
    expect(m.actBreakCostUsd.mean).toBeCloseTo(costs.reduce((a, b) => a + b, 0) / costs.length, 6);
    // Without the openings, only the plan's own calls: the act's row does not say which chapter opens it.
    expect(measure(rows, [act("abc", 2, null)]).actBreakCostUsd.max).toBeCloseTo(0.5, 6);
    // A chapter's own cost still holds all it is: the write, polish, checks, memory and choices.
    expect(m.chapterCostUsd.max).toBeCloseTo(0.2 + 0.2 + 0.02 + 0.01 + 0.03 + 0.01, 6);
    // The plan took what the work items recorded (100 s, 50 s); the other story's act, with none, from its call, and the ask's run from its call.
    expect(m.actPlanMs).toMatchObject({ n: 4, max: 100_000 });
    expect(m.retryRate["story-plan"]).toMatchObject({ calls: 5, retries: 1 });
  });
});
