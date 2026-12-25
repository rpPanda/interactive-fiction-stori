/** Remove Markdown emphasis markers before comparing prose copied by a model. */
export function proseForExactMatch(text: string): string {
  return text.replace(/[*_]/g, "");
}

/** The quote without a leading "[n]" when paragraph n of the chapter holds the rest of it: that number is the listing's label. Otherwise the quote as written. */
export function withoutParagraphNumber(quote: string, paragraphs: string[]): string {
  const label = quote.match(/^\s*\[(\d+)\]\s*/);
  if (!label) return quote;
  const rest = quote.slice(label[0].length);
  const n = Number(label[1]);
  return n >= 1 && n <= paragraphs.length && quoteIn([paragraphs[n - 1]], rest).length ? rest : quote;
}

/** A text's words. A chapter is typeset with curly marks and a plan is not, so both are read with straight ones; a mark inside a word is its apostrophe, and one around it is a quotation's. */
export const words = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];

/** The words a "said Margaret" may put in the middle of a line of speech, and the fewest words of a quote that are not found so by chance. */
const TAG_WORDS = 12;
const QUOTE_WORDS = 4;

/** The word a paragraph has a quote from: every word of the quote stands from there on, in its order and close together. -1 when it does not. */
function inOrderFrom(quote: string, paragraph: string): number {
  const wanted = words(quote);
  const there = words(paragraph);
  if (wanted.length < QUOTE_WORDS) return -1;
  return there.findIndex((word, start) => {
    if (word !== wanted[0]) return false;
    let at = 0;
    for (let i = start; i < there.length && i < start + wanted.length + TAG_WORDS && at < wanted.length; i++) if (there[i] === wanted[at]) at++;
    return at === wanted.length;
  });
}

/** Whether a paragraph has every word of a quote, in the quote's order and close together. */
export const inOrder = (quote: string, paragraph: string): boolean => inOrderFrom(quote, paragraph) >= 0;

/** How many words of a text stand before a quote that is in it (quoteIn): which of two quotes of one paragraph comes first. */
export function wordsBefore(text: string, quote: string): number {
  const exact = proseForExactMatch(text).indexOf(proseForExactMatch(quote));
  return exact >= 0 ? words(proseForExactMatch(text).slice(0, exact)).length : inOrderFrom(quote, text);
}

/** The indexes of the texts a quote is in: those it is word for word in, or else those with every word of it in order (inOrder), since a model may leave out a speaker's tag. */
export function quoteIn(texts: string[], quote: string): number[] {
  const q = proseForExactMatch(quote);
  if (!q) return [];
  const exact = texts.flatMap((t, i) => (proseForExactMatch(t).includes(q) ? [i] : []));
  return exact.length ? exact : texts.flatMap((t, i) => (inOrder(q, t) ? [i] : []));
}
