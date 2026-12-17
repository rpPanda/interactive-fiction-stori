// The page comparison (A6): for each world, the kit its log held at each reader's edition pin (story.world_seq), and whether a later
// kit's stop rate doubles the one before it (src/story/style-report.ts). Read-only: every query runs in one read-only transaction,
// and it prints counts and medians, never identifiers. It is a cloud tool like report:reading (docs/DEPLOY.md): it reads
// DATABASE_URL, the local database when that is unset, and takes no local lock. Dates work as in report:reading.
//   npm run report:style -- --from 2026-12-01 --to 2026-12-08 --as-of 2026-12-15
//   bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:style -- --from 2026-12-01 --to 2026-12-08 --as-of 2026-12-15'
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { houseKits } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import { type MilestoneKind, reportWindow, RETENTION_DAYS, type WaitSummary } from "@/src/story/reading-report";
import { HARM_RATIO, type KitRef, type KitStats, MIN_STARTS, MIN_STOPS, type StyleReport, type StyleRow, styleReport } from "@/src/story/style-report";
import { loadOperations } from "@/src/world/log";
import { replay, snapshotToken } from "@/src/world/reducer";

async function main() {
  const { values } = parseArgs({ options: { from: { type: "string" }, to: { type: "string" }, "as-of": { type: "string" } } });
  const range = reportWindow({ from: values.from, to: values.to, asOf: values["as-of"] });
  const db = createDb();
  try {
    printReport(await loadReport(db, range), range);
  } finally {
    await db.destroy();
  }
}

async function loadReport(db: Db, range: { from: Date; to: Date; asOf: Date }): Promise<StyleReport> {
  const now = new Date();
  return db.transaction().execute(async (trx) => {
    await sql`set transaction read only`.execute(trx);
    const found = await trx
      .selectFrom("reading_milestone as m")
      .innerJoin("story as s", "s.id", "m.story_id")
      .select([
        "m.story_id as storyId",
        "s.world_id as worldId",
        "s.world_seq as pin",
        sql<boolean>`s.reader_id is not null`.as("owned"),
        "m.kind",
        "m.chapter",
        "m.created_at as at",
        "m.elapsed_ms as elapsedMs",
      ])
      .where("m.created_at", "<=", range.asOf)
      .execute();
    const observed = found.map((row) => ({ ...row, pin: row.pin === null ? null : Number(row.pin) }));
    const starts = observed.filter((row) => row.kind === "started" && row.owned && row.pin !== null && row.at.getTime() >= range.from.getTime() && row.at.getTime() < range.to.getTime());
    const kits = await kitsAt(trx, starts);
    const rows: StyleRow[] = observed.map((row) => ({
      storyId: row.storyId,
      worldId: row.worldId,
      owned: row.owned,
      pin: row.pin,
      kit: row.pin === null ? null : (kits.get(`${row.worldId}@${row.pin}`) ?? null),
      kind: row.kind as MilestoneKind,
      chapter: row.chapter,
      at: row.at,
      elapsedMs: row.elapsedMs,
    }));
    return styleReport({ ...range, now, rows });
  });
}

/** The kit each world's log held at the pins of the starts in the window: a replay of the log to each pin, as the reading page reads it. */
async function kitsAt(db: Db, starts: { worldId: string; pin: number | null }[]): Promise<Map<string, KitRef | null>> {
  const pins = new Map<string, Set<number>>();
  for (const { worldId, pin } of starts) {
    if (pin !== null) pins.set(worldId, (pins.get(worldId) ?? new Set<number>()).add(pin));
  }
  const kits = new Map<string, KitRef | null>();
  for (const [worldId, seqs] of pins) {
    const operations = await loadOperations(db, worldId);
    for (const seq of seqs) {
      const state = replay(operations.filter((operation) => operation.seq <= seq));
      if (state.seq !== seq) throw new Error("an edition is pinned to a version its world's log does not hold");
      const look = state.look.look;
      kits.set(`${worldId}@${seq}`, look ? { id: snapshotToken(look), source: look.source } : null);
    }
  }
  return kits;
}

