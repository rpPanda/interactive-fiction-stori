// The words of an edition's terms, from the title's own data: the printed line and the printed option groups.
import { PRINTED_FOR_DEFAULT } from "@/lib/edition";
import { CANONS, LENGTH_LABEL, TONE_LABEL, TONES, type Canon, type Tone } from "@/src/story/terms";

/** "Begins after they end" waits for S3: until the engine plans it, a reader is offered only these two. */
export const OFFERED_CANONS = CANONS.filter((c) => c !== "after");

/** Printed when the reader leaves "Printed for" blank. */
export const DEFAULT_PRINTED_FOR = PRINTED_FOR_DEFAULT;

/** Until S3 plans longer stories, a short story is the only length. */
export const SHORT_MINUTES = 20;
export const SHORT_DETAIL = `three chapters, about ${SHORT_MINUTES} minutes`;

export const toneLabel = (tone: Tone) => TONE_LABEL[tone];

export function isTone(value: string): value is Tone {
  return (TONES as readonly string[]).includes(value);
}

export function isCanon(value: string): value is Canon {
  return (OFFERED_CANONS as readonly string[]).includes(value);
}

const stories = (author: string | null) => (author ? `${author}’s stories` : "the books");

/** The option shown for each degree of closeness to the books. */
export function canonLabel(canon: Canon, author: string | null) {
  if (canon === "keep") return `Close to ${stories(author)}`;
  return canon === "depart" ? "May depart from them" : "Begins after they end";
}

export function canonHint(world: string, author: string | null) {
  return `${world} as ${author ? `${author} wrote it` : "the books have it"}, or freer.`;
}

const CANON_IN_LINE: Record<Canon, (author: string | null) => string> = {
  keep: (author) => `close to ${stories(author)}`,
  depart: () => "free to depart from the books",
  after: () => "beginning after the books end",
};

/** "A short story of about 20 minutes, close to Doyle’s stories, and tense." */
export function termsLine({ canon, tone, author }: { canon: Canon; tone: Tone; author: string | null }) {
  return `A ${LENGTH_LABEL.short.toLowerCase()} of about ${SHORT_MINUTES} minutes, ${CANON_IN_LINE[canon](author)}, and ${tone}.`;
}
