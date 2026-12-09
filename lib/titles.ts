// What the reader's pages know of a title from the story engine (src/story/titles.ts), as plain data a client component
// may hold, and the words the pages use for it. The engine's Title carries the plan's telling and a date; a card keeps
// only what is printed.
import type { CoverTitle } from "@/components/Cover";
import type { Tone } from "./catalogue";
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
  /** The terms a reader is offered by default. */
  tone: Tone;
};

/** The URL word for a world: lowercase, ascii, non-alphanumerics to single hyphens, trimmed. The engine's `worldSlug` replaces this when it lands. */
export function worldSlug(name: string) {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** `firstSentence` and `defaults` come from the engine in a later step; a card is made with or without them. */
type Later = { firstSentence?: string | null; defaults?: { tone?: Tone } };

export function cardOf(t: Title): TitleCard {
  const later = t as Title & Later;
  return {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    question: t.question,
    stakes: t.stakes,
    blurb: t.blurb,
    firstSentence: later.firstSentence ?? null,
    cast: t.cast,
    telling: t.tellingLine,
    viewpoints: t.telling.viewpoints.map((v) => ({ name: v.name, about: v.about })),
    world: { id: t.world.id, name: t.world.name, slug: worldSlug(t.world.name) },
    book: t.book,
    author: t.author,
    rating: t.rating,
    tone: later.defaults?.tone ?? "tense",
  };
}

/**
 * The one place a title's cover is made. Type-only today: the question set large on ink. A picture, when there is one,
 * is passed as `cover.src` (with its alt text) here, and every cover in the app takes it.
 */
export function coverOf(t: { slug: string; title: string; hook: string; question: string }): CoverTitle {
  return {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    question: t.question,
    genre: "mystery",
    cover: { src: null, alt: t.question ? `Type-only cover: the question “${t.question}” set large on ink.` : "" },
  };
}

/** Who a world's stories are for, as the pages say it. */
export const FOR = { everyone: "For all ages", teens: "For 12 and over", adults: "For adults" } as const;

export const LENGTH_LINE = "A short story of about 20 minutes";

/** "Doyle’s book": the author's surname, for "close to …". */
export function closeTo(author: string | null) {
  const surname = author?.trim().split(/\s+/).at(-1);
  return surname ? `${surname}’s book` : "the book";
}

const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase());

/** The defaults as one printed line: "A short story of about 20 minutes, close to Doyle’s book, told through Agnes Pell’s eyes." */
export function defaultsLine(t: Pick<TitleCard, "author" | "telling">) {
  return `${LENGTH_LINE}, close to ${closeTo(t.author)}, told ${lower(t.telling)}.`;
}

/** The first sentence of a paragraph, for the two lines an onward title gets. */
export function firstSentence(text: string) {
  return text.match(/^[\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|St|Mme|Messrs|Capt|Col|Rev))[.!?](?=\s+[A-Z“"‘']|\s*$)/)?.[0] ?? text;
}
