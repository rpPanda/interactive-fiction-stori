export type CostLength = "short" | "medium" | "novel";

export interface CostCall {
  id: string;
  createdAt: Date | string;
  costUsd: number | string | null;
  keyOwner: string | null;
  stage: string;
  unit: string | null;
  attempt: number;
  fallbackUsed: boolean;
  cachedInputTokens: number | null;
}

export interface CostStory {
  storyId: string;
  createdAt: Date | string;
  actor: string;
  length: string | null;
  targetChapters: number | null;
}

export interface CostChapter {
  storyId: string;
  number: number;
  branch: string;
  complete: boolean;
  createdAt: Date | string;
}

export interface CostChoice {
  storyId: string;
  after: number;
  action: string;
  createdAt: Date | string;
}

export interface CostPoolLink {
  storyId: string;
  sharedShelf: boolean;
  ask: boolean;
}

export interface CostReportInput {
  from: Date;
  to: Date;
  /** Model-call rows created in the calendar window. */
  calls: CostCall[];
  /** Story-unit calls made before `to`, for starts in the window. */
  cohortCalls: CostCall[];
  stories: CostStory[];
  chapters: CostChapter[];
  choices: CostChoice[];
  poolLinks: CostPoolLink[];
}

export const COST_BUCKETS = ["chosen", "unused", "pending", "shelf", "planning", "other", "unknown"] as const;
export type CostBucket = (typeof COST_BUCKETS)[number];

interface Totals {
  calls: number;
  pricedCalls: number;
  unpricedCalls: number;
  knownUsdMicros: number;
}

type PayerTotals = Totals;

export interface CostLengthTotals {
  starts: number;
  engineOnlyCompletions: number;
  incompleteAtTo: number;
  knownUsdMicros: number;
  unpricedCalls: number;
  usdPerStartMicros: number | null;
  usdPerCompletionMicros: number | null;
}

export interface CostReport {
  from: Date;
  to: Date;
  calls: number;
  pricedCalls: number;
  unpricedCalls: number;
  knownUsdMicros: number;
  buckets: Record<CostBucket, Totals>;
  site: PayerTotals;
  readerKey: PayerTotals;
  retries: Totals;
  cacheReadCalls: number;
  cachedInputTokens: number;
  unknownAttribution: Totals;
  lengths: Record<CostLength, CostLengthTotals>;
  unclassifiedStarts: number;
  unclassifiedCohortUsdMicros: number;
  unallocatedOverhead: Totals;
  reconciliationDifferenceMicros: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LENGTHS = new Set<CostLength>(["short", "medium", "novel"]);

export function parseUtcDay(value: string, flag: "--from" | "--to"): Date {
  if (!DAY.test(value)) throw new Error(`${flag} must be a real YYYY-MM-DD date`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`${flag} must be a real YYYY-MM-DD date`);
  }
  return date;
}

export function parseCostWindow(from: string, to: string): { from: Date; to: Date } {
  const start = parseUtcDay(from, "--from");
  const end = parseUtcDay(to, "--to");
  if (end.getTime() <= start.getTime()) throw new Error("--to must be later than --from");
  return { from: start, to: end };
}

const timeOf = (value: Date | string) => (value instanceof Date ? value.getTime() : Date.parse(value));
const inWindow = (value: Date | string, from: Date, to: Date) => timeOf(value) >= from.getTime() && timeOf(value) < to.getTime();

function microsOf(value: number | string | null): number | null {
  if (value === null) return null;
  const usd = Number(value);
  if (!Number.isFinite(usd) || usd < 0) throw new Error("model_call.cost_usd must be a non-negative number or null");
  return Math.round(usd * 1_000_000);
}

const blank = (): Totals => ({ calls: 0, pricedCalls: 0, unpricedCalls: 0, knownUsdMicros: 0 });

function addCall(totals: Totals, cost: number | null): void {
  totals.calls += 1;
  if (cost === null) totals.unpricedCalls += 1;
  else {
    totals.pricedCalls += 1;
    totals.knownUsdMicros += cost;
  }
}

function distinctCalls(calls: CostCall[]): CostCall[] {
  const unique = new Map<string, CostCall>();
  for (const call of calls) if (!unique.has(call.id)) unique.set(call.id, call);
  return [...unique.values()];
}

/** The unit names passed at call sites; run_id is a work/agent run, not a story foreign key. */
export function storyIdFromUnit(unit: string | null): string | null {
  if (!unit) return null;
  return /^(?:story|chronicle|next-read|reflect)\/([^/]+)(?:\/|$)/.exec(unit)?.[1] ?? null;
}

