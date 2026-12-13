import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { checkGates, loadChapterWaits, loadGateRows, measure, Thresholds, type ActTiming, type ChapterWait, type GateRow } from "@/src/quality/gates";
import { claim, fenced } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

// What a reader waits for (the stamp of the fenced write that stored a chapter's first paragraph, from the reader's choice) and what an act
// break costs (every call under its unit and the chapters that open it). No model: rows are built by hand, and the writes are the real fenced ones.
const NOW = Date.now();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the time to the first visible paragraph", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let dbNow: number;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
  });
  afterAll(async () => drop());
  beforeEach(async () => {
    dbNow = (await sql<{ now: Date }>`select clock_timestamp() as now`.execute(db)).rows[0].now.getTime();
  });

  const story = async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: `Visible ${worldId}` }).execute();
    const storyId = randomUUID();
    await db.insertInto("story").values({ id: storyId, world_id: worldId }).execute();
    return storyId;
  };
  const op = (storyId: string, seq: number, kind: string, payload: object, ageMs: number) =>
    db.insertInto("story_operation").values({ story_id: storyId, seq: String(seq), id: randomUUID(), kind, schema_version: 3, payload: JSON.stringify({ kind, ...payload }), actor: "test", created_at: new Date(dbNow - ageMs) }).execute();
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

    const since = new Date(dbNow - 3_600_000);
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

  it("loads a chapter the reader chose into that has nothing stored as a wait with no end, and leaves out one written before the stamp existed", async () => {
    const storyId = await story();
    await op(storyId, 1, "story.start", { plan: {} }, 3_600_000);
    await op(storyId, 2, "choice.make", { after: 1, action: "a" }, 1_200_000);
    await op(storyId, 3, "choice.make", { after: 2, action: "b" }, 600_000);
    await op(storyId, 4, "choice.make", { after: 3, action: "c" }, 5_000);
    // Chapter 2 was held and never released: nothing stored. Chapter 3 has paragraphs from before the stamp existed. Chapter 4 streamed and is stamped.
    await chapter(storyId, 2, "a");
    await db.updateTable("story_chapter").set({ error: "This chapter was held back because it went beyond this world's rating.", gate: "held" }).where("story_id", "=", storyId).where("number", "=", 2).execute();
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 3, branch: "b", brief: "{}", title: "Three", paragraphs: JSON.stringify(["Old text."]), complete: true }).execute();
    await chapter(storyId, 4, "c");
    await fenced(db, { storyId, number: 4, branch: "c" }, (await claim(db, { storyId, number: 4, branch: "c" }))!, { paragraphs: ["Quickly."] });

    const waits = await loadChapterWaits(db, new Date(dbNow - 7_200_000), storyId);
    expect(waits.map((w) => [w.number, w.visibleAt === null])).toEqual([[2, true], [4, false]]);
    const m = measure([], [], waits, new Date(dbNow));
    expect(m.unresolved).toMatchObject({ chosen: 2, n: 1 });
    expect(m.unresolved.oldestMs).toBeGreaterThanOrEqual(1_199_000);
    expect(m.firstParagraphMs.max).toBeGreaterThanOrEqual(1_199_000);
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
      // The plan a story starts with, in its ask (the casting agent, the showrunner's part, the part planner), and a title planned for the shelf: not act breaks.
      row("ask/xyz", "story-plan", 0.12),
      row("ask/xyz/casting", "agent-casting", 0.08),
      row("ask/xyz/showrunner/1", "agent-showrunner", 0.3),
      row("pool/w1/1765000000000", "story-plan", 0.25),
    ];
    const m = measure(rows, [act("abc", 2, 4), act("abc", 3, 7, 50_000)]);
    // abc act 2: 0.08 + 0.10 + 0.02 + 0.01 + 0.07 + 0.03 + 0.01 = 0.32 of plan, and 0.2 + 0.2 + 0.02 + 0.01 = 0.43 of openings.
    const costs = [0.75, 0.15, 0.5];
    expect(m.actBreakCostUsd.n).toBe(3);
    expect(m.actBreakCostUsd.max).toBeCloseTo(0.75, 6);
    expect(m.actBreakCostUsd.mean).toBeCloseTo(costs.reduce((a, b) => a + b, 0) / costs.length, 6);
    // Without the openings, only the plan's own calls: the act's row does not say which chapter opens it.
    expect(measure(rows, [act("abc", 2, null)]).actBreakCostUsd.max).toBeCloseTo(0.5, 6);
    // A chapter's own cost still holds all it is: the write, polish, checks, memory and choices.
    expect(m.chapterCostUsd.max).toBeCloseTo(0.2 + 0.2 + 0.02 + 0.01 + 0.03 + 0.01, 6);
    // The plan took what the work items recorded (100 s, 50 s); the other story's act, with none, from its call.
    expect(m.actPlanMs).toMatchObject({ n: 3, max: 100_000 });
    // The initial plans are their own distribution, and none of their cost is an act break's: the ask's (0.12 + 0.08 + 0.3) and the shelf title's.
    expect(m.askCostUsd.n).toBe(2);
    expect(m.askCostUsd.max).toBeCloseTo(0.5, 6);
    expect(m.askCostUsd.mean).toBeCloseTo((0.5 + 0.25) / 2, 6);
    expect(m.askPlanMs.n).toBe(2);
    expect(m.actBreakCostUsd.max).toBeLessThan(0.76);
    expect(m.retryRate["story-plan"]).toMatchObject({ calls: 7, retries: 1 });
  });
});

