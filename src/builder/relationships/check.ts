// The code checks on an extracted interaction, cheapest first. Pure.

export interface UnitParagraph {
  blockId: string;
  address: string;
  text: string;
}

/** Text with case, spacing and punctuation folded away, so a quote matches however it was typed. */
export const foldForQuote = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Folded letters a quote needs, so a word or two cannot pass as evidence. */
export const QUOTE_MIN = 12;

/**
 * Where a quote is found: the index of the paragraph that holds it, searching the cited paragraphs and the one either side
 * of each. A quote may leave words out with an ellipsis; its pieces must then appear in order in one paragraph.
 */
export function findQuote(quote: string, cited: number[], paragraphs: UnitParagraph[]): { found: number } | { error: string } {
  const pieces = quote
    .split(/\.{3}|\u2026/)
    .map(foldForQuote)
    .filter(Boolean);
  if (pieces.join("").length < QUOTE_MIN) return { error: "the quote is too short to check" };
  const order = [...new Set(cited.flatMap((i) => [i, i - 1, i + 1]))].filter((i) => i >= 0 && i < paragraphs.length);
  for (const i of order) {
    const text = foldForQuote(paragraphs[i].text);
    let from = 0;
    const all = pieces.every((p) => {
      const at = text.indexOf(p, from);
      if (at < 0) return false;
      from = at + p.length;
      return true;
    });
    if (all) return { found: i };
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

/** Paragraphs cut into units of at most `maxWords`, at paragraph boundaries and in roughly equal parts. */
export function splitByWords<T extends { text: string }>(paragraphs: T[], maxWords: number): T[][] {
  const words = (p: T) => p.text.split(/\s+/).filter(Boolean).length;
  const total = paragraphs.reduce((n, p) => n + words(p), 0);
  const parts = Math.max(1, Math.ceil(total / maxWords));
  const target = total / parts;
  const out: T[][] = [];
  let current: T[] = [];
  let count = 0;
  for (const p of paragraphs) {
    if (current.length && out.length < parts - 1 && count + words(p) / 2 > target) {
      out.push(current);
      current = [];
      count = 0;
    }
    current.push(p);
    count += words(p);
  }
  if (current.length) out.push(current);
  return out;
}