interface ChapterUnit {
  storyId: string;
  number: number;
  branch: string;
}

function chapterUnit(unit: string | null): ChapterUnit | null {
  if (!unit) return null;
  const match = /^story\/([^/]+)\/(\d+)\/([^/]+)(?:\/.*)?$/.exec(unit);
  if (!match) return null;
  const number = Number(match[2]);
  return { storyId: match[1], number, branch: number === 1 && match[3] === "start" ? "" : match[3] };
}

interface Classification {
  bucket: CostBucket;
  storyId: string | null;
  unknownAttribution: boolean;
}

function classify(
  call: CostCall,
  stories: Map<string, CostStory>,
  chapters: Map<string, CostChapter>,
  choices: Map<string, Map<number, string>>,
  poolLinks: Map<string, CostPoolLink>,
): Classification {
  const unit = call.unit;
  if (!unit) {
    return call.stage === "story-plan"
      ? { bucket: "planning", storyId: null, unknownAttribution: true }
      : { bucket: "unknown", storyId: null, unknownAttribution: true };
  }

  if (/^(?:pool|ask)\//.test(unit) || call.stage === "story-plan" && !storyIdFromUnit(unit)) {
    return { bucket: "planning", storyId: null, unknownAttribution: true };
  }

  const storyId = storyIdFromUnit(unit);
  if (!storyId) {
    return call.stage === "story-chapter"
      ? { bucket: "unknown", storyId: null, unknownAttribution: true }
      : { bucket: "other", storyId: null, unknownAttribution: false };
  }

  const story = stories.get(storyId);
  if (!story) {
    return call.stage === "story-plan"
      ? { bucket: "planning", storyId: null, unknownAttribution: true }
      : { bucket: "unknown", storyId: null, unknownAttribution: true };
  }

  const poolLink = poolLinks.get(storyId);
  if (story.actor === "shelf" && poolLink?.sharedShelf) return { bucket: "shelf", storyId: null, unknownAttribution: false };
  if (story.actor === "shelf" && poolLink?.ask) return { bucket: "planning", storyId: null, unknownAttribution: true };

  // showrunner/acts.ts puts all act-planning attempts under story/<id>/act/<n>; story_act_plan is lifecycle state, not an extra bill.
  if (call.stage === "story-plan" || /^story\/[^/]+\/act\/\d+(?:\/|$)/.test(unit)) {
    const readerStory = story.actor === "reader" ? storyId : null;
    return { bucket: "planning", storyId: readerStory, unknownAttribution: false };
  }

  const chapter = chapterUnit(unit);
  if (chapter) {
    if (story.actor !== "reader") return { bucket: "other", storyId: null, unknownAttribution: false };
    const row = chapters.get(`${chapter.storyId}\0${chapter.number}\0${chapter.branch}`);
    if (!row) return { bucket: "unknown", storyId: null, unknownAttribution: true };
    if (chapter.number === 1 && chapter.branch === "") return { bucket: "chosen", storyId, unknownAttribution: false };
    const selected = choices.get(storyId)?.get(chapter.number - 1);
    if (selected === undefined) return { bucket: "pending", storyId, unknownAttribution: false };
    return { bucket: selected === chapter.branch ? "chosen" : "unused", storyId, unknownAttribution: false };
  }

  return { bucket: "other", storyId: story.actor === "reader" ? storyId : null, unknownAttribution: false };
}

function engineCompleted(story: CostStory, chapters: Map<string, CostChapter>, choices: Map<string, Map<number, string>>): boolean {
  const target = story.targetChapters;
  if (!target || target < 2) return false;
  const endingAction = choices.get(story.storyId)?.get(target - 1);
  if (!endingAction) return false;
  return Boolean(chapters.get(`${story.storyId}\0${target}\0${endingAction}`)?.complete);
}

function validLength(value: string | null): value is CostLength {
  return value !== null && LENGTHS.has(value as CostLength);
}

function percentMicros(total: number, count: number): number | null {
  return count ? Math.round(total / count) : null;
}

