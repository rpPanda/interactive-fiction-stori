// The reader cohort (M3): first-time short-book starters, whether they reached the ending of that book and whether they came
// back. Plain rows in, numbers out, so the tests can feed arrays; scripts/report-reading.ts loads the rows. Starts are counted
// from `from` (in) up to `to` (out); the first week and a return include their last instant.
import { percentile } from "@/src/botrun/report";
import { MILESTONE_RETENTION_DAYS } from "./milestones";
import { lengthOfChapters } from "./terms";

/** The weekly prune keeps this long, so a window that starts before the cutoff may have lost history it needs. */
export const RETENTION_DAYS = MILESTONE_RETENTION_DAYS;

const HOUR = 60 * 60 * 1000;
/** Seven days: the first book ends within it of its start, and a reader returns within it of that ending. */
const WEEK = 168 * HOUR;
/** Fourteen days: both windows have closed for a starter this old, so the north star is final. */
const NORTH_STAR_AGE = 336 * HOUR;

export type MilestoneKind = "started" | "page_seen" | "chosen" | "finished" | "feedback";
export type Answer = "yes" | "maybe" | "no";

/** A row of reading_milestone, with the reader of its story (null when the story has none). */
export interface MilestoneRow {
  storyId: string;
  readerId: string | null;
  kind: MilestoneKind;
  chapter: number;
  at: Date;
  elapsedMs: number | null;
  answer: Answer | null;
}

export interface ReportInput {
  from: Date;
  to: Date;
  /** Observations after this instant are ignored. */
  asOf: Date;
  /** The clock the retention cutoff is counted back from. */
  now: Date;
  milestones: MilestoneRow[];
  /** Each story's chapter count, from the plan it was begun with. */
  chapters: Map<string, number>;
}

export interface Ratio {
  n: number;
  of: number;
}

export interface WaitSummary {
  n: number;
  missing: number;
  median: number | null;
  p95: number | null;
}

/** One chapter's reach in the first week, over the observed starters whose pinned story has that chapter. */
export interface ChapterReach {
  chapter: number;
  /** The chapter's page was seen, over the starters whose pinned story has it. */
  seen: Ratio;
  /** An accepted choice after the chapter, over the readers who saw it and whose story has a next chapter. */
  chose: Ratio;
  /** The next chapter's page was seen, over the readers who chose after this chapter. */
  nextSeen: Ratio;
}

export interface ReadingReport {
  starters: number;
  history: { coverageStart: Date | null; retainedFrom: Date; complete: boolean };
  excluded: { startedBefore: number; startedAfter: number; notShort: number; unowned: number; orphans: number };
  pendingStarters: number;
  firstPage: Ratio;
  firstChoice: Ratio;
  /** The first book ended within a week of its start, over starters observed for a week. */
  finished: Ratio;
  chapters: ChapterReach[];
  pendingReturns: number;
  /** A different story started within a week of the ending, over finishers a week past it. */
  returned: Ratio;
  northStar: Ratio & { pending: number };
  feedback: { yes: number; maybe: number; no: number; answered: Ratio };
  wait: { opening: WaitSummary; later: WaitSummary };
}

/** The report's window from its three dates, each a UTC day: `from` is in, `to` is out, and `asOf` is not before `to` nor after `now`. */
export function reportWindow(args: { from?: string; to?: string; asOf?: string }, now = new Date()): { from: Date; to: Date; asOf: Date } {
  if (args.from === undefined || args.to === undefined || args.asOf === undefined) throw new Error("--from, --to and --as-of are all required, each a UTC date written YYYY-MM-DD");
  const window = { from: utcDay("--from", args.from), to: utcDay("--to", args.to), asOf: utcDay("--as-of", args.asOf) };
  if (window.from.getTime() >= window.to.getTime()) throw new Error("--from must be before --to, which is excluded");
  if (window.asOf.getTime() < window.to.getTime()) throw new Error("--as-of must be on or after --to, so the window is closed when it is reported");
  if (window.asOf.getTime() > now.getTime()) throw new Error("--as-of must not be later than now (UTC): readers would count as mature before their observation windows close");
  return window;
}

