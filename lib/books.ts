// Your books: the editions in this browser, sorted into what the reader is reading, has finished and has asked for.
// Pure: the browser's records go in, so the rules can be tested without a browser.

import { getTitle, knownGenre, type Length } from "./catalogue";
import { clothOf, type Cloth } from "./cloth";
import { readProgress, splitKey, type Edition } from "./edition";

export type Book = {
  /** The record's key: the slug, or the slug and number of an edition kept beside a newer one. */
  key: string;
  slug: string;
  kind: "reading" | "finished" | "ready";
  edition: Edition;
  /** Empty for a title that is ready and has not been opened. */
  storyId: string | null;
  title: string;
  hook: string;
  question: string;
  genre: "mystery" | "romance" | "adventure";
  /** The cloth its world's books are bound in; null for a sample, which wears its genre's band. */
  cloth: Cloth | null;
  world: string | null;
  telling: string | null;
  length: Length | null;
  number: number | null;
  picture: { src: string; alt: string; unoptimized?: boolean } | null;
  /** When the reader last did anything here. */
  readAt: number | null;
  /** Where its pages are read: a retired synthetic title still reads under /samples. */
  href: string;
};

export type Asked = NonNullable<Edition["ask"]>;

export type Shelf = { reading: Book[]; finished: Book[]; ready: Book[]; asked: Asked[] };

const ASK = "ask:";

/**
 * Which records are books. A record counts once it has a story in the engine: the synthetic samples are read in
 * the browser and never have one, so they stay out. A title asked for and still being planned has no story yet and
 * is listed apart, and so is one that has been planned and not yet opened (it kept its title, and has no story). A
 * record from before titles were stored takes its title from the catalogue, when the catalogue has it. One from before
 * editions kept their cloth takes it from `cloths`, by its world's name, else one of the world's own.
 */
export function sortBooks(records: readonly [string, Edition][], cloths: Record<string, Cloth> = {}): Shelf {
  const reading: Book[] = [];
  const finished: Book[] = [];
  const ready: Book[] = [];
  const asked: Asked[] = [];
  for (const [key, edition] of records) {
    if (key.startsWith(ASK)) {
      if (edition.ask) asked.push(edition.ask);
      continue;
    }
    const { slug, copy } = splitKey(key);
    if (!edition.storyId && !edition.title) continue;
    const known = getTitle(slug);
    const book: Book = {
      key,
      slug,
      kind: !edition.storyId ? "ready" : edition.ended ? "finished" : "reading",
      edition,
      storyId: edition.storyId ?? null,
      title: edition.title ?? known?.title ?? "Untitled edition",
      hook: edition.hook ?? known?.hook ?? "",
      question: edition.question ?? known?.question ?? "",
      genre: known?.genre ?? knownGenre(edition.genre),
      cloth: known ? null : (edition.cloth ?? cloths[edition.world ?? ""] ?? clothOf(null, edition.world ?? "")),
      world: edition.world ?? null,
      telling: edition.telling ?? null,
      length: edition.length ?? null,
      number: edition.number ?? null,
      picture: edition.picture ?? null,
      readAt: edition.readAt ?? edition.arrivedAt ?? null,
      href: !edition.storyId ? `/t/${slug}` : `${known ? `/samples/${slug}/read` : `/t/${slug}/read`}${copy === null ? "" : `?copy=${copy}`}`,
    };
    (book.kind === "finished" ? finished : book.kind === "ready" ? ready : reading).push(book);
  }
  const latest = (b: Book) => b.readAt ?? 0;
  reading.sort((a, b) => latest(b) - latest(a));
  ready.sort((a, b) => latest(b) - latest(a));
  finished.sort((a, b) => (b.edition.endedOn ?? "").localeCompare(a.edition.endedOn ?? "") || latest(b) - latest(a));
  asked.sort((a, b) => b.at - a.at);
  return { reading, finished, ready, asked };
}

/** How many books the masthead counts: those standing in Your books, not those still being planned. */
export const bookCount = (shelf: Shelf) => shelf.reading.length + shelf.finished.length;

