// The page comparison (A6): the editions a reader began in a window, grouped by the kit their world's log held at each edition's
// pin (story.world_seq), with M3's stages and maturity rule. Plain rows in, numbers out, so the tests can feed arrays;
// scripts/report-style.ts loads the rows and resolves each pin. No reader, story or world identifier leaves this module, and a
// kit is named only by the source it was saved under.
import { percentile } from "@/src/botrun/report";
import { type MilestoneKind, RETENTION_DAYS, type WaitSummary } from "./reading-report";

const HOUR = 60 * 60 * 1000;
/** A week: a first choice must come within it, and a start counts as mature once it is this old (M3's rule). */
const WEEK = 168 * HOUR;
/** Mature starts needed on each side before two kits are compared at all. */
export const MIN_STARTS = 20;
/** The later kit's stop rate must reach this multiple of the earlier kit's to be flagged. */
export const HARM_RATIO = 2;
/** And the later kit must have this many stops: a swing of one or two readers is not a pattern, whatever the ratio against a quiet kit. */
export const MIN_STOPS = 3;

/** The kit a world's log held at a pin: equal for equal kits, with the source it was saved under. */
export interface KitRef {
  id: string;
  source: string | null;
}

export interface StyleRow {
  storyId: string;
  worldId: string;
  /** False for a story with no reader: it is not a reader's edition, so it is left out, as M3 leaves out unowned rows. */
  owned: boolean;
  /** The world's log position the edition is pinned to; null for an edition begun before pinning, which reads the live kit. */
  pin: number | null;
  /** The kit at the pin; null when the log holds none there (plain paper, or a published page). */
  kit: KitRef | null;
  kind: MilestoneKind;
  chapter: number;
  at: Date;
  elapsedMs: number | null;
}

export interface StyleInput {
  /** `from` is in, `to` is out; observations after `asOf` are ignored. */
  from: Date;
  to: Date;
  asOf: Date;
  /** The clock the retention cutoff is counted back from. */
  now: Date;
  rows: StyleRow[];
}

export interface KitStats {
  kit: KitRef | null;
  /** The earliest pin of the kit's editions: a world's kits are ordered by it, which is the log's own order. */
  pin: number;
  starts: number;
  mature: number;
  /** Mature starts with a choice within a week. */
  chose: number;
  /** Mature starts with none within a week. */
  stopped: number;
  /** Starts that had reached the end of the book by `asOf`. */
  finished: number;
  wait: { opening: WaitSummary; later: WaitSummary };
}

export type Verdict = "too few starts to compare" | "no flag" | "flag";

/** A kit against the kit before it in the same world. */
export interface Comparison {
  earlier: KitStats;
  later: KitStats;
  verdict: Verdict;
}

export interface StyleReport {
  history: { coverageStart: Date | null; retainedFrom: Date; complete: boolean };
  /** Editions a reader began in the window. */
  starts: number;
  pinned: number;
  unpinned: number;
  unowned: number;
  worlds: { kits: KitStats[]; comparisons: Comparison[] }[];
  flagged: number;
}

interface Edition {
  worldId: string;
  pin: number;
  kit: KitRef | null;
  start: number;
  rows: StyleRow[];
}

export function styleReport(input: StyleInput): StyleReport {
  const from = input.from.getTime();
  const to = input.to.getTime();
  const asOf = input.asOf.getTime();
  const retainedFrom = new Date(input.now.getTime() - RETENTION_DAYS * 24 * HOUR);
  const visible = input.rows.filter((row) => row.at.getTime() <= asOf);
  const stories = new Map<string, StyleRow[]>();
  for (const row of visible) stories.set(row.storyId, [...(stories.get(row.storyId) ?? []), row]);

  let starts = 0;
  let unpinned = 0;
  let unowned = 0;
  const editions: Edition[] = [];
  for (const rows of stories.values()) {
    const started = rows.find((row) => row.kind === "started");
    if (!started || started.at.getTime() < from || started.at.getTime() >= to) continue;
    if (!started.owned) {
      unowned++;
      continue;
    }
    starts++;
    if (started.pin === null) unpinned++;
    else editions.push({ worldId: started.worldId, pin: started.pin, kit: started.kit, start: started.at.getTime(), rows });
  }

  const byWorld = new Map<string, Map<string, Edition[]>>();
  for (const edition of editions) {
    const kits = byWorld.get(edition.worldId) ?? new Map<string, Edition[]>();
    const key = edition.kit ? `kit ${edition.kit.id}` : "none";
    kits.set(key, [...(kits.get(key) ?? []), edition]);
    byWorld.set(edition.worldId, kits);
  }
  const worlds = [...byWorld.values()]
    .map((kits) => {
      const groups = [...kits.values()];
      const stats = groups.map((group) => kitStats(group, asOf)).sort((a, b) => a.pin - b.pin);
      const comparisons = stats.slice(1).map((later, i) => ({ earlier: stats[i], later, verdict: verdictOf(stats[i], later) }));
      const first = groups.flat().reduce((min, edition) => Math.min(min, edition.start), Infinity);
      return { first, world: { kits: stats, comparisons } };
    })
    .sort((a, b) => a.first - b.first)
    .map(({ world }) => world);

  const coverage = visible.reduce<number | null>((min, row) => (min === null || row.at.getTime() < min ? row.at.getTime() : min), null);
  return {
    history: { coverageStart: coverage === null ? null : new Date(coverage), retainedFrom, complete: from >= retainedFrom.getTime() },
    starts,
    pinned: starts - unpinned,
    unpinned,
    unowned,
    worlds,
    flagged: worlds.reduce((count, world) => count + world.comparisons.filter((c) => c.verdict === "flag").length, 0),
  };
}

function kitStats(group: Edition[], asOf: number): KitStats {
  const mature = group.filter((edition) => asOf - edition.start >= WEEK);
  const chose = mature.filter((edition) => edition.rows.some((row) => row.kind === "chosen" && inFirstWeek(row.at.getTime(), edition.start))).length;
  const pages = group.flatMap((edition) => edition.rows.filter((row) => row.kind === "page_seen"));
  return {
    kit: group[0].kit,
    pin: group.reduce((min, edition) => Math.min(min, edition.pin), Infinity),
    starts: group.length,
    mature: mature.length,
    chose,
    stopped: mature.length - chose,
    finished: group.filter((edition) => edition.rows.some((row) => row.kind === "finished")).length,
    wait: { opening: waitOf(pages.filter((row) => row.chapter === 1)), later: waitOf(pages.filter((row) => row.chapter > 1)) },
  };
}

function verdictOf(earlier: KitStats, later: KitStats): Verdict {
  if (earlier.mature < MIN_STARTS || later.mature < MIN_STARTS) return "too few starts to compare";
  // The later stop rate is at least HARM_RATIO times the earlier one, compared without dividing, and rests on at least MIN_STOPS readers.
  const harmful = later.stopped >= MIN_STOPS && later.stopped * earlier.mature >= HARM_RATIO * earlier.stopped * later.mature;
  return harmful ? "flag" : "no flag";
}

const inFirstWeek = (at: number, start: number) => at >= start && at <= start + WEEK;

function waitOf(rows: StyleRow[]): WaitSummary {
  const waits = rows.flatMap((row) => (row.elapsedMs === null ? [] : [row.elapsedMs]));
  return { n: waits.length, missing: rows.length - waits.length, median: percentile(waits, 50), p95: percentile(waits, 95) };
}
