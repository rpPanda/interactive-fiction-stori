// Release gates (plan/book-engine J8): what a chapter and an act break cost, how long a reader waits for the first
// paragraph and for an act plan, and how often a segment's calls are retried, measured from model_call, the chapters' own
// rows (when their first paragraph could first be read) and the act plans' work items, and held to the limits in gates.json.
// `npm run gates` prints them and exits non-zero when one is over.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { STORY_AGENT_STAGES, STORY_STAGES } from "@/src/llm/spend";

export interface GateRow {
  stage: string;
  unit: string | null;
  attempt: number;
  costUsd: number | null;
  latencyMs: number;
  createdAt: Date;
  error: string | null;
  /** The streamed prose call's time to its first text, kept in the row's settings (src/story/telling/stream.ts). */
  firstTextMs: number | null;
}

export interface Dist {
  n: number;
  mean: number;
  p95: number;
  max: number;
}

/** One act planned at an act break, as story_act_plan commits it (src/story/showrunner/work.ts): when it was queued, planned, chosen into and opened. */
export interface ActTiming {
  storyId: string;
  act: number;
  /** The first chapter of the act, whose openings are written ahead behind the break (from the plan's spine); null when the plan has none. */
  openingChapter: number | null;
  queuedAt: Date;
  plannedAt: Date | null;
  chosenAt: Date | null;
  openedAt: Date | null;
}

/** A chapter the reader chose their way into: when they chose, and when its first paragraph could first be read (story_chapter.first_visible_at). */
export interface ChapterWait {
  storyId: string;
  number: number;
  chosenAt: Date;
  visibleAt: Date;
}

export interface Measures {
  chapterCostUsd: Dist;
  /** What an act planned at a break cost in all: its agent and sub-agents, the part planner and its repair, the spoiler check, every retry, and the opening chapters written ahead behind it. */
  actBreakCostUsd: Dist;
  /** What a reader waits from their choice to the first paragraph of the chapter it leads to (0 where it was written ahead and ready): the stamp of the fenced write that stored it, not the model's first text. */
  firstParagraphMs: Dist;
  /** The same, over the chapters the reader had to wait for. */
  firstParagraphWaitedMs: Dist;
  /** The model's time to its first text, for the prose calls that told it: what the writer costs in latency, not what a reader waits. */
  firstTextMs: Dist;
  actPlanMs: Dist;
  /** From the reader's choice at an act break to the first paragraph of the act's opening, as the page could show it (story_act_plan). */
  actOpenMs: Dist;
  /** By stage, the share of its calls that were a retry (attempt above one). */
  retryRate: Record<string, { calls: number; retries: number; rate: number }>;
}

const Limit = z.strictObject({ p95: z.number().positive() });
export const Thresholds = z.strictObject({
  note: z.string().optional(),
  /** The window the gates are measured over, in days, unless the command line says otherwise. */
  windowDays: z.number().positive(),
  /** A distribution with fewer samples than this is not judged: too little to say anything of a tail. */
  minSamples: z.number().int().positive(),
  chapterCostUsd: Limit,
  actBreakCostUsd: Limit,
  firstParagraphMs: Limit,
  actPlanMs: Limit,
  /** The wait at an act break, from the choice to the opening's first paragraph; optional, so an older limits file still reads. */
  actOpenMs: Limit.optional(),
  /** The most retries as a share of a stage's calls: one for each stage named, `default` for the others. */
  retryRate: z.strictObject({ default: z.number().min(0).max(1) }).catchall(z.number().min(0).max(1)),
});
export type Thresholds = z.infer<typeof Thresholds>;

/** The 95th percentile by nearest rank. */
export function p95(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)];
}

const dist = (values: number[]): Dist => ({ n: values.length, mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0, p95: p95(values), max: values.length ? Math.max(...values) : 0 });

/** A chapter's own calls, by unit: the write and its polish (story/<id>/<n>/<branch>[/polish]), and what is made around it. */
const CHAPTER_UNIT = /^(story\/[^/]+)\/(?:(\d+)\/|(?:memory|choices|recall|grade)\/(\d+)(?:\/|$))/;
/**
 * What a reader waits on for a chapter's first paragraph: its write, not its polish, recall or anything else; and, for a chapter told in
 * scenes (each scene a call of its own, story/<id>/<n>/<branch>/scene-<k>), its first scene, whose first text is the chapter's.
 */
const WRITE_UNIT = /^story\/[^/]+\/\d+\/[^/]*(?:\/scene-1)?$/;
/** One act's plan: the showrunner's unit and everything under it (its sub-agents). */
const ACT_UNIT = /^(.*\/showrunner\/\d+)(?:\/|$)/;
/** A call made to plan an act at a break (acts.ts): everything under the act's own unit, the showrunner's agent and its sub-agents, the part planner and its repair, the spoiler check. */
const BREAK_UNIT = /^story\/([^/]+)\/act\/(\d+)(?:\/|$)/;

