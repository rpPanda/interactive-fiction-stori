// What a reader chooses when they open a title, the terms of their edition (docs/journeys/reader.md, step 4). The
// engine owns the keys and neutral labels; the page words them as it likes ("Close to Doyle’s stories").
import { z } from "zod";

/** Replaced by the reader's chosen protagonist when a shelf plan is opened. */
export const PROTAGONIST = "{{protagonist}}";

/** How long a story is: plans record the length they were planned for, and begin checks it. */
export const LENGTHS = ["short", "medium", "novel"] as const;
export type Length = (typeof LENGTHS)[number];
export const LENGTH_LABEL: Record<Length, string> = { short: "Short story", medium: "Medium", novel: "Novel" };
/**
 * The chapters a story of each length is planned to have, from the shortest to the longest the plan may make it (about 4, 7 and 12: the chapters
 * are longer and made of scenes, owner's decision of 10 December). They are the genre packs' of version 2 (packs/genre/<id>@2, which tests/packs.test.ts holds
 * to them), the version new plans are made in; a plan is checked against the version it recorded, so stories stored under version 1 keep LEGACY_LENGTH_CHAPTERS.
 */
export const LENGTH_CHAPTERS: Record<Length, { min: number; max: number; target: number }> = {
  short: { min: 4, max: 4, target: 4 },
  medium: { min: 6, max: 8, target: 7 },
  novel: { min: 11, max: 14, target: 12 },
};
/** The chapters stories had before it: 3, 9 to 11 and 18 to 22, which every plan stored under them keeps and which the genre packs (version 1) still say. */
export const LEGACY_LENGTH_CHAPTERS: Record<Length, { min: number; max: number; target: number }> = {
  short: { min: 3, max: 3, target: 3 },
  medium: { min: 9, max: 11, target: 10 },
  novel: { min: 18, max: 22, target: 20 },
};
const within = (range: { min: number; max: number }, chapters: number) => chapters >= range.min && chapters <= range.max;
/**
 * The length a story of this many chapters was made for, from its count alone: the legacy ranges first, so a story stored under them is what it always
 * was called (a count of 11 is a legacy medium, though it is also the fewest chapters of a new novel; a plan that records its length is read by that).
 */
export const lengthOfChapters = (chapters: number): Length => LENGTHS.find((l) => within(LEGACY_LENGTH_CHAPTERS[l], chapters)) ?? LENGTHS.find((l) => within(LENGTH_CHAPTERS[l], chapters)) ?? "short";

export const TONES = ["light", "wry", "tense", "dark"] as const;
export type Tone = (typeof TONES)[number];
export const TONE_LABEL: Record<Tone, string> = { light: "Light", wry: "Wry", tense: "Tense", dark: "Dark" };
/** The genre an ask or a shelf plan is made in when nothing says: the one the engine began with. */
export const DEFAULT_GENRE = "mystery";

/** The mood a title opens in when the reader changes nothing, unless the title says otherwise. */
export const DEFAULT_TONE: Tone = "tense";

/** How close a story keeps to its book. */
export const CANONS = ["keep", "depart", "after"] as const;
export type Canon = (typeof CANONS)[number];
export const CANON_LABEL: Record<Canon, string> = { keep: "Close to the books", depart: "May depart from them", after: "Begins after they end" };
export const DEFAULT_CANON: Canon = "keep";
/**
 * The closeness to the book a story begins at, or null when the plan cannot be begun that way. Keeping close and
 * departing are the same plan told differently, so they switch freely. "Begins after they end" changes what happens, so
 * only a plan made for it (an Ask for another, planned for this reader) can be begun that way; such a plan always is,
 * whatever the page sent, since its reader has no other closeness to choose.
 */
export function canonToBegin(planned: Canon | undefined, asked: Canon | undefined): Canon | null {
  if ((planned ?? DEFAULT_CANON) === "after") return "after";
  return asked === "after" ? null : (asked ?? DEFAULT_CANON);
}

/** The one line the writer is given, in the voice sheet. */
export const CANON_LINE: Record<Canon, string> = {
  keep: "Keep close to the book: its people, places, manner and the events it records.",
  depart: "The story may depart from the book where its plot wants to, keeping the world's period, people and manner.",
  after: "The story begins after the book ends: what the book tells has happened, and its people have lived through it.",
};

/** The most a printed-for name may be, as the colophon sets it. */
export const PRINTED_FOR_MAX = 80;

/** A reader's description of the protagonist, used as an age assertion for adult-only genres. */
export const ProtagonistAbout = z.string().trim().max(400);

/** A reader's optional preference for the protagonist's pronouns; absent means follow the plan's inference. */
export const ProtagonistPronounPreference = z.enum(["he", "she"]);
export type ProtagonistPronounPreference = z.infer<typeof ProtagonistPronounPreference>;

/** How a reader may ask for a story to be told (plan/book-engine/c-author-and-narrator.md, C9). Left out, each is the title's own. */
export const NARRATION_PERSONS = ["third", "second"] as const;
export const NARRATION_TENSES = ["past", "present"] as const;
/** The kinds of teller a reader may pick for the whole story, where the plan allows them (tellerOptions). */
export const TELLER_CHOICES = ["protagonist", "chronicler", "third-party"] as const;
export const NarrationTerms = z.object({
  person: z.enum(NARRATION_PERSONS).optional(),
  tense: z.enum(NARRATION_TENSES).optional(),
  teller: z.object({ kind: z.enum(TELLER_CHOICES), name: z.string().trim().min(1).max(80).nullable() }).optional(),
  /** The id of an author pack. */
  author: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional(),
});
export type NarrationTerms = z.infer<typeof NarrationTerms>;

/** What begin takes. Left out, a term is the title's own default. */
export const Terms = z.object({
  /** Short only, until longer stories are planned. */
  length: z.enum(LENGTHS).optional(),
  tone: z.enum(TONES).optional(),
  canon: z.enum(CANONS).optional(),
  narration: NarrationTerms.optional(),
  protagonistAbout: ProtagonistAbout.optional(),
  protagonistPronouns: ProtagonistPronounPreference.optional(),
  /** The name the edition is printed for, for the colophon only: never sent to a model. */
  printedFor: z
    .string()
    .trim()
    .max(PRINTED_FOR_MAX)
    .optional()
    .transform((name) => name || undefined),
});
export type Terms = z.input<typeof Terms>;
