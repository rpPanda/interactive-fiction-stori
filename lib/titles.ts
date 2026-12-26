// What the reader's pages know of a title from the story engine (src/story/titles.ts), as plain data a client component
// may hold, and the words the pages use for it. The engine's Title carries the plan's telling and a date; a card keeps
// only what is printed.
import type { CoverTitle } from "@/components/Cover";
import type { Genre } from "@/lib/catalogue";
import type { Cloth } from "./cloth";
import { LENGTH_CHAPTERS, type Canon, type Length, type Tone } from "@/src/story/terms";
import type { Title } from "@/src/story/titles";

export type TitleCard = {
  slug: string;
  title: string;
  hook: string;
  question: string;
  stakes: string;
  blurb: string;
  /** The first sentence of chapter one, once the engine writes it ahead; null until then. */
  firstSentence: string | null;
  cast: { name: string; part: string; inWorld: boolean }[];
  /** How it is told, as the back cover prints it ("Through Agnes Pell’s eyes"). */
  telling: string;
  /** Whose eyes: the people the story is with, in order, each with what the reader may know of them. */
  viewpoints: { name: string; about: string }[];
  world: { id: string; name: string; slug: string };
  book: string | null;
  author: string | null;
  rating: Title["rating"];
  /** The genre pack it was planned in (its id), which sets its cover's band. */
  genre: Genre;
  cloth: Cloth;
  /** The terms a reader is offered by default. */
  tone: Tone;
  canon: Canon;
  /** The length the title was planned for, and its chapters. */
  length: Length;
  chapters: number;
  /** The drawn picture for its cover, as src/plates gives it; null while there is none. */
  picture: { src: string; alt: string; unoptimized?: boolean } | null;
};

/**
 * A title as somebody to be, for the front page's shelf: who the reader is and in whose world (`who` and `where`, the page's great
 * line), what is happening to them, the first thing they do, and the cloth, face and picture its window wears. `name` is null when the
 * story leaves the character unnamed; `opens` says `who` is the title itself, as it is when nothing says who the reader would be. `href` is where a visitor with no account
 * begins; a signed-in reader's has the `card` the book is opened with.
 */
export type Person = {
  slug: string;
  title: string;
  name: string | null;
  opens: boolean;
  who: string;
  where: string;
  now: string;
  act: string;
  world: string;
  genre: Genre;
  cloth: Cloth;
  picture: TitleCard["picture"];
  href: string;
  card?: TitleCard;
};

/**
 * The one place a title's cover is made: its drawn picture when it has one, else the type-only cover (the question set
 * large on ink). Every cover in the app takes what this returns.
 */
export function coverOf(
  t: { slug: string; title: string; hook: string; question: string; genre?: Genre; cloth?: Cloth | null; picture?: { src: string; alt: string; unoptimized?: boolean } | null },
): CoverTitle {
  return {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    question: t.question,
    genre: t.genre ?? "mystery",
    cloth: t.cloth,
    cover: t.picture ?? { src: null, alt: "" },
  };
}

/** Who a world's stories are for, after a "For" label (the facts lists). */
export const AGES = { everyone: "All ages", teens: "12 and over", adults: "Adults" } as const;

/** Who a world's stories are for, as a line of its own. */
export const FOR = { everyone: "For all ages", teens: "For 12 and over", adults: "For adults" } as const;

/** "From The Adventures of Sherlock Holmes, by Arthur Conan Doyle"; "From the book by …" when the world bears the book's name. */
export function sourceLine(world: string, book: string | null, author: string | null) {
  if (!book) return null;
  const by = author ? ` by ${author}` : "";
  if (book.trim().toLowerCase() === world.trim().toLowerCase()) return author ? `From the book${by}` : null;
  return `From ${book}${author ? `,${by}` : ""}`;
}

const LENGTH_KIND: Record<Length, string> = { short: "A short story", medium: "A medium story", novel: "A novel" };
const PLANNING_TIME: Record<Length, string> = { short: "a few minutes", medium: "about a quarter of an hour", novel: "a longer while" };
const chapterCount = (chapters: number) => `${chapters} ${chapters === 1 ? "chapter" : "chapters"}`;

/** The chapter range for a new plan of this length; use the title's chapter count when its plan is available. */
export function chapterRange(length: Length) {
  const { min, max } = LENGTH_CHAPTERS[length];
  return min === max ? chapterCount(min) : `${min}–${max} chapters`;
}

/** "A short story", "A medium story", "A novel". */
export const lengthKind = (length: Length) => LENGTH_KIND[length];

/** The short note under a cover: an exact plan count, or the range for a length without a plan. */
export const lengthNote = (length: Length, chapters?: number) => (chapters === undefined ? chapterRange(length) : chapterCount(chapters));

/** How long a story of this length takes for one reader until its first chapter is ready, as a phrase for a sentence: "in about a quarter of an hour". */
export const planningTime = (length: Length) => PLANNING_TIME[length];

/** The same as a fact after "Length": "A short story, 4 chapters". */
export const lengthFact = (length: Length, chapters?: number) => `${lengthKind(length)}, ${lengthNote(length, chapters)}`;

/** "A short story of 4 chapters", or the title's exact count when its plan is known. */
export const lengthLine = (length: Length, chapters?: number) => `${lengthKind(length)} of ${lengthNote(length, chapters)}`;

/** "Doyle’s book": the author's surname, for "close to …". */
export function closeTo(author: string | null) {
  const surname = author?.trim().split(/\s+/).at(-1);
  return surname ? `${surname}’s book` : "the book";
}

const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase());

/** The defaults as one printed line: "A short story of 3 chapters, close to Doyle’s book, told through Agnes Pell’s eyes." */
export function defaultsLine(t: Pick<TitleCard, "author" | "telling" | "length" | "chapters">) {
  return `${lengthLine(t.length, t.chapters)}, close to ${closeTo(t.author)}, told ${lower(t.telling)}.`;
}

/** The first sentence of a paragraph, for the two lines an onward title gets. */
export function firstSentence(text: string) {
  return text.match(/^[\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|St|Mme|Messrs|Capt|Col|Rev))[.!?](?=\s+[A-Z“"‘']|\s*$)/)?.[0] ?? text;
}