export type Plate = { name: string | null; editions: number; finished: number; since: number | null };

/** The bookplate: whom the books are printed for, and how many there are. */
export function plate(shelf: Shelf): Plate {
  const books = [...shelf.reading, ...shelf.finished];
  const byRecency = [...books].sort((a, b) => (b.readAt ?? 0) - (a.readAt ?? 0));
  const name = byRecency.find((b) => b.edition.name?.trim())?.edition.name?.trim() ?? null;
  const starts = books.flatMap((b) => {
    const at = b.edition.begunAt ?? b.readAt;
    return at ? [at] : [];
  });
  return { name, editions: books.length, finished: shelf.finished.length, since: starts.length ? Math.min(...starts) : null };
}

const WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Small numbers in words, as the books print them; larger ones in figures. */
export const words = (n: number) => WORDS[n] ?? String(n);

const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
const dayMonthYear = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long" });
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

const startOfDay = (ms: number) => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();

/** A date as the books print it: "2 December", with the year only when it is not this one. */
export function dateLine(at: number, now: number) {
  const same = new Date(at).getFullYear() === new Date(now).getFullYear();
  return (same ? dayMonth : dayMonthYear).format(at);
}

/** "Three editions since 2 December. One finished." */
export function tally(p: Plate, now: number) {
  if (p.editions === 0) return "No books yet.";
  const since = p.since ? ` since ${dateLine(p.since, now)}` : "";
  const done = p.finished === 0 ? "None finished." : `${capital(words(p.finished))} finished.`;
  return `${capital(words(p.editions))} ${p.editions === 1 ? "edition" : "editions"}${since}. ${done}`;
}

/** When the reader was last here, at the clock they read by: "yesterday at 23:10". */
export function whenLine(at: number, now: number) {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  const time = clock.format(at);
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  if (days < 7) return `on ${weekday.format(at)} at ${time}`;
  return `on ${dateLine(at, now)}`;
}

/** What Your books reads of a story from the engine (a ReaderStory has this and more). */
export type StoryGlance = {
  target: number;
  chapters: { number: number; complete: boolean; chosen: { id: string } | null }[];
  ending: { line: string } | null;
};

/**
 * The two lines under a book being read: which chapter is ready or being set, and either when they were last here and
 * that their place is kept, or just that their place is kept. The engine's story may not have been read yet, or may be
 * gone; then only the time and saved-place note remain.
 */
export function placeLines(book: Book, story: StoryGlance | null, now: number) {
  const last = book.readAt ? `Last read ${whenLine(book.readAt, now)}. ` : "";
  if (!story || story.chapters.length === 0) return { where: null, when: `${last}Your place is kept.` };
  const chapter = story.chapters.length;
  const where = `Chapter ${chapter} of about ${Math.max(story.target, chapter)}.`;
  // The kept place counts only while it is on the same choices as the engine's.
  const made = story.chapters.flatMap((c) => (c.chosen ? [c.chosen.id] : []));
  const kept = readProgress(book.edition);
  const beat = kept.made.join(">") === made.join(">") ? kept.beat : 0;
  if (beat > 0) return { where, when: `${last}Your place is kept.` };
  const chapterWord = capital(`chapter ${words(chapter)}`);
  return { where, when: story.chapters[chapter - 1].complete ? `${chapterWord} is ready for you.` : `${chapterWord} is being set.` };
}

/** "Three chapters. Finished 9 December." from what the engine and the record know. */
export function finishedLine(book: Book, story: StoryGlance | null, now: number) {
  const n = story?.chapters.length ?? 0;
  const [y, m, d] = (book.edition.endedOn ?? "").split("-").map(Number);
  const on = y && m && d ? ` Finished ${dateLine(new Date(y, m - 1, d).getTime(), now)}.` : "";
  const chapters = n ? `${capital(words(n))} ${n === 1 ? "chapter" : "chapters"}.` : "";
  return `${chapters}${on}`.trim();
}