function utcDay(flag: string, text: string): Date {
  const day = new Date(`${text}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== text) throw new Error(`${flag} "${text}" is not a UTC date written YYYY-MM-DD`);
  return day;
}

interface Observation {
  kind: MilestoneKind;
  chapter: number;
  at: number;
  elapsedMs: number | null;
  answer: Answer | null;
}

/** A story that has a start: its reader, when it began, its pinned chapter count and what was observed of it. */
interface Book {
  storyId: string;
  readerId: string;
  start: number;
  chapters: number | undefined;
  observations: Observation[];
}

interface Stages {
  book: Book;
  page: boolean;
  choice: boolean;
  /** When the first book ended, if that was within a week of its start. */
  finish: number | null;
  returned: boolean;
  answer: Answer | null;
  /** Chapters whose page was seen, and chapters after which a choice was accepted, within the first week. */
  seen: Set<number>;
  chose: Set<number>;
}

type OwnedRow = MilestoneRow & { readerId: string };

export function readingReport(input: ReportInput): ReadingReport {
  const from = input.from.getTime();
  const to = input.to.getTime();
  const asOf = input.asOf.getTime();
  const retainedFrom = new Date(input.now.getTime() - RETENTION_DAYS * 24 * HOUR);
  const visible = firstObservations(input.milestones.filter((m) => m.at.getTime() <= asOf));
  const owned = visible.filter((m): m is OwnedRow => m.readerId !== null);
  const { books, orphans } = booksOf(owned, input.chapters);

  const byReader = new Map<string, Book[]>();
  for (const book of books) byReader.set(book.readerId, [...(byReader.get(book.readerId) ?? []), book]);
  const excluded = { startedBefore: 0, startedAfter: 0, notShort: 0, unowned: visible.length - owned.length, orphans };
  const starters: Book[] = [];
  for (const list of byReader.values()) {
    // The first observed start decides: an earlier medium start keeps a later short one out of the cohort.
    const first = [...list].sort((a, b) => a.start - b.start || (a.storyId < b.storyId ? -1 : 1))[0];
    if (first.start < from) excluded.startedBefore++;
    else if (first.start >= to) excluded.startedAfter++;
    else if (first.chapters !== undefined && lengthOfChapters(first.chapters) === "short") starters.push(first);
    else excluded.notShort++;
  }

  const stages = starters.map((book) => stagesOf(book, byReader));
  const observed = stages.filter((s) => asOf - s.book.start >= WEEK);
  const finishers = observed.filter((s) => s.finish !== null);
  const returnable = finishers.filter((s) => s.finish !== null && asOf - s.finish >= WEEK);
  const oldEnough = stages.filter((s) => asOf - s.book.start >= NORTH_STAR_AGE);
  const pages = stages.flatMap((s) => s.book.observations.filter((o) => o.kind === "page_seen"));
  const answered = (value: Answer) => finishers.filter((s) => s.answer === value).length;
  const firstSeen = visible.reduce<number | null>((min, m) => (min === null || m.at.getTime() < min ? m.at.getTime() : min), null);

  return {
    starters: starters.length,
    history: { coverageStart: firstSeen === null ? null : new Date(firstSeen), retainedFrom, complete: from >= retainedFrom.getTime() },
    excluded,
    pendingStarters: stages.length - observed.length,
    firstPage: { n: observed.filter((s) => s.page).length, of: observed.length },
    firstChoice: { n: observed.filter((s) => s.choice).length, of: observed.length },
    finished: { n: finishers.length, of: observed.length },
    chapters: chapterReachOf(observed),
    pendingReturns: finishers.length - returnable.length,
    returned: { n: returnable.filter((s) => s.returned).length, of: returnable.length },
    northStar: { n: oldEnough.filter((s) => s.returned).length, of: oldEnough.length, pending: stages.length - oldEnough.length },
    feedback: { yes: answered("yes"), maybe: answered("maybe"), no: answered("no"), answered: { n: finishers.filter((s) => s.answer !== null).length, of: finishers.length } },
    wait: { opening: waitOf(pages.filter((o) => o.chapter === 1)), later: waitOf(pages.filter((o) => o.chapter > 1)) },
  };
}

/** A repeated observation of the same story, kind and chapter counts once, at its first instant. */
function firstObservations(rows: MilestoneRow[]): MilestoneRow[] {
  const kept = new Map<string, MilestoneRow>();
  for (const row of rows) {
    const key = `${row.storyId}/${row.kind}/${row.chapter}`;
    const held = kept.get(key);
    if (!held || row.at.getTime() < held.at.getTime()) kept.set(key, row);
  }
  return [...kept.values()];
}

/** One book per story that has a start. The observations of a story with no start are orphans: counted, not reported. */
function booksOf(rows: OwnedRow[], chapters: Map<string, number>): { books: Book[]; orphans: number } {
  const stories = new Map<string, OwnedRow[]>();
  for (const row of rows) stories.set(row.storyId, [...(stories.get(row.storyId) ?? []), row]);
  const books: Book[] = [];
  let orphans = 0;
  for (const [storyId, storyRows] of stories) {
    const started = storyRows.find((row) => row.kind === "started");
    if (!started) orphans += storyRows.length;
    else books.push({ storyId, readerId: started.readerId, start: started.at.getTime(), chapters: chapters.get(storyId), observations: storyRows.map(observationOf) });
  }
  return { books, orphans };
}

function observationOf(row: MilestoneRow): Observation {
  return { kind: row.kind, chapter: row.chapter, at: row.at.getTime(), elapsedMs: row.elapsedMs, answer: row.answer };
}

function stagesOf(book: Book, byReader: Map<string, Book[]>): Stages {
  // started is stamped with the story's creation time, so a real stage never comes before it: one that does is not this book's.
  const inFirstWeek = (at: number | undefined): boolean => at !== undefined && at >= book.start && at <= book.start + WEEK;
  const ended = book.observations.find((o) => o.kind === "finished")?.at;
  const finish = ended !== undefined && inFirstWeek(ended) ? ended : null;
  const returned =
    finish !== null &&
    (byReader.get(book.readerId) ?? []).some((other) => other.storyId !== book.storyId && other.start > finish && other.start <= finish + WEEK);
  const seen = new Set(book.observations.filter((o) => o.kind === "page_seen" && inFirstWeek(o.at)).map((o) => o.chapter));
  const chose = new Set(book.observations.filter((o) => o.kind === "chosen" && inFirstWeek(o.at)).map((o) => o.chapter));
  return {
    book,
    page: seen.has(1),
    choice: chose.size > 0,
    finish,
    returned,
    answer: book.observations.find((o) => o.kind === "feedback")?.answer ?? null,
    seen,
    chose,
  };
}

/** Each chapter's reach over the observed starters. A chapter counts only for starters whose pinned story has it. */
function chapterReachOf(observed: Stages[]): ChapterReach[] {
  const pinned = (stage: Stages) => stage.book.chapters ?? 0;
  const longest = Math.max(0, ...observed.map(pinned));
  return Array.from({ length: longest }, (_, index) => {
    const chapter = index + 1;
    const withChapter = observed.filter((stage) => pinned(stage) >= chapter);
    const withNext = observed.filter((stage) => pinned(stage) > chapter);
    const sawChapter = withNext.filter((stage) => stage.seen.has(chapter));
    const choseAfter = withNext.filter((stage) => stage.chose.has(chapter));
    return {
      chapter,
      seen: { n: withChapter.filter((stage) => stage.seen.has(chapter)).length, of: withChapter.length },
      chose: { n: sawChapter.filter((stage) => stage.chose.has(chapter)).length, of: sawChapter.length },
      nextSeen: { n: choseAfter.filter((stage) => stage.seen.has(chapter + 1)).length, of: choseAfter.length },
    };
  });
}

function waitOf(observations: Observation[]): WaitSummary {
  const waits = observations.flatMap((o) => (o.elapsedMs === null ? [] : [o.elapsedMs]));
  return { n: waits.length, missing: observations.length - waits.length, median: percentile(waits, 50), p95: percentile(waits, 95) };
}
