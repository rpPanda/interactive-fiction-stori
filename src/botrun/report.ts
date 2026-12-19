// What a bot run reports: per story and in aggregate, the numbers J8 keeps as release gates (cost per chapter and per act
// break, p95 time to first paragraph and to act plan, p95 run time, retries) and what the optimizer (J7) reads.
import type { Failure, Halt, RunConfig, RunReport, Stat, StoryReport } from "./types";

/** The nearest-rank percentile of a list; null when it is empty. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

export const stat = (values: number[]): Stat => ({ n: values.length, p50: percentile(values, 50), p95: percentile(values, 95), max: values.length ? Math.max(...values) : null });

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);
const per = (total: number, count: number) => (count ? total / count : null);
const round = (v: number | null, digits = 4) => (v === null ? null : Number(v.toFixed(digits)));

/** The most new named people an act may bring on stage, as each genre pack's skill (its Characters section) says; a soft number, which the report measures and no code enforces. */
export const NEW_PEOPLE_SOFT_MAX: Record<string, number> = { mystery: 2, romance: 1 };
export const softMaxOf = (genre: string): number => NEW_PEOPLE_SOFT_MAX[genre] ?? 2;

/** What `peopleByAct` reads of a plan: the cast, the chapters and choices with who is on stage, and the acts (a spine's, else the parts). Structural, so a part still being planned can be read too. */
export interface StagedPlan {
  cast: { key: string; worldName: string | null }[];
  acts: { number: number; present: string[] }[];
  actions: { after: number; present: string[] }[];
  parts?: { from: number; to: number }[];
  spine?: { acts: { from: number; to: number; detail: unknown | null }[] };
}

/**
 * For each act of a plan that is planned, the people invented for the story (worldName null, by cast key) who are on stage in it: those new to the story, which no earlier act
 * had on stage, and those returning, which one did. On stage means in its chapters, or brought on by the choices that lead into them. A longer story's acts are its spine's that
 * are planned in detail, then its parts, else the plan is one act.
 */
export function peopleByAct(plan: StagedPlan): { fresh: string[]; returning: string[] }[] {
  const invented = new Set(plan.cast.filter((c) => c.worldName === null).map((c) => c.key));
  const bounds = plan.spine ? plan.spine.acts.filter((a) => a.detail !== null) : (plan.parts ?? [{ from: 1, to: plan.acts.length }]);
  const seen = new Set<string>();
  return bounds.map(({ from, to }) => {
    const onStage = [...plan.acts.filter((c) => c.number >= from && c.number <= to).flatMap((c) => c.present), ...plan.actions.filter((a) => a.after >= from - 1 && a.after < to).flatMap((a) => a.present)];
    const here = [...new Set(onStage)].filter((key) => invented.has(key));
    const fresh = here.filter((key) => !seen.has(key));
    for (const key of fresh) seen.add(key);
    return { fresh, returning: here.filter((key) => !fresh.includes(key)) };
  });
}

/** The acts a story's chapters spanned: the highest part, or one for a story of one part. */
const actsOf = (s: StoryReport) => Math.max(1, ...s.chapters.map((c) => c.part ?? 1));

