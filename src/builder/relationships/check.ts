// The code checks on an extracted interaction, cheapest first. Pure.
import { QUOTE_MAX } from "@/src/world/operations";

export interface UnitParagraph {
  blockId: string;
  address: string;
  text: string;
}

/** Text as words: case folded, punctuation and spacing collapsed to single spaces, so a quote matches however it was typed. */
export const foldForQuote = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2019']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Letters a quote needs, so a word or two cannot pass as evidence. */
export const QUOTE_MIN = 12;

/** Where the quote's pieces appear in order, at word boundaries, in one paragraph's text; -1 when they do not. */
function matchAt(pieces: string[], text: string): number {
  const padded = ` ${foldForQuote(text)} `;
  let from = 0;
  let first = -1;
  for (const piece of pieces) {
    const at = padded.indexOf(` ${piece} `, from);
    if (at < 0) return -1;
    if (first < 0) first = at;
    from = at + piece.length + 1;
  }
  return first;
}

const quotePieces = (quote: string) =>
  quote
    .split(/\.{3}|\u2026/)
    .map(foldForQuote)
    .filter(Boolean);

/** Where a quote starts in a paragraph's folded text, as the verifier finds it; -1 when it is not there. */
export const quoteStart = (quote: string, text: string) => matchAt(quotePieces(quote), text);

/**
 * Where a quote is found: the index of the paragraph that holds it, searching the cited paragraphs first and then the one
 * either side of each, and where in that paragraph it starts. A quote may leave words out with an ellipsis; its pieces must
 * then appear in order in one paragraph.
 */
export function findQuote(quote: string, cited: number[], paragraphs: UnitParagraph[]): { found: number; offset: number } | { error: string } {
  if (quote.trim().length > QUOTE_MAX) return { error: `the quote is longer than ${QUOTE_MAX} characters` };
  const pieces = quotePieces(quote);
  if (pieces.join("").replace(/ /g, "").length < QUOTE_MIN) return { error: "the quote is too short to check" };
  const inRange = (i: number) => i >= 0 && i < paragraphs.length;
  const order = [...new Set([...cited, ...cited.flatMap((i) => [i - 1, i + 1])])].filter(inRange);
  for (const i of order) {
    const offset = matchAt(pieces, paragraphs[i].text);
    if (offset >= 0) return { found: i, offset };
  }
  return { error: "the quote is not in the cited paragraphs or next to them" };
}

/**
 * Paragraphs either side of a quote in which both characters must be named. Dialogue runs on "you" and "he" for
 * several turns, so two paragraphs flagged most exchanges between two speakers.
 */
export const NAME_REACH = 5;

/** Whether an entity is named in the paragraph or within `reach` paragraphs of it. */
export function namedNear(index: number, entityId: string, mentions: Map<string, Set<string>>, paragraphs: UnitParagraph[], reach = NAME_REACH): boolean {
  for (let i = Math.max(0, index - reach); i <= Math.min(paragraphs.length - 1, index + reach); i++) {
    if (mentions.get(paragraphs[i].blockId)?.has(entityId)) return true;
  }
  return false;
}

/**
 * Paragraphs cut into units of at most `maxWords`, at paragraph boundaries and in roughly equal parts. A paragraph longer
 * than `maxWords` on its own becomes a unit by itself.
 */
export function splitByWords<T extends { text: string }>(paragraphs: T[], maxWords: number): T[][] {
  const words = (p: T) => p.text.split(/\s+/).filter(Boolean).length;
  const total = paragraphs.reduce((n, p) => n + words(p), 0);
  const parts = Math.max(1, Math.ceil(total / maxWords));
  const target = total / parts;
  const out: T[][] = [];
  let current: T[] = [];
  let count = 0;
  for (const p of paragraphs) {
    const w = words(p);
    const even = out.length < parts - 1 && count + w / 2 > target;
    if (current.length && (count + w > maxWords || even)) {
      out.push(current);
      current = [];
      count = 0;
    }
    current.push(p);
    count += w;
  }
  if (current.length) out.push(current);
  return out;
}
