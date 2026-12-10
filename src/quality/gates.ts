// Release gates (plan/book-engine J8): what a chapter and an act break cost, how long a reader waits for the first
// paragraph and for an act plan, and how often a segment's calls are retried, measured from model_call, the chapters' own
// rows (when their first paragraph could first be read) and the act plans' work items, and held to the limits in gates.json.
// `npm run gates` prints them and exits non-zero when one is over.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { STORY_STAGES } from "@/src/llm/spend";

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

/**
 * A chapter the reader chose their way into: when they chose, and when its first paragraph could first be read (story_chapter.first_visible_at).
 * `visibleAt` is null for a chapter nothing has been stored for yet (still being written, held, failed): its wait is not over, and counts as long as it has lasted.
 */
export interface ChapterWait {
  storyId: string;
  number: number;
  chosenAt: Date;
  visibleAt: Date | null;
}

/** The chapters readers chose into, and how many of them have no paragraph yet: a stall is a wait that has not ended, not a missing sample. */
export interface Unresolved {
  chosen: number;
  /** Chapters chosen into with nothing stored for them yet. */
  n: number;
  /** How long each has waited so far, in ms, longest first. */
  agesMs: number[];
  /** The longest an unresolved wait has lasted so far, in ms (0 when none). */
  oldestMs: number;
}

export interface Measures {
  chapterCostUsd: Dist;
  /** What an act planned at a break cost in all: its agent and sub-agents, the part planner and its repair, the spoiler check, every retry, and the opening chapters written ahead behind it. */
  actBreakCostUsd: Dist;
  /**
   * What a reader waits from their choice to the first paragraph of the chapter it leads to (0 where it was written ahead and ready): the stamp of the
   * fenced write that stored it, not the model's first text. A chapter chosen into that has no paragraph yet is a sample at the age of its wait so far.
   */
  firstParagraphMs: Dist;
  /** The same, over the chapters the reader had to wait for (those not yet resolved included). */
  firstParagraphWaitedMs: Dist;
  /** The waits that have not ended. */
  unresolved: Unresolved;
  /** What it cost to plan a story at the start (an ask a reader made, or a title planned for the shelf): the plan's calls under ask/<id> or pool/<world>/<time>, apart from every act break. */
  askCostUsd: Dist;
  /** How long a plan at the start took, from its first call to its last. */
  askPlanMs: Dist;
  /** The model's time to its first text, for the prose calls that told it: what the writer costs in latency, not what a reader waits. */
  firstTextMs: Dist;
  actPlanMs: Dist;
  /** From the reader's choice at an act break to the first paragraph of the act's opening, as the page could show it (story_act_plan). */
  actOpenMs: Dist;
  /** By stage, the share of its calls that were a retry (attempt above one). */
  retryRate: Record<string, { calls: number; retries: number; rate: number }>;
}