export function summarize(config: RunConfig, stories: StoryReport[], spentUsd: number, halted: Halt | null, createdAt = new Date().toISOString()): RunReport {
  const audited = stories.filter((s) => s.audit);
  const costUsd = sum(audited.map((s) => s.audit!.costUsd));
  const chaptersRead = sum(stories.map((s) => s.chapters.length));
  const chaptersAudited = sum(audited.map((s) => s.chapters.length));
  const actPlans = audited.flatMap((s) => s.audit!.actPlans);
  const breakWaits = stories.flatMap((s) => s.actBreakWaitsMs);
  const initialPlans = audited.flatMap((s) => (s.audit!.initialPlanUsd === null ? [] : [s.audit!.initialPlanUsd]));
  const endings: Record<string, number> = {};
  for (const s of stories) if (s.ending) endings[s.ending] = (endings[s.ending] ?? 0) + 1;
  const failures: Failure[] = stories.flatMap((s) => s.failures);
  const paths = stories.flatMap((s) => (s.actPath ? [s.actPath] : []));
  const counted = audited.flatMap((s) => (s.audit!.newPeople?.length ? [{ soft: softMaxOf(s.genre), counts: s.audit!.newPeople }] : []));
  const later = counted.flatMap(({ soft, counts }) => counts.slice(1).map((n) => ({ n, over: n > soft })));
  return {
    format: 1,
    createdAt,
    config,
    spentUsd: round(spentUsd, 6)!,
    halted,
    stories,
    totals: {
      stories: stories.length,
      ended: stories.filter((s) => s.status === "ended").length,
      failed: stories.filter((s) => s.status === "failed").length,
      halted: stories.filter((s) => s.status === "halted").length,
      chaptersRead,
      costUsd: round(costUsd, 6)!,
      costPerStoryUsd: round(per(costUsd, audited.length)),
      costPerChapterUsd: round(per(costUsd, chaptersAudited)),
      costPerActUsd: round(per(costUsd, sum(audited.map(actsOf)))),
      costPerActBreakUsd: round(per(sum(actPlans.map((a) => a.costUsd)), actPlans.length)),
      costPerInitialPlanUsd: round(per(sum(initialPlans), initialPlans.length)),
      firstParagraphMs: stat(stories.flatMap((s) => s.chapters.map((c) => c.firstParagraphMs))),
      planMs: stat(stories.flatMap((s) => (s.planMs === null ? [] : [s.planMs]))),
      actPlanMs: stat(actPlans.length ? actPlans.map((a) => a.ms) : breakWaits),
      actBreakWaitMs: stat(breakWaits),
      runMs: stat(stories.filter((s) => s.status === "ended").map((s) => s.totalMs)),
      interludes: { count: sum(stories.map((s) => s.interludes.count)), totalMs: sum(stories.map((s) => s.interludes.totalMs)) },
      retries: sum(audited.map((s) => s.audit!.retries)),
      readerRetries: sum(stories.map((s) => s.retriesByReader)),
      actPath: { storiesByAct: paths.filter((p) => p.byAct).length, storiesWhole: paths.filter((p) => !p.byAct).length, agentActs: sum(paths.map((p) => p.agent)), fallbackActs: sum(paths.map((p) => p.fallback)) },
      newPeople: {
        stories: counted.length,
        firstAct: round(per(sum(counted.map((c) => c.counts[0])), counted.length), 2),
        laterActs: later.length,
        perLaterAct: round(per(sum(later.map((a) => a.n)), later.length), 2),
        overSoft: later.filter((a) => a.over).length,
        shareOverSoft: round(per(later.filter((a) => a.over).length, later.length), 3),
      },
      holds: sum(audited.map((s) => s.audit!.holds)),
      outputRepairs: sum(audited.map((s) => s.audit!.outputRepairs)),
      contradictionRepairs: sum(audited.map((s) => s.audit!.contradictionRepairs)),
      contradictionsLeft: sum(audited.map((s) => s.audit!.contradictionsLeft)),
      endings,
    },
    failures,
  };
}

/** How a story was planned: "-" for a short story, "whole" for one planned all at once, else the acts the showrunner agent planned (A) and the part planner did (P). */
const actsCell = (s: StoryReport) => (s.length === "short" || !s.actPath ? "-" : s.actPath.byAct ? `${s.actPath.agent}A${s.actPath.fallback}P` : "whole");

const sec = (ms: number | null) => (ms === null ? "-" : `${(ms / 1000).toFixed(1)}s`);
const usd = (v: number | null) => (v === null ? "-" : `$${v.toFixed(3)}`);
const cell = (v: string | number, width: number) => String(v).padEnd(width);
const statLine = (name: string, s: Stat) => `${cell(name, 26)} n=${s.n}  p50 ${sec(s.p50)}  p95 ${sec(s.p95)}  max ${sec(s.max)}`;

function actPathLine(report: RunReport): string {
  const { storiesByAct, storiesWhole, agentActs, fallbackActs } = report.totals.actPath;
  if (!storiesByAct && !storiesWhole) return "act path: not known (no story reached its audit)";
  const line = `act path: ${storiesByAct} stories planned act by act (${agentActs} acts by the showrunner, ${fallbackActs} by the part planner), ${storiesWhole} planned whole`;
  return storiesWhole ? `${line}\nWARNING: the act path did not run for ${storiesWhole} stories, so no act break was measured for them: ask with a cast of their own (--cast leads-central) or a seat (--seat)` : line;
}