export function aggregateCostReport(input: CostReportInput): CostReport {
  if (input.to.getTime() <= input.from.getTime()) throw new Error("--to must be later than --from");
  const calls = distinctCalls(input.calls.filter((call) => inWindow(call.createdAt, input.from, input.to)));
  const cohortCalls = distinctCalls(input.cohortCalls.filter((call) => timeOf(call.createdAt) < input.to.getTime()));

  const stories = new Map(input.stories.map((story) => [story.storyId, story]));
  const chapters = new Map(
    input.chapters
      .filter((chapter) => timeOf(chapter.createdAt) < input.to.getTime())
      .map((chapter) => [`${chapter.storyId}\0${chapter.number}\0${chapter.branch}`, chapter]),
  );
  const choices = new Map<string, Map<number, string>>();
  for (const choice of input.choices.filter((row) => timeOf(row.createdAt) < input.to.getTime())) {
    const byChapter = choices.get(choice.storyId) ?? new Map<number, string>();
    byChapter.set(choice.after, choice.action);
    choices.set(choice.storyId, byChapter);
  }
  const poolLinks = new Map(input.poolLinks.map((link) => [link.storyId, link]));

  const startRows = [...new Map(input.stories.filter((story) => story.actor === "reader" && inWindow(story.createdAt, input.from, input.to)).map((story) => [story.storyId, story])).values()];
  const cohortStoryIds = new Set(startRows.map((story) => story.storyId));
  const buckets = Object.fromEntries(COST_BUCKETS.map((bucket) => [bucket, blank()])) as Record<CostBucket, Totals>;
  const site = blank();
  const readerKey = blank();
  const retries = blank();
  const unknownAttribution = blank();
  const unallocatedOverhead = blank();
  let knownUsdMicros = 0;
  let pricedCalls = 0;
  let unpricedCalls = 0;
  let cacheReadCalls = 0;
  let cachedInputTokens = 0;

  for (const call of calls) {
    const cost = microsOf(call.costUsd);
    const result = classify(call, stories, chapters, choices, poolLinks);
    addCall(buckets[result.bucket], cost);
    addCall(call.keyOwner === null ? site : readerKey, cost);
    if (!result.storyId || !cohortStoryIds.has(result.storyId)) addCall(unallocatedOverhead, cost);
    if (cost === null) unpricedCalls += 1;
    else {
      knownUsdMicros += cost;
      pricedCalls += 1;
    }
    if (call.attempt > 1 || call.fallbackUsed) addCall(retries, cost);
    if ((call.cachedInputTokens ?? 0) > 0) {
      cacheReadCalls += 1;
      cachedInputTokens += call.cachedInputTokens!;
    }
    if (result.unknownAttribution) addCall(unknownAttribution, cost);
  }

  const lengths = Object.fromEntries(
    (["short", "medium", "novel"] as const).map((length) => [
      length,
      {
        starts: 0,
        engineOnlyCompletions: 0,
        incompleteAtTo: 0,
        knownUsdMicros: 0,
        unpricedCalls: 0,
        usdPerStartMicros: null,
        usdPerCompletionMicros: null,
      },
    ]),
  ) as Record<CostLength, CostLengthTotals>;
  let unclassifiedStarts = 0;
  let unclassifiedCohortUsdMicros = 0;
  const cohortCosts = new Map<string, { knownUsdMicros: number; unpricedCalls: number }>();

  for (const call of cohortCalls) {
    const storyId = storyIdFromUnit(call.unit);
    if (!storyId || !cohortStoryIds.has(storyId)) continue;
    const spend = cohortCosts.get(storyId) ?? { knownUsdMicros: 0, unpricedCalls: 0 };
    const cost = microsOf(call.costUsd);
    if (cost === null) spend.unpricedCalls += 1;
    else spend.knownUsdMicros += cost;
    cohortCosts.set(storyId, spend);
  }

  for (const story of startRows) {
    const length = validLength(story.length) ? story.length : null;
    const spend = cohortCosts.get(story.storyId) ?? { knownUsdMicros: 0, unpricedCalls: 0 };
    const complete = engineCompleted(story, chapters, choices);
    if (!length) {
      unclassifiedStarts += 1;
      unclassifiedCohortUsdMicros += spend.knownUsdMicros;
      continue;
    }
    const total = lengths[length];
    total.starts += 1;
    if (complete) total.engineOnlyCompletions += 1;
    total.knownUsdMicros += spend.knownUsdMicros;
    total.unpricedCalls += spend.unpricedCalls;
  }

  for (const totals of Object.values(lengths)) {
    totals.incompleteAtTo = totals.starts - totals.engineOnlyCompletions;
    totals.usdPerStartMicros = percentMicros(totals.knownUsdMicros, totals.starts);
    totals.usdPerCompletionMicros = percentMicros(totals.knownUsdMicros, totals.engineOnlyCompletions);
  }

  const categoryTotal = COST_BUCKETS.reduce((sum, bucket) => sum + buckets[bucket].knownUsdMicros, 0);
  return {
    from: input.from,
    to: input.to,
    calls: calls.length,
    pricedCalls,
    unpricedCalls,
    knownUsdMicros,
    buckets,
    site,
    readerKey,
    retries,
    cacheReadCalls,
    cachedInputTokens,
    unknownAttribution,
    lengths,
    unclassifiedStarts,
    unclassifiedCohortUsdMicros,
    unallocatedOverhead,
    reconciliationDifferenceMicros: knownUsdMicros - categoryTotal,
  };
}

