// An engine-only completion is counted by `to` only when the caller supplies a timestamp written at or after completion
// (completionEvidenceAt). scripts/report-cost.ts supplies none today: story_chapter has no updated_at, story_operation has no
// chapter-release operation, prose-call timestamps precede polish and completion, and first_visible_at was stamped before
// completion by earlier writers. So engine-only completions are "unknown as of --to", and the dated completion is a reader's
// `finished` milestone.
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
  /** model_call.site: the SPEND_SITE of the deployment that wrote the row; null for copied or local rows. */
  site: string | null;
}

export interface CostStory {
  storyId: string;
  createdAt: Date | string;
  actor: string;
  length: string | null;
  targetChapters: number | null;
}

export interface CostMilestone {
  storyId: string;
  kind: "started" | "finished";
  createdAt: Date | string;
}

export interface CostChapter {
  storyId: string;
  number: number;
  branch: string;
  complete: boolean;
  createdAt: Date | string;
  /** first_visible_at when the writer's one-write path makes it evidence of completion; null otherwise. */
  completionEvidenceAt: Date | string | null;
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
  milestones: CostMilestone[];
  milestoneTablePresent: boolean;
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

interface SpendTotals {
  starts: number;
  knownUsdMicros: number;
  unpricedCalls: number;
  usdPerStartMicros: number | null;
}

export interface ReaderObservedLengthTotals extends SpendTotals {
  readerObservedFinishes: number;
  withoutFinishedMilestone: number;
  usdPerFinishMicros: number | null;
}

export interface ScriptedOrUnknownLengthTotals extends SpendTotals {
  engineOnlyCompletions: number;
  incompleteAtTo: number;
  unknownAsOfTo: number;
  usdPerEngineCompletionMicros: number | null;
}

export interface CostReport {
  from: Date;
  to: Date;
  milestoneTablePresent: boolean;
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
  readerObservedLengths: Record<CostLength, ReaderObservedLengthTotals>;
  scriptedOrUnknownLengths: Record<CostLength, ScriptedOrUnknownLengthTotals>;
  unclassifiedStarts: { readerObserved: number; scriptedOrUnknown: number };
  unclassifiedCohortUsdMicros: { readerObserved: number; scriptedOrUnknown: number };
  unallocatedOverhead: Totals;
  siteColumn: { live: Totals; copiedOrUnspecified: Totals };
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

type EngineCompletion = "complete" | "incomplete" | "unknown";

function engineCompletion(
  story: CostStory,
  chapters: Map<string, CostChapter>,
  choices: Map<string, Map<number, string>>,
  to: Date,
): EngineCompletion {
  const target = story.targetChapters;
  if (!target || target < 2) return "unknown";
  const endingAction = choices.get(story.storyId)?.get(target - 1);
  if (!endingAction) return "incomplete";
  const chapter = chapters.get(`${story.storyId}\0${target}\0${endingAction}`);
  if (!chapter || !chapter.complete) return "incomplete";
  return chapter.completionEvidenceAt !== null && timeOf(chapter.completionEvidenceAt) < to.getTime() ? "complete" : "unknown";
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
  const milestones = new Map<string, { startedAt?: number; finishedAt?: number }>();
  for (const milestone of input.milestones.filter((row) => timeOf(row.createdAt) < input.to.getTime())) {
    const at = timeOf(milestone.createdAt);
    const row = milestones.get(milestone.storyId) ?? {};
    if (milestone.kind === "started" && (row.startedAt === undefined || at < row.startedAt)) row.startedAt = at;
    if (milestone.kind === "finished" && (row.finishedAt === undefined || at < row.finishedAt)) row.finishedAt = at;
    milestones.set(milestone.storyId, row);
  }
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

  const readerObservedStarts = [...stories.values()].filter((story) => {
    const startedAt = milestones.get(story.storyId)?.startedAt;
    return startedAt !== undefined && startedAt >= input.from.getTime() && startedAt < input.to.getTime();
  });
  const scriptedOrUnknownStarts = [...stories.values()].filter(
    (story) =>
      story.actor !== "shelf" &&
      inWindow(story.createdAt, input.from, input.to) &&
      milestones.get(story.storyId)?.startedAt === undefined,
  );
  const readerObservedIds = new Set(readerObservedStarts.map((story) => story.storyId));
  const scriptedOrUnknownIds = new Set(scriptedOrUnknownStarts.map((story) => story.storyId));
  const cohortStoryIds = new Set([...readerObservedIds, ...scriptedOrUnknownIds]);
  const buckets = Object.fromEntries(COST_BUCKETS.map((bucket) => [bucket, blank()])) as Record<CostBucket, Totals>;
  const site = blank();
  const readerKey = blank();
  const retries = blank();
  const unknownAttribution = blank();
  const unallocatedOverhead = blank();
  const siteColumn = { live: blank(), copiedOrUnspecified: blank() };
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
    addCall(call.site === null ? siteColumn.copiedOrUnspecified : siteColumn.live, cost);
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

  const readerObservedLengths = Object.fromEntries(
    (["short", "medium", "novel"] as const).map((length) => [
      length,
      {
        starts: 0,
        readerObservedFinishes: 0,
        withoutFinishedMilestone: 0,
        knownUsdMicros: 0,
        unpricedCalls: 0,
        usdPerStartMicros: null,
        usdPerFinishMicros: null,
      },
    ]),
  ) as Record<CostLength, ReaderObservedLengthTotals>;
  const scriptedOrUnknownLengths = Object.fromEntries(
    (["short", "medium", "novel"] as const).map((length) => [
      length,
      {
        starts: 0,
        engineOnlyCompletions: 0,
        incompleteAtTo: 0,
        unknownAsOfTo: 0,
        knownUsdMicros: 0,
        unpricedCalls: 0,
        usdPerStartMicros: null,
        usdPerEngineCompletionMicros: null,
      },
    ]),
  ) as Record<CostLength, ScriptedOrUnknownLengthTotals>;
  const unclassifiedStarts = { readerObserved: 0, scriptedOrUnknown: 0 };
  const unclassifiedCohortUsdMicros = { readerObserved: 0, scriptedOrUnknown: 0 };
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

  const addSpend = (totals: SpendTotals, storyId: string) => {
    const spend = cohortCosts.get(storyId) ?? { knownUsdMicros: 0, unpricedCalls: 0 };
    totals.knownUsdMicros += spend.knownUsdMicros;
    totals.unpricedCalls += spend.unpricedCalls;
  };

  for (const story of readerObservedStarts) {
    const length = validLength(story.length) ? story.length : null;
    if (!length) {
      unclassifiedStarts.readerObserved += 1;
      unclassifiedCohortUsdMicros.readerObserved += cohortCosts.get(story.storyId)?.knownUsdMicros ?? 0;
      continue;
    }
    const total = readerObservedLengths[length];
    total.starts += 1;
    const milestone = milestones.get(story.storyId)!;
    if (milestone.finishedAt !== undefined && milestone.finishedAt >= milestone.startedAt!) total.readerObservedFinishes += 1;
    addSpend(total, story.storyId);
  }

  for (const story of scriptedOrUnknownStarts) {
    const length = validLength(story.length) ? story.length : null;
    if (!length) {
      unclassifiedStarts.scriptedOrUnknown += 1;
      unclassifiedCohortUsdMicros.scriptedOrUnknown += cohortCosts.get(story.storyId)?.knownUsdMicros ?? 0;
      continue;
    }
    const total = scriptedOrUnknownLengths[length];
    total.starts += 1;
    const completion = engineCompletion(story, chapters, choices, input.to);
    if (completion === "complete") total.engineOnlyCompletions += 1;
    else if (completion === "incomplete") total.incompleteAtTo += 1;
    else total.unknownAsOfTo += 1;
    addSpend(total, story.storyId);
  }

  for (const totals of Object.values(readerObservedLengths)) {
    totals.withoutFinishedMilestone = totals.starts - totals.readerObservedFinishes;
    totals.usdPerStartMicros = percentMicros(totals.knownUsdMicros, totals.starts);
    totals.usdPerFinishMicros = percentMicros(totals.knownUsdMicros, totals.readerObservedFinishes);
  }
  for (const totals of Object.values(scriptedOrUnknownLengths)) {
    totals.usdPerStartMicros = percentMicros(totals.knownUsdMicros, totals.starts);
    totals.usdPerEngineCompletionMicros = percentMicros(totals.knownUsdMicros, totals.engineOnlyCompletions);
  }

  const categoryTotal = COST_BUCKETS.reduce((sum, bucket) => sum + buckets[bucket].knownUsdMicros, 0);
  return {
    from: input.from,
    to: input.to,
    milestoneTablePresent: input.milestoneTablePresent,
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
    siteColumn,
    unknownAttribution,
    readerObservedLengths,
    scriptedOrUnknownLengths,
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
    `  Of which live (site set): ${usd(report.siteColumn.live.knownUsdMicros)} across ${report.siteColumn.live.calls} calls; copied or unspecified (site null): ${usd(report.siteColumn.copiedOrUnspecified.knownUsdMicros)} across ${report.siteColumn.copiedOrUnspecified.calls} calls.`,
    ...(report.milestoneTablePresent
      ? []
      : [
          "reading_milestone is not present in this database (migration 0041 not applied): reader-observed starts and finishes are unavailable; every start below is engine-only or scripted/unknown.",
        ]),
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
    `Per-length reader-observed cohort (started milestone in the window; finished milestones before ${date(report.to)}):`,
    "  Length | reader-observed starts | reader-observed finishes | no finish milestone by to | known spend | spend/start | spend/finish | unpriced calls",
  ];
  for (const length of ["short", "medium", "novel"] as const) {
    const row = report.readerObservedLengths[length];
    const spendPerFinish =
      length === "short" && row.readerObservedFinishes === 0
        ? "no finished short in this window"
        : usd(row.usdPerFinishMicros);
    lines.push(
      `  ${length} | ${row.starts} | ${row.readerObservedFinishes} | ${row.withoutFinishedMilestone} | ${usd(row.knownUsdMicros)} | ${usd(row.usdPerStartMicros)} | ${spendPerFinish} | ${row.unpricedCalls}`,
    );
  }
  if (report.unclassifiedStarts.readerObserved) {
    lines.push(
      `  Unknown length | ${report.unclassifiedStarts.readerObserved} reader-observed starts | cohort spend ${usd(report.unclassifiedCohortUsdMicros.readerObserved)}`,
    );
  }
  lines.push(
    `Per-length no-started-milestone cohort (scripted or unknown; cohort calls through ${date(report.to)}):`,
    "  Length | starts | engine-only completions with post-completion evidence before to | incomplete at to | unknown as of to | known spend | spend/start | spend/completion | unpriced calls",
  );
  for (const length of ["short", "medium", "novel"] as const) {
    const row = report.scriptedOrUnknownLengths[length];
    lines.push(
      `  ${length} | ${row.starts} | ${row.engineOnlyCompletions} | ${row.incompleteAtTo} | ${row.unknownAsOfTo} | ${usd(row.knownUsdMicros)} | ${usd(row.usdPerStartMicros)} | ${usd(row.usdPerEngineCompletionMicros)} | ${row.unpricedCalls}`,
    );
  }
  if (report.unclassifiedStarts.scriptedOrUnknown) {
    lines.push(
      `  Unknown length | ${report.unclassifiedStarts.scriptedOrUnknown} scripted or unknown starts | cohort spend ${usd(report.unclassifiedCohortUsdMicros.scriptedOrUnknown)}`,
    );
  }
  lines.push(
    "  Shelf templates are not starts. Other stories without a started milestone are labelled scripted or unknown: scripts/play.ts and eval paths also create story.start rows. No actor, key_owner or reader_id inference separates humans from scripts.",
    "  Spend/completion uses all starts in that cohort's numerator, including incomplete and unknown starts; a zero-completion denominator is —.",
    `Unallocated calendar overhead outside this start cohort: ${usd(report.unallocatedOverhead.knownUsdMicros)} known spend, ${report.unallocatedOverhead.unpricedCalls} unpriced calls.`,
    "Reader-observed finishes come from M1 finished milestones. Engine-only completion is not a reader-ending observation.",
    "M1 prunes milestones after 90 days, so older windows may have incomplete reader-observed coverage.",
    "Attribution note: pool planning units cannot distinguish shelf refill, ordinary asks, and premise plans. A forward-only change should add a stable purpose and plan-row key; no timestamp or run_id is used to guess.",
  );
  return lines.join("\n");
}