const costOf = (r: GateRow) => r.costUsd ?? 0;
const sum = (rows: GateRow[]) => rows.reduce((n, r) => n + costOf(r), 0);

const between = (from: Date | null, to: Date | null) => (from && to ? to.getTime() - from.getTime() : null);
/** From the first call sent to the last one ended (a row is written when its call ends, so a call's start is its end less its latency). */
const span = (rows: GateRow[]) => Math.max(...rows.map((r) => r.createdAt.getTime())) - Math.min(...rows.map((r) => r.createdAt.getTime() - r.latencyMs));

/**
 * The measures from the rows of a window, the act timings the work items committed and the chapters readers chose into. Pure: the same
 * rows always give the same numbers. An act planned at a break is timed by its work item (trigger to plan; choice to first paragraph),
 * and costs everything recorded under its unit plus the chapters that open it, written ahead behind the break; a reader's wait for a
 * chapter is the time from their choice to the stamp of its first stored paragraph.
 */
export function measure(rows: GateRow[], acts: ActTiming[] = [], waits: ChapterWait[] = []): Measures {
  const opens = new Map<string, string>(acts.flatMap((a): [string, string][] => (a.openingChapter === null ? [] : [[`story/${a.storyId}/${a.openingChapter}`, `${a.storyId}/${a.act}`]])));
  const chapters = new Map<string, number>();
  const breakCalls = new Map<string, GateRow[]>();
  const openingUsd = new Map<string, number>();
  const askedRuns = new Map<string, GateRow[]>();
  const writes = new Map<string, GateRow>();
  const stages = new Map<string, { calls: number; retries: number }>();
  for (const r of rows) {
    const s = stages.get(r.stage) ?? { calls: 0, retries: 0 };
    s.calls += 1;
    if (r.attempt > 1) s.retries += 1;
    stages.set(r.stage, s);
    const unit = r.unit ?? "";
    const chapter = CHAPTER_UNIT.exec(unit);
    if (chapter && r.stage.startsWith("story-")) {
      const key = `${chapter[1]}/${chapter[2] ?? chapter[3]}`;
      chapters.set(key, (chapters.get(key) ?? 0) + costOf(r));
      // The chapters that open an act are written ahead behind its break (the write, its polish and its release checks, not the memory and choices made when it is read).
      const act = chapter[2] === undefined ? undefined : opens.get(key);
      if (act) openingUsd.set(act, (openingUsd.get(act) ?? 0) + costOf(r));
    }
    const brk = BREAK_UNIT.exec(unit);
    if (brk) breakCalls.set(`${brk[1]}/${brk[2]}`, [...(breakCalls.get(`${brk[1]}/${brk[2]}`) ?? []), r]);
    else {
      // A run of the showrunner at the ask (a part of a longer story, planned with the story).
      const run = STORY_AGENT_STAGES.includes(r.stage) ? ACT_UNIT.exec(unit) : null;
      if (run) askedRuns.set(run[1], [...(askedRuns.get(run[1]) ?? []), r]);
    }
    // The model's first text: the write that was kept is the last one that came out whole and told when its text began.
    if (r.stage === "story-chapter" && WRITE_UNIT.test(unit) && !r.error && r.firstTextMs !== null) {
      const kept = writes.get(unit);
      if (!kept || kept.createdAt <= r.createdAt) writes.set(unit, r);
    }
  }
  // An act plan lasts from the trigger to the plan the work item recorded; for an act with no row, from its first call to its last.
  const timed = new Map<string, number | null>(acts.map((a): [string, number | null] => [`${a.storyId}/${a.act}`, between(a.queuedAt, a.plannedAt)]));
  const planMs = [
    ...[...timed.values()].flatMap((ms) => ms ?? []),
    ...[...breakCalls].filter(([key]) => timed.get(key) === undefined).map(([, calls]) => span(calls)),
    ...[...askedRuns.values()].map(span),
  ];
  const actCosts = [...new Set([...breakCalls.keys(), ...openingUsd.keys()])].map((key) => sum(breakCalls.get(key) ?? []) + (openingUsd.get(key) ?? 0));
  const waited = waits.map((w) => Math.max(0, w.visibleAt.getTime() - w.chosenAt.getTime()));
  return {
    chapterCostUsd: dist([...chapters.values()]),
    actBreakCostUsd: dist([...actCosts, ...[...askedRuns.values()].map(sum)]),
    firstParagraphMs: dist(waited),
    firstParagraphWaitedMs: dist(waited.filter((ms) => ms > 0)),
    firstTextMs: dist([...writes.values()].map((r) => r.firstTextMs!)),
    actPlanMs: dist(planMs),
    actOpenMs: dist(acts.flatMap((a) => between(a.chosenAt, a.openedAt) ?? [])),
    retryRate: Object.fromEntries([...stages].map(([stage, s]) => [stage, { ...s, rate: s.retries / s.calls }])),
  };
}