const usd = (micros: number | null) => (micros === null ? "—" : `$${(micros / 1_000_000).toFixed(6)}`);

export function formatCostReport(report: CostReport): string {
  const date = (value: Date) => value.toISOString().slice(0, 10);
  const lines = [
    "Model-call cost report",
    `UTC ledger window: ${date(report.from)} inclusive to ${date(report.to)} exclusive`,
    `Ledger: ${report.calls} unique call IDs; ${report.pricedCalls} priced; ${report.unpricedCalls} unpriced (no amount inferred).`,
    `Known ledger spend: ${usd(report.knownUsdMicros)}`,
    `Payers (known spend): site ${usd(report.site.knownUsdMicros)} across ${report.site.calls} calls (${report.site.unpricedCalls} unpriced); reader keys ${usd(report.readerKey.knownUsdMicros)} across ${report.readerKey.calls} calls (${report.readerKey.unpricedCalls} unpriced).`,
    `Retries: ${report.retries.calls} calls, ${usd(report.retries.knownUsdMicros)} included above; provider cache reads: ${report.cacheReadCalls} calls, ${report.cachedInputTokens} cached-input tokens.`,
    "",
    "Known spend by one-time ledger classification:",
    `  Chosen/current prose: ${usd(report.buckets.chosen.knownUsdMicros)}`,
    `  Confirmed unused branches: ${usd(report.buckets.unused.knownUsdMicros)}`,
    `  Undecided branches: ${usd(report.buckets.pending.knownUsdMicros)}`,
    `  Shared shelf preparation: ${usd(report.buckets.shelf.knownUsdMicros)}`,
    `  Planning: ${usd(report.buckets.planning.knownUsdMicros)}`,
    `  Other work: ${usd(report.buckets.other.knownUsdMicros)}`,
    `  Unknown attribution: ${usd(report.buckets.unknown.knownUsdMicros)}`,
    `  Category sum: ${usd(report.knownUsdMicros - report.reconciliationDifferenceMicros)}; reconciliation difference: ${usd(report.reconciliationDifferenceMicros)}.`,
    `Unknown-attribution cross-cut: ${report.unknownAttribution.calls} calls, ${usd(report.unknownAttribution.knownUsdMicros)} known spend (included in the categories above).`,
    "",
    `Per-length start cohort (engine-only; cohort calls through ${date(report.to)}, separate from the calendar ledger):`,
    "  Length | starts | engine-only completions | incomplete at to | known spend | spend/start | spend/completion | unpriced calls",
  ];
  for (const length of ["short", "medium", "novel"] as const) {
    const row = report.lengths[length];
    lines.push(
      `  ${length} | ${row.starts} | ${row.engineOnlyCompletions} | ${row.incompleteAtTo} | ${usd(row.knownUsdMicros)} | ${usd(row.usdPerStartMicros)} | ${usd(row.usdPerCompletionMicros)} | ${row.unpricedCalls}`,
    );
  }
  if (report.unclassifiedStarts) {
    lines.push(`  Unknown length | ${report.unclassifiedStarts} starts | cohort spend ${usd(report.unclassifiedCohortUsdMicros)}`);
  }
  lines.push(
    "  Spend/completion uses all cohort starts in its numerator, including incomplete starts; a zero-completion denominator is —.",
    `Unallocated calendar overhead outside this start cohort: ${usd(report.unallocatedOverhead.knownUsdMicros)} known spend, ${report.unallocatedOverhead.unpricedCalls} unpriced calls.`,
    "Engine completion means a terminal choice and completed final chapter, not a reader reaching the end screen; M1 reader-ending data is unavailable.",
    "Attribution note: pool planning units cannot distinguish shelf refill, ordinary asks, and premise plans. A forward-only change should add a stable purpose and plan-row key; no timestamp or run_id is used to guess.",
  );
  return lines.join("\n");
}
