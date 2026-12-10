// What the reader's pages know of a title from the story engine (src/story/titles.ts), as plain data a client component
// may hold, and the words the pages use for it. The engine's Title carries the plan's telling and a date; a card keeps
// only what is printed.
import type { CoverTitle } from "@/components/Cover";
import type { Genre } from "@/lib/catalogue";
import type { Canon, Length, Tone } from "@/src/story/terms";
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
 * The one place a title's cover is made: its drawn picture when it has one, else the type-only cover (the question set
 * large on ink). Every cover in the app takes what this returns.
 */
export function coverOf(
  t: { slug: string; title: string; hook: string; question: string; genre?: Genre; picture?: { src: string; alt: string; unoptimized?: boolean } | null },
): CoverTitle {
  return {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    question: t.question,
    genre: t.genre ?? "mystery",
    cover: t.picture ?? { src: null, alt: t.question ? `Type-only cover: the question “${t.question}” set large on ink.` : "" },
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

const LENGTH_TEXT: Record<Length, { kind: string; line: string; fact: string; note: string; planning: string }> = {
  short: { kind: "A short story", line: "A short story of about 20 minutes", fact: "A short story, about 20 minutes", note: "From about 20 minutes", planning: "about three minutes" },
  medium: { kind: "A medium story", line: "A medium story of about an hour", fact: "A medium story, about an hour", note: "From about an hour", planning: "about six minutes" },
  novel: { kind: "A novel", line: "A novel of about two hours", fact: "A novel, about two hours", note: "From about two hours", planning: "about ten minutes" },
};

/** "A short story of about 20 minutes", "A medium story of about an hour", "A novel of about two hours". */
export const lengthLine = (length: Length) => LENGTH_TEXT[length].line;

/** "A short story", "A medium story", "A novel". */
export const lengthKind = (length: Length) => LENGTH_TEXT[length].kind;

/** The short note under a cover: "From about 20 minutes". */
export const lengthNote = (length: Length) => LENGTH_TEXT[length].note;

/** How long a story of this length takes to plan for one reader: "about six minutes". */
export const planningTime = (length: Length) => LENGTH_TEXT[length].planning;

/** The same as a fact after "Length": "A short story, about 20 minutes". */
export const lengthFact = (length: Length) => LENGTH_TEXT[length].fact;

/** "Doyle’s book": the author's surname, for "close to …". */
export function closeTo(author: string | null) {
  const surname = author?.trim().split(/\s+/).at(-1);
  return surname ? `${surname}’s book` : "the book";
}

const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase());

/** The defaults as one printed line: "A short story of about 20 minutes, close to Doyle’s book, told through Agnes Pell’s eyes." */
export function defaultsLine(t: Pick<TitleCard, "author" | "telling" | "length">) {
  return `${lengthLine(t.length)}, close to ${closeTo(t.author)}, told ${lower(t.telling)}.`;
}

/** The first sentence of a paragraph, for the two lines an onward title gets. */
export function firstSentence(text: string) {
  return text.match(/^[\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|St|Mme|Messrs|Capt|Col|Rev))[.!?](?=\s+[A-Z“"‘']|\s*$)/)?.[0] ?? text;
}
