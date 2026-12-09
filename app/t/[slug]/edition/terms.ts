// The words of an edition's terms, from the title's own data: the printed line and the printed option groups.
import { PRINTED_FOR_DEFAULT } from "@/lib/edition";
import { closeTo, lengthKind, lengthLine, planningTime } from "@/lib/titles";
import { CANONS, LENGTHS, TONE_LABEL, TONES, type Canon, type Length, type Tone } from "@/src/story/terms";

/** "Begins after they end" waits for S3: until the engine plans it, a reader is offered only these two. */
export const OFFERED_CANONS = CANONS.filter((c) => c !== "after");

/** Printed when the reader leaves "Printed for" blank. */
export const DEFAULT_PRINTED_FOR = PRINTED_FOR_DEFAULT;

/** What each length offers as its detail line on Your edition. */
export const LENGTH_DETAIL: Record<Length, string> = {
  short: "three chapters, about 20 minutes",
  medium: "about ten chapters, about an hour",
  novel: "about twenty chapters, about two hours",
};

export function isLength(value: string): value is Length {
  return (LENGTHS as readonly string[]).includes(value);
}

/** A length other than the title's is planned for this reader, on the world's page: the note that says so. */
export const planNote = (length: Length) => `${lengthKind(length)} is planned for you alone, in ${planningTime(length)}, and then waits on your shelf.`;

/** The button that asks for it. */
export const askLabel = (length: Length) => `Ask for ${lengthKind(length).toLowerCase()}`;

/** Where it is asked: the world's page starts the ask once on opening (app/w/[world]/Another.tsx). */
export const askHref = (worldSlug: string, length: Length) => `/w/${worldSlug}?ask=${length}`;

export const toneLabel = (tone: Tone) => TONE_LABEL[tone];

export function isTone(value: string): value is Tone {
  return (TONES as readonly string[]).includes(value);
}

export function isCanon(value: string): value is Canon {
  return (OFFERED_CANONS as readonly string[]).includes(value);
}

/** The option shown for each degree of closeness to the books; worded as the back cover's defaults line words it. */
export function canonLabel(canon: Canon, author: string | null) {
  if (canon === "keep") return `Close to ${closeTo(author)}`;
  return canon === "depart" ? "May depart from them" : "Begins after they end";
}

export function canonHint(world: string, author: string | null) {
  return `${world} as ${author ? `${author} wrote it` : "the books have it"}, or freer.`;
}

const CANON_IN_LINE: Record<Canon, (author: string | null) => string> = {
  keep: (author) => `close to ${closeTo(author)}`,
  depart: () => "free to depart from the books",
  after: () => "beginning after the books end",
};

/** "A short story of about 20 minutes, close to Doyle’s book, and tense." */
export function termsLine({ length = "short", canon, tone, author }: { length?: Length; canon: Canon; tone: Tone; author: string | null }) {
  return `${lengthLine(length)}, ${CANON_IN_LINE[canon](author)}, and ${tone}.`;
}