function printReport(report: StyleReport, range: { from: Date; to: Date; asOf: Date }) {
  const day = (date: Date) => date.toISOString().slice(0, 10);
  const share = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : "—");
  const seconds = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);
  const wait = (w: WaitSummary) => `n=${w.n}, missing ${w.missing}, median ${seconds(w.median)}`;
  // A saved source is client-sent text: only the five house kits are named, a model draft is not (its name comes from the author's words), anything else is "by the author".
  const houses = new Set(houseKits().map(({ kit }) => `house: ${kit.name}`));
  const named = (source: string) => (houses.has(source) || source === "by hand" || source === "mixed" ? source : source.startsWith("draft:") ? "draft" : "by the author");
  const label = (kit: KitRef | null) => (kit === null ? "no kit in the world's log at the pin" : kit.source === null ? "source not recorded" : named(kit.source));
  const { history } = report;
  const completeness = history.complete
    ? "history complete for this window"
    : `history incomplete: the window starts before the ${RETENTION_DAYS}-day retention cutoff ${day(history.retainedFrom)}`;
  const lines = [
    `Style report: editions begun from ${day(range.from)} up to ${day(range.to)} (excluded), as of ${range.asOf.toISOString()}`,
    `Coverage ${history.coverageStart ? `from ${history.coverageStart.toISOString()}` : "none"}; ${completeness}`,
    `Starts ${report.starts} by readers: ${report.pinned} pinned to a kit in their world's log, ${report.unpinned} unpinned (they read the live kit, not compared); ${report.unowned} by no reader (not counted)`,
  ];
  if (report.pinned === 0) {
    console.log([...lines, "no data in this window"].join("\n"));
    return;
  }
  const comparisons = report.worlds.reduce((count, world) => count + world.comparisons.length, 0);
  lines.push(
    "Does the page help or hurt? The world, book and plot differ between kits, so this can show harm; it cannot prove help.",
    `Flags, stopped before first choice: ${report.flagged} of ${comparisons} comparisons`,
  );
  report.worlds.forEach((world, index) => {
    lines.push(`World ${index + 1}: ${world.kits.length} kit version${world.kits.length === 1 ? "" : "s"}`);
    world.kits.forEach((kit, i) => {
      lines.push(
        `  kit ${i + 1} (${label(kit.kit)}): starts ${kit.starts}, mature ${kit.mature}; first choice ${kit.chose} of ${kit.mature}; stopped before first choice ${kit.stopped} of ${kit.mature}; finished ${kit.finished} of ${kit.starts}`,
        `    page wait, opening ${wait(kit.wait.opening)}; later ${wait(kit.wait.later)}`,
      );
    });
    if (world.kits.length === 1) lines.push("  one kit version in this window: no comparison");
    world.comparisons.forEach((c, i) => {
      const pair = `kit ${i + 1} to kit ${i + 2}`;
      const rate = (kit: KitStats) => `${share(kit.stopped, kit.mature)} (${kit.stopped} of ${kit.mature})`;
      if (c.verdict === "too few starts to compare") lines.push(`  ${pair}: too few starts to compare (needs ${MIN_STARTS} mature starts on each side)`);
      else if (c.verdict === "flag")
        lines.push(
          `  ${pair}: FLAG stopped before first choice ${rate(c.earlier)} then ${rate(c.later)}; the later kit is at least ${HARM_RATIO} times the earlier and has at least ${MIN_STOPS} stops. The author is asked to revert and the house reviews the kit (A6 step 3).`,
        );
      else lines.push(`  ${pair}: stopped before first choice ${rate(c.earlier)} then ${rate(c.later)}; no flag`);
    });
  });
  console.log(lines.join("\n"));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