describe("a chapter that never becomes readable", () => {
  const limits = Thresholds.parse({ windowDays: 7, minSamples: 5, chapterCostUsd: { p95: 1 }, actBreakCostUsd: { p95: 1 }, firstParagraphMs: { p95: 30_000, maxUnresolvedShare: 0.02, maxUnresolvedMs: 900_000 }, actPlanMs: { p95: 300_000 }, retryRate: { default: 0.5 } });
  const gate = (waits: ChapterWait[]) => checkGates(measure([], [], waits, new Date(NOW)), limits).find((r) => r.id === "firstParagraphMs")!;
  const seen = (n: number, ms = 2_000): ChapterWait[] => Array.from({ length: n }, (_, i) => ({ storyId: `s${i}`, number: 2, chosenAt: new Date(NOW - 3_600_000), visibleAt: new Date(NOW - 3_600_000 + ms) }));
  const stalled = (n: number, ageMs: number): ChapterWait[] => Array.from({ length: n }, (_, i) => ({ storyId: `stalled${i}`, number: 2, chosenAt: new Date(NOW - ageMs), visibleAt: null }));

  it("fails the gate while every chapter that did become readable passes it, and pushes the p95 up by its age", () => {
    // Nine chapters were readable two seconds after the choice; the tenth was chosen twenty minutes ago and has nothing stored.
    expect(gate(seen(9)).status).toBe("pass");
    const stall = gate([...seen(9), ...stalled(1, 20 * 60_000)]);
    expect(stall).toMatchObject({ status: "fail", n: 10, value: 20 * 60_000 });
    expect(stall.note).toMatch(/1200 s ago still has no paragraph \(cap 900 s\)/);
    const m = measure([], [], [...seen(9), ...stalled(1, 20 * 60_000)], new Date(NOW));
    expect(m.unresolved).toMatchObject({ chosen: 10, n: 1, oldestMs: 20 * 60_000, agesMs: [20 * 60_000] });
    expect(m.firstParagraphWaitedMs.n).toBe(10);
  });

  it("fails on a stall however few chapters there are, where the same few chapters, all readable, are no data", () => {
    expect(gate(seen(2)).status).toBe("no-data");
    expect(gate([...seen(2), ...stalled(1, 16 * 60_000)])).toMatchObject({ status: "fail", n: 3 });
  });

  it("fails on a stalled share however few chapters there are, before any wait nears the cap", () => {
    // One chapter chosen into a minute ago, still blank: past the 30 s limit, far short of the 15 minute cap, and below minSamples.
    expect(gate(stalled(1, 60_000))).toMatchObject({ status: "fail", n: 1 });
    expect(gate([...seen(2), ...stalled(1, 60_000)])).toMatchObject({ status: "fail", n: 3 });
    // The same chapter chosen into five seconds ago is still being written.
    expect(gate(stalled(1, 5_000)).status).not.toBe("fail");
  });

  it("fails when more than the share allowed of the chapters chosen into are past the limit with nothing stored, and not for a wait still going", () => {
    // Two of a hundred (2%) is at the limit; three (3%) is over it, though none has waited near the cap.
    expect(gate([...seen(98), ...stalled(2, 120_000)]).status).toBe("pass");
    const over = gate([...seen(97), ...stalled(3, 120_000)]);
    expect(over.status).toBe("fail");
    expect(over.note).toMatch(/3 of 100 chapters chosen into \(3\.0%\) are past 30 s with no paragraph \(limit 2\.0%\)/);
    // Five that were chosen into five seconds ago are still being written: reported, not failed.
    const going = gate([...seen(95), ...stalled(5, 5_000)]);
    expect(going.status).toBe("pass");
    expect(going.note).toMatch(/5 of 100 chapters chosen into have no paragraph yet/);
  });

  it("reads the limits a file gives, with a stall refused by default where the file says nothing of it", () => {
    const bare = Thresholds.parse({ windowDays: 7, minSamples: 5, chapterCostUsd: { p95: 1 }, actBreakCostUsd: { p95: 1 }, firstParagraphMs: { p95: 30_000 }, actPlanMs: { p95: 300_000 }, retryRate: { default: 0.5 } });
    expect(bare.firstParagraphMs).toEqual({ p95: 30_000, maxUnresolvedShare: 0.02, maxUnresolvedMs: 900_000 });
  });
});
