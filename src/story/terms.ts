// What a reader chooses when they open a title, the terms of their edition (docs/journeys/reader.md, step 4). The
// engine owns the keys and neutral labels; the page words them as it likes ("Close to Doyle’s stories").
import { z } from "zod";

/** Only a short story until the engine plans longer ones (S3). */
export const LENGTHS = ["short"] as const;
export type Length = (typeof LENGTHS)[number];
export const LENGTH_LABEL: Record<Length, string> = { short: "Short story" };

export const TONES = ["light", "wry", "tense", "dark"] as const;
export type Tone = (typeof TONES)[number];
export const TONE_LABEL: Record<Tone, string> = { light: "Light", wry: "Wry", tense: "Tense", dark: "Dark" };
/** The mood a title opens in when the reader changes nothing, unless the title says otherwise. */
export const DEFAULT_TONE: Tone = "tense";

/** How close a story keeps to its book. */
export const CANONS = ["keep", "depart", "after"] as const;
export type Canon = (typeof CANONS)[number];
export const CANON_LABEL: Record<Canon, string> = { keep: "Close to the books", depart: "May depart from them", after: "Begins after they end" };
export const DEFAULT_CANON: Canon = "keep";
/**
 * What a reader may choose today. "Begins after they end" is withdrawn until S3 plans for it: plans are made ahead for
 * no particular reader and are set alongside the book, so begin refuses it (bad-terms) rather than ignore it.
 */
export const CHOOSABLE_CANONS: readonly Canon[] = ["keep", "depart"];
/** The one line the writer is given, in the voice sheet. */
export const CANON_LINE: Record<Canon, string> = {
  keep: "Keep close to the book: its people, places, manner and the events it records.",
  depart: "The story may depart from the book where its plot wants to, keeping the world's period, people and manner.",
  after: "The story begins after the book ends: what the book tells has happened, and its people have lived through it.",
};

/** The most a printed-for name may be, as the colophon sets it. */
export const PRINTED_FOR_MAX = 80;

/** What begin takes. Left out, a term is the title's own default. */
export const Terms = z.object({
  /** Short only, until S3. */
  length: z.enum(LENGTHS).optional(),
  tone: z.enum(TONES).optional(),
  canon: z
    .enum(CANONS)
    .refine((canon) => CHOOSABLE_CANONS.includes(canon), "not offered yet")
    .optional(),
  /** The name the edition is printed for, for the colophon only: never sent to a model. */
  printedFor: z
    .string()
    .trim()
    .max(PRINTED_FOR_MAX)
    .optional()
    .transform((name) => name || undefined),
});
export type Terms = z.input<typeof Terms>;
