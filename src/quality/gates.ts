// Release gates (plan/book-engine J8): what a chapter and an act break cost, how long a reader waits for the first
// paragraph and for an act plan, and how often a segment's calls are retried, all measured from model_call and held to the
// limits in gates.json. `npm run gates` prints them and exits non-zero when one is over.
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
  queuedAt: Date;
  plannedAt: Date | null;
  chosenAt: Date | null;
  openedAt: Date | null;
}

export interface Measures {
  chapterCostUsd: Dist;
  actBreakCostUsd: Dist;
  firstParagraphMs: Dist;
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
/** A run of the showrunner at an act break (acts.ts): the story's own, planned while it is read, and timed by its work item. */
const BREAK_UNIT = /^story\/([^/]+)\/act\//;

const costOf = (r: GateRow) => r.costUsd ?? 0;

const between = (from: Date | null, to: Date | null) => (from && to ? to.getTime() - from.getTime() : null);

/**
 * The measures from the rows of a window, and the act timings the work items committed. Pure: the same rows always give the same numbers.
 * A story's acts planned at its breaks are timed by their work items (trigger to plan; choice to first paragraph), not from their calls.
 */
export function measure(rows: GateRow[], acts: ActTiming[] = []): Measures {
  const committed = new Set(acts.map((a) => a.storyId));
  const chapters = new Map<string, number>();
  const actRuns = new Map<string, GateRow[]>();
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
    }
    const act = STORY_AGENT_STAGES.includes(r.stage) ? ACT_UNIT.exec(unit) : null;
    if (act) actRuns.set(act[1], [...(actRuns.get(act[1]) ?? []), r]);
    // The write that was kept is the last one that came out whole and told when its text began.
    if (r.stage === "story-chapter" && WRITE_UNIT.test(unit) && !r.error && r.firstTextMs !== null) {
      const kept = writes.get(unit);
      if (!kept || kept.createdAt <= r.createdAt) writes.set(unit, r);
    }
  }
  // An act plan starts when its first call was sent (a row is written when its call ends, so its start is its end less its latency) and ends with its last.
  const planMs = [...actRuns]
    .filter(([unit]) => !committed.has(BREAK_UNIT.exec(unit)?.[1] ?? ""))
    .map(([, a]) => Math.max(...a.map((r) => r.createdAt.getTime())) - Math.min(...a.map((r) => r.createdAt.getTime() - r.latencyMs)));
  planMs.push(...acts.flatMap((a) => between(a.queuedAt, a.plannedAt) ?? []));
  return {
    chapterCostUsd: dist([...chapters.values()]),
    actBreakCostUsd: dist([...actRuns.values()].map((a) => a.reduce((n, r) => n + costOf(r), 0))),
    firstParagraphMs: dist([...writes.values()].map((r) => r.firstTextMs!)),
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
    tail("firstParagraphMs", "time to first paragraph, p95 (ms)", m.firstParagraphMs, t.firstParagraphMs.p95),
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
  let query = db.selectFrom("story_act_plan").select(["story_id", "act", "queued_at", "planned_at", "chosen_at", "opened_at"]).where("queued_at", ">=", since);
  if (storyId) query = query.where("story_id", "=", storyId);
  return (await query.execute()).map((r) => ({ storyId: r.story_id, act: r.act, queuedAt: r.queued_at, plannedAt: r.planned_at, chosenAt: r.chosen_at, openedAt: r.opened_at }));
}