export interface GateResult {
  id: string;
  label: string;
  /** What was measured and the limit, in the unit of the gate. */
  value: number;
  limit: number;
  /** How many samples the value is over. */
  n: number;
  status: "pass" | "fail" | "no-data";
}

/** Each gate against its limit. A distribution with too few samples is no-data, not a pass: nothing was shown. */
export function checkGates(m: Measures, t: Thresholds): GateResult[] {
  const tail = (id: string, label: string, d: Dist, limit: number): GateResult => ({
    id,
    label,
    value: d.p95,
    limit,
    n: d.n,
    status: d.n < t.minSamples ? "no-data" : d.p95 > limit ? "fail" : "pass",
  });
  const results = [
    tail("chapterCostUsd", "cost per chapter, p95 (USD)", m.chapterCostUsd, t.chapterCostUsd.p95),
    tail("actBreakCostUsd", "cost per act break, p95 (USD)", m.actBreakCostUsd, t.actBreakCostUsd.p95),
    tail("firstParagraphMs", "time to first visible paragraph, p95 (ms)", m.firstParagraphMs, t.firstParagraphMs.p95),
    tail("actPlanMs", "time to act plan, p95 (ms)", m.actPlanMs, t.actPlanMs.p95),
    ...(t.actOpenMs ? [tail("actOpenMs", "act break, choice to first paragraph, p95 (ms)", m.actOpenMs, t.actOpenMs.p95)] : []),
  ];
  for (const [stage, r] of Object.entries(m.retryRate)) {
    const limit = t.retryRate[stage] ?? t.retryRate.default;
    results.push({ id: `retryRate.${stage}`, label: `retry rate, ${stage}`, value: r.rate, limit, n: r.calls, status: r.calls < t.minSamples ? "no-data" : r.rate > limit ? "fail" : "pass" });
  }
  return results;
}

/** The story and agent calls of a window, from model_call; one story's when `storyId` is given. */
export async function loadGateRows(db: Db, since: Date, storyId?: string): Promise<GateRow[]> {
  let query = db
    .selectFrom("model_call")
    .select(["stage", "unit", "attempt", "cost_usd", "latency_ms", "created_at", "error", sql<string | null>`settings->>'firstTextMs'`.as("first_text_ms")])
    .where("stage", "in", STORY_STAGES)
    .where("created_at", ">=", since);
  if (storyId) query = query.where("unit", "like", `story/${storyId}/%`);
  const rows = await query.execute();
  return rows.map((r) => ({
    stage: r.stage,
    unit: r.unit,
    attempt: r.attempt,
    costUsd: r.cost_usd === null ? null : Number(r.cost_usd),
    latencyMs: r.latency_ms,
    createdAt: r.created_at,
    error: r.error,
    firstTextMs: r.first_text_ms === null ? null : Number(r.first_text_ms),
  }));
}

/** The acts planned at a break in a window, as the work items committed their times; one story's when `storyId` is given. */
export async function loadActTimings(db: Db, since: Date, storyId?: string): Promise<ActTiming[]> {
  const rows = await sql<{ story_id: string; act: number; opening: number | null; queued_at: Date; planned_at: Date | null; chosen_at: Date | null; opened_at: Date | null }>`
    select a.story_id, a.act, a.queued_at, a.planned_at, a.chosen_at, a.opened_at,
      (select (op.payload->'plan'->'spine'->'acts'->(a.act - 1)->>'from')::int from story_operation op where op.story_id = a.story_id and op.kind = 'story.start' order by op.seq limit 1) as opening
    from story_act_plan a
    where a.queued_at >= ${since} ${storyId ? sql`and a.story_id = ${storyId}` : sql``}
    order by a.queued_at`.execute(db);
  return rows.rows.map((r) => ({ storyId: r.story_id, act: r.act, openingChapter: r.opening, queuedAt: r.queued_at, plannedAt: r.planned_at, chosenAt: r.chosen_at, openedAt: r.opened_at }));
}

/**
 * The chapters readers chose into in a window, each with the time of the choice and the stamp of the chapter's first stored paragraph
 * (first_visible_at): what the reader waited, or not, for the next chapter. A chapter nothing was stored for, or no reader chose, has none.
 */
export async function loadChapterWaits(db: Db, since: Date, storyId?: string): Promise<ChapterWait[]> {
  const rows = await sql<{ story_id: string; number: number; chosen_at: Date; visible_at: Date }>`
    select c.story_id, c.number, o.created_at as chosen_at, c.first_visible_at as visible_at
    from story_chapter c
    join story_operation o on o.story_id = c.story_id and o.kind = 'choice.make' and (o.payload->>'after')::int = c.number - 1 and o.payload->>'action' = c.branch
    where c.first_visible_at is not null and o.created_at >= ${since} ${storyId ? sql`and c.story_id = ${storyId}` : sql``}
    order by o.created_at`.execute(db);
  return rows.rows.map((r) => ({ storyId: r.story_id, number: r.number, chosenAt: r.chosen_at, visibleAt: r.visible_at }));
}