const Limit = z.strictObject({ p95: z.number().positive() });
/** The first-paragraph limit, with what a chapter that never becomes readable may do to it. */
const FirstParagraphLimit = z.strictObject({
  p95: z.number().positive(),
  /** The most chapters chosen into, as a share of all of them, that may be past the p95 limit with nothing stored for them. */
  maxUnresolvedShare: z.number().min(0).max(1).default(0.02),
  /** The longest any chapter a reader chose into may go with nothing stored for it, in ms: one older than this fails the gate whatever the rest show. */
  maxUnresolvedMs: z.number().positive().default(900_000),
});
export const Thresholds = z.strictObject({
  note: z.string().optional(),
  /** The window the gates are measured over, in days, unless the command line says otherwise. */
  windowDays: z.number().positive(),
  /** A distribution with fewer samples than this is not judged: too little to say anything of a tail. */
  minSamples: z.number().int().positive(),
  chapterCostUsd: Limit,
  actBreakCostUsd: Limit,
  firstParagraphMs: FirstParagraphLimit,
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
/** A call made to plan an act at a break (acts.ts): everything under the act's own unit, the showrunner's agent and its sub-agents, the part planner and its repair, the spoiler check. */
const BREAK_UNIT = /^story\/([^/]+)\/act\/(\d+)(?:\/|$)/;
/** A plan made at the start of a story, with all it is made of (casting, the showrunner's parts, the fixed-facts check): an ask a reader made (pool.ts planUnit ask/<id>) or a title planned for the shelf (pool/<world>/<time>). Not an act break. */
const ASK_UNIT = /^(ask\/[^/]+|pool\/[^/]+\/[^/]+)(?:\/|$)/;

const costOf = (r: GateRow) => r.costUsd ?? 0;
const sum = (rows: GateRow[]) => rows.reduce((n, r) => n + costOf(r), 0);

const between = (from: Date | null, to: Date | null) => (from && to ? to.getTime() - from.getTime() : null);
/** From the first call sent to the last one ended (a row is written when its call ends, so a call's start is its end less its latency). */
const span = (rows: GateRow[]) => Math.max(...rows.map((r) => r.createdAt.getTime())) - Math.min(...rows.map((r) => r.createdAt.getTime() - r.latencyMs));

/**
 * The measures from the rows of a window, the act timings the work items committed and the chapters readers chose into. Pure: the same
 * rows always give the same numbers. An act planned at a break is timed by its work item (trigger to plan; choice to first paragraph),
 * and costs everything recorded under its unit plus the chapters that open it, written ahead behind the break; a reader's wait for a
 * chapter is the time from their choice to the stamp of its first stored paragraph, or, while it has none, to `now`. The plan a story starts with is
 * its own distribution: it is not an act break's cost or time.
 */
export function measure(rows: GateRow[], acts: ActTiming[] = [], waits: ChapterWait[] = [], now: Date = new Date()): Measures {
  const opens = new Map<string, string>(acts.flatMap((a): [string, string][] => (a.openingChapter === null ? [] : [[`story/${a.storyId}/${a.openingChapter}`, `${a.storyId}/${a.act}`]])));
  const chapters = new Map<string, number>();
  const breakCalls = new Map<string, GateRow[]>();
  const openingUsd = new Map<string, number>();
  const asked = new Map<string, GateRow[]>();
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
      const ask = ASK_UNIT.exec(unit);
      if (ask) asked.set(ask[1], [...(asked.get(ask[1]) ?? []), r]);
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
  ];
  const actCosts = [...new Set([...breakCalls.keys(), ...openingUsd.keys()])].map((key) => sum(breakCalls.get(key) ?? []) + (openingUsd.get(key) ?? 0));
  // A wait with no end yet is as long as it has lasted: a stalled chapter pushes the tail up instead of dropping out of it.
  const waited = waits.map((w) => Math.max(0, (w.visibleAt ?? now).getTime() - w.chosenAt.getTime()));
  const open = waits.flatMap((w, i) => (w.visibleAt === null ? [waited[i]] : []));
  return {
    chapterCostUsd: dist([...chapters.values()]),
    actBreakCostUsd: dist(actCosts),
    firstParagraphMs: dist(waited),
    firstParagraphWaitedMs: dist(waited.filter((ms) => ms > 0)),
    unresolved: { chosen: waits.length, n: open.length, agesMs: [...open].sort((a, b) => b - a), oldestMs: open.length ? Math.max(...open) : 0 },
    askCostUsd: dist([...asked.values()].map(sum)),
    askPlanMs: dist([...asked.values()].map(span)),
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
  /** What else was found that the value does not say (chapters with no paragraph yet). */
  note?: string;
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
  /**
   * The first-paragraph gate: the p95 of what readers waited (a wait not yet over counted at its age so far), and no chapter a reader chose into may be
   * stalled: any with nothing stored for it past maxUnresolvedMs fails the gate, and so does a share of them past the p95 limit above maxUnresolvedShare.
   */
  const firstParagraph = (): GateResult => {
    const limit = t.firstParagraphMs;
    const u = m.unresolved;
    // A wait still going is not yet a failure of the chapter; one past the limit already is.
    const stalled = u.agesMs.filter((ms) => ms > limit.p95).length;
    const base = tail("firstParagraphMs", "time to first visible paragraph, p95 (ms)", m.firstParagraphMs, limit.p95);
    const reasons = [
      ...(u.oldestMs > limit.maxUnresolvedMs ? [`a chapter a reader chose into ${Math.round(u.oldestMs / 1000)} s ago still has no paragraph (cap ${Math.round(limit.maxUnresolvedMs / 1000)} s)`] : []),
      ...(u.chosen >= t.minSamples && stalled / u.chosen > limit.maxUnresolvedShare ? [`${stalled} of ${u.chosen} chapters chosen into (${((100 * stalled) / u.chosen).toFixed(1)}%) are past ${limit.p95 / 1000} s with no paragraph (limit ${(100 * limit.maxUnresolvedShare).toFixed(1)}%)`] : []),
    ];
    const open = u.n ? `${u.n} of ${u.chosen} chapters chosen into have no paragraph yet, the oldest for ${Math.round(u.oldestMs / 1000)} s` : "";
    // A stalled chapter is a fact, not a statistic: it fails the gate however few samples there are.
    return { ...base, status: reasons.length ? "fail" : base.status, ...(reasons.length || open ? { note: reasons.length ? reasons.join("; ") : open } : {}) };
  };
  const results = [
    tail("chapterCostUsd", "cost per chapter, p95 (USD)", m.chapterCostUsd, t.chapterCostUsd.p95),
    tail("actBreakCostUsd", "cost per act break, p95 (USD)", m.actBreakCostUsd, t.actBreakCostUsd.p95),
    firstParagraph(),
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
 * (first_visible_at): what the reader waited, or not, for the next chapter. A chapter with nothing stored for it yet (still being written,
 * held, failed) is there too, with no stamp: its wait is not over. One written before the stamp existed (paragraphs, no stamp) is left out,
 * since how long its reader waited was not recorded. A chapter no reader chose into has no wait.
 */
export async function loadChapterWaits(db: Db, since: Date, storyId?: string): Promise<ChapterWait[]> {
  const rows = await sql<{ story_id: string; number: number; chosen_at: Date; visible_at: Date | null }>`
    select c.story_id, c.number, o.created_at as chosen_at, c.first_visible_at as visible_at
    from story_chapter c
    join story_operation o on o.story_id = c.story_id and o.kind = 'choice.make' and (o.payload->>'after')::int = c.number - 1 and o.payload->>'action' = c.branch
    where (c.first_visible_at is not null or jsonb_array_length(c.paragraphs) = 0) and o.created_at >= ${since} ${storyId ? sql`and c.story_id = ${storyId}` : sql``}
    order by o.created_at`.execute(db);
  return rows.rows.map((r) => ({ storyId: r.story_id, number: r.number, chosenAt: r.chosen_at, visibleAt: r.visible_at }));
}

/** The distributions a person reads beside the gates, which have no limit of their own: the plan a story starts with apart from the act breaks, and the waits that have not ended. */
export function describeMeasures(m: Measures): string[] {
  const usd = (d: Dist) => `${d.n} plans, mean $${d.mean.toFixed(3)}, p95 $${d.p95.toFixed(3)}, max $${d.max.toFixed(3)}`;
  const secs = (d: Dist) => `${d.n} plans, mean ${(d.mean / 1000).toFixed(1)} s, p95 ${(d.p95 / 1000).toFixed(1)} s, max ${(d.max / 1000).toFixed(1)} s`;
  const u = m.unresolved;
  return [
    `initial plan, cost (an ask or a shelf title; not an act break)   ${usd(m.askCostUsd)}`,
    `initial plan, time                                              ${secs(m.askPlanMs)}`,
    `act breaks, cost                                                ${usd(m.actBreakCostUsd)}`,
    `act breaks, time to plan                                        ${secs(m.actPlanMs)}`,
    `chapters chosen into with no paragraph yet                      ${u.n} of ${u.chosen}${u.n ? `, the oldest ${Math.round(u.oldestMs / 1000)} s` : ""}`,
  ];
}
