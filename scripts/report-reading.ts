// The weekly reader cohort report (M3). Read-only: it reads reading_milestone and each story's plan and prints counts, ratios and
// medians, never identifiers or answers. Dates are UTC days; --to and --as-of mean the start of their day, so --as-of 2026-12-18
// includes all of the 17th. `--prune` removes observations older than the retention and prints only how many it removed.
// npm run report:reading -- --from 2026-12-01 --to 2026-12-17 --as-of 2026-12-17
// npm run report:reading -- --prune
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { pruneMilestones } from "@/src/story/milestones";
import { readingReport, RETENTION_DAYS, reportWindow, type Answer, type MilestoneKind, type ReadingReport, type Ratio, type WaitSummary } from "@/src/story/reading-report";
import type { StoryOperationBody } from "@/src/story/state";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: { from: { type: "string" }, to: { type: "string" }, "as-of": { type: "string" }, prune: { type: "boolean", default: false } },
  });
  if (values.prune) {
    if (values.from !== undefined || values.to !== undefined || values["as-of"] !== undefined) throw new Error("--prune runs alone: give it no --from, --to or --as-of");
    const db = createDb();
    try {
      console.log(await pruneMilestones(db, { olderThanDays: RETENTION_DAYS }));
    } finally {
      await db.destroy();
    }
    return;
  }
  const range = reportWindow({ from: values.from, to: values.to, asOf: values["as-of"] });
  const db = createDb();
  try {
    printReport(await loadReport(db, range), range);
  } finally {
    await db.destroy();
  }
}

async function loadReport(db: Db, range: { from: Date; to: Date; asOf: Date }): Promise<ReadingReport> {
  const now = new Date();
  return db.transaction().execute(async (trx) => {
    await sql`set transaction read only`.execute(trx);
    const rows = await trx
      .selectFrom("reading_milestone as m")
      .innerJoin("story as s", "s.id", "m.story_id")
      .select(["m.story_id as storyId", "s.reader_id as readerId", "m.kind", "m.chapter", "m.created_at as at", "m.elapsed_ms as elapsedMs", "m.answer"])
      .where("m.created_at", "<=", range.asOf)
      .execute();
    const milestones = rows.map((row) => ({ ...row, kind: row.kind as MilestoneKind, answer: row.answer as Answer | null }));
    const chapters = await pinnedChapters(trx, [...new Set(rows.filter((row) => row.kind === "started").map((row) => row.storyId))]);
    return readingReport({ ...range, now, milestones, chapters });
  });
}

/** The chapters of each story's plan as it was begun, so each story is read at the length it was made for. */
async function pinnedChapters(db: Db, storyIds: string[]): Promise<Map<string, number>> {
  const chapters = new Map<string, number>();
  if (storyIds.length === 0) return chapters;
  const starts = await db
    .selectFrom("story_operation")
    .select(["story_id", "payload"])
    .where("kind", "=", "story.start")
    .where("story_id", "in", storyIds)
    .orderBy("seq")
    .execute();
  for (const start of starts) {
    const body = start.payload as StoryOperationBody;
    if (body.kind === "story.start" && !chapters.has(start.story_id)) chapters.set(start.story_id, body.plan.acts.length);
  }
  return chapters;
}

function printReport(report: ReadingReport, range: { from: Date; to: Date; asOf: Date }) {
  const day = (date: Date) => date.toISOString().slice(0, 10);
  const ratio = ({ n, of }: Ratio) => `${n}/${of} (${of ? `${Math.round((100 * n) / of)}%` : "—"})`;
  const seconds = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);
  const wait = (w: WaitSummary) => `n=${w.n}, missing ${w.missing}, median ${seconds(w.median)}, p95 ${seconds(w.p95)}`;
  const { history, excluded, feedback } = report;
  const completeness = history.complete
    ? "history complete for this window"
    : `history incomplete: the window starts before the ${RETENTION_DAYS}-day retention cutoff ${day(history.retainedFrom)}`;
  console.log(
    [
      `Starts from ${day(range.from)} up to ${day(range.to)} (excluded), as of ${range.asOf.toISOString()}`,
      `Coverage ${history.coverageStart ? `from ${history.coverageStart.toISOString()}` : "none"}; ${completeness}`,
      `First-observed short starters ${report.starters}; excluded ${excluded.startedBefore} started before the window, ${excluded.startedAfter} after it, ${excluded.notShort} with a first start not short; unowned milestones ${excluded.unowned}; orphan milestones ${excluded.orphans}`,
      `First week (${report.finished.of} observed 7 days, ${report.pendingStarters} pending)`,
      `  first page                ${ratio(report.firstPage)}`,
      `  first accepted choice     ${ratio(report.firstChoice)}`,
      `  first-book ending         ${ratio(report.finished)}`,
      `Return (${report.returned.of} finishers 7 days past their ending, ${report.pendingReturns} pending)`,
      `  a different story started ${ratio(report.returned)}`,
      `North star (${report.northStar.of} starters 14 days old, ${report.northStar.pending} pending): ${ratio(report.northStar)}`,
      `Feedback from finishers: yes ${feedback.yes}, maybe ${feedback.maybe}, no ${feedback.no}; answered ${ratio(feedback.answered)}`,
      `Reader wait, opening page: ${wait(report.wait.opening)}`,
      `Reader wait, later pages: ${wait(report.wait.later)}`,
    ].join("\n"),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