function newPeopleLine(report: RunReport): string {
  const n = report.totals.newPeople;
  if (!n.stories) return "new people: not known (no story had a plan to read)";
  const later = n.laterActs ? `${n.perLaterAct} an act after the first; ${n.overSoft} of ${n.laterActs} acts (${Math.round(n.shareOverSoft! * 100)}%) brought on more than the genre's skill says (${Object.entries(NEW_PEOPLE_SOFT_MAX).map(([g, v]) => `${g} ${v}`).join(", ")}, any other 2)` : "no act after the first";
  return `new people: ${n.firstAct} in the first act on average; ${later}`;
}

/** The report as a table for a terminal: a row per story, then the aggregate. */
export function renderReport(report: RunReport): string {
  const { config: c, totals: t } = report;
  const rows = report.stories.map((s) => {
    const a = s.audit;
    return [
      cell(s.index + 1, 3),
      cell(s.status, 7),
      cell(s.ending ?? "-", 11),
      cell(s.chapters.length, 4),
      cell(usd(a ? a.costUsd : null), 8),
      cell(usd(a && s.chapters.length ? a.costUsd / s.chapters.length : null), 8),
      cell(sec(s.firstParagraphMs), 7),
      cell(`${s.interludes.count}/${sec(s.interludes.totalMs)}`, 10),
      cell(a ? a.retries : "-", 4),
      cell(a ? a.holds : "-", 4),
      cell(actsCell(s), 6),
      cell(a?.newPeople ? a.newPeople.join("/") || "-" : "-", 9),
      cell(a ? a.contradictionRepairs : "-", 4),
      cell(sec(s.totalMs), 8),
      s.error ? `  ${s.error.slice(0, 60)}` : "",
    ].join(" ");
  });
  const head = ["#  ", "status ", "ending     ", "ch  ", "cost    ", "$/ch    ", "1st par", "interlude ", "retr", "hold", "acts  ", "new      ", "fix ", "run     "].join(" ");
  return [
    `bot run: ${c.stories} ${c.length} stories, genre ${c.genre}, world ${c.world}, model ${c.model}${c.dryRun ? " (DRY RUN: stub model, virtual time)" : ""}`,
    `reading: ${c.pace.fixedSeconds !== undefined ? `${c.pace.fixedSeconds} s a chapter` : `${c.pace.wpm} words a minute`}, concurrency ${c.concurrency}, seed ${c.seed}`,
    "",
    head,
    ...rows,
    "",
    `stories: ${t.ended} ended, ${t.failed} failed, ${t.halted} halted; ${t.chaptersRead} chapters read; endings ${Object.entries(t.endings).map(([k, v]) => `${k} ${v}`).join(", ") || "-"}`,
    `cost (reader calls only): ${usd(t.costUsd)} (${usd(t.costPerStoryUsd)} a story, ${usd(t.costPerChapterUsd)} a chapter read, ${usd(t.costPerActUsd)} an act, ${usd(t.costPerActBreakUsd)} an act break, ${usd(t.costPerInitialPlanUsd)} the plan a story starts with); spent under the cap ${usd(report.spentUsd)}${c.capUsd !== null ? ` of $${c.capUsd.toFixed(2)}` : ""}`,
    statLine("time to first paragraph", t.firstParagraphMs),
    statLine("ask planning", t.planMs),
    statLine("act plan", t.actPlanMs),
    statLine("act break wait (reader)", t.actBreakWaitMs),
    statLine("run time per story", t.runMs),
    `interlude waits: ${t.interludes.count} (${sec(t.interludes.totalMs)} in all)`,
    `call retries ${t.retries}, reader pressed Retry ${t.readerRetries} times, chapters held or failed ${t.holds}, output repairs ${t.outputRepairs}, contradiction repairs ${t.contradictionRepairs}, contradictions left ${t.contradictionsLeft}`,
    ...(c.length === "short" ? [] : [actPathLine(report), newPeopleLine(report)]),
    `failures recorded: ${report.failures.length}`,
    ...(report.halted ? [`STOPPED: ${report.halted.message} (${report.halted.reason}); ${report.halted.reason === "cap" ? "stories in flight were left as far as they had come" : "stories in flight finished"}`] : []),
  ].join("\n");
}
