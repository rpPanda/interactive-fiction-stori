// The caps of the calls that read a chapter (the memory recorder and checker, the continuity repair, the output check, the
// choices wording) were set for chapters of about 1,500 words. A chapter of a new story may run to 5,000, and a call whose
// request is over its input cap is refused without being sent, so each cap now derives from the chapter it is made for:
// the reference cap for a chapter of the reference length or less (a story begun before the longer chapters is read with the
// caps it always had), and more as the chapter grows. A reservation is made for the longest chapter there can be.

/** The length of chapter the reference caps were set for. */
export const REFERENCE_WORDS = 1_500;
/** The longest chapter a new story is written at: what a reservation is sized for. */
export const LONGEST_CHAPTER_WORDS = 5_000;
/** Bytes of prose a word takes with its space and punctuation, rounded up: tokenBound counts bytes, and a long name or a line of dialogue runs over the average. */
export const BYTES_PER_WORD = 6;

/** How many words a chapter holds, given as its text or its paragraphs. */
export const wordsIn = (text: string | string[]): number => (Array.isArray(text) ? text.join(" ") : text).split(/\s+/).filter(Boolean).length;

/** An input cap, in bytes: the reference cap, and the chapter's bytes beyond the reference chapter's. The request holds the chapter once; the rest of it (instructions, facts, the answer's schema) does not grow with it. */
export const inputCapFor = (reference: number, words: number): number => reference + Math.max(0, words - REFERENCE_WORDS) * BYTES_PER_WORD;

/**
 * An output cap, in tokens, to the thousand: the reference cap, and half again of the chapter's excess over the reference length
 * (a chapter three times as long has twice the cap). What a call writes is bounded by what it is asked for (25 facts, 40 findings,
 * the flagged paragraphs), so only the reasoning before it grows with what it reads, and not as fast as the text does.
 */
export const outputCapFor = (reference: number, words: number): number => Math.ceil((reference * (1 + Math.max(0, words / REFERENCE_WORDS - 1) / 2)) / 1_000) * 1_000;
