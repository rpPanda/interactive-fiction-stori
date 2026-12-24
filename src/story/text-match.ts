/** Remove Markdown emphasis markers before comparing prose copied by a model. */
export function proseForExactMatch(text: string): string {
  return text.replace(/[*_]/g, "");
}

/** A text's words. A chapter is typeset with curly marks and a plan is not, so both are read with straight ones; a mark inside a word is its apostrophe, and one around it is a quotation's. */
export const words = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];

/** The words a "said Margaret" may put in the middle of a line of speech, and the fewest words of a quote that are not found so by chance. */
const TAG_WORDS = 12;
const QUOTE_WORDS = 4;

/** Whether a paragraph has every word of a quote, in the quote's order and close together. */
export function inOrder(quote: string, paragraph: string): boolean {
  const wanted = words(quote);
  const there = words(paragraph);
  if (wanted.length < QUOTE_WORDS) return false;
  return there.some((_, start) => {
    let at = 0;
    for (let i = start; i < there.length && i < start + wanted.length + TAG_WORDS && at < wanted.length; i++) if (there[i] === wanted[at]) at++;
    return at === wanted.length;
  });
}

/** The indexes of the texts a quote is in: those it is word for word in, or else those with every word of it in order (inOrder), since a model may leave out a speaker's tag. */
export function quoteIn(texts: string[], quote: string): number[] {
  const q = proseForExactMatch(quote);
  if (!q) return [];
  const exact = texts.flatMap((t, i) => (proseForExactMatch(t).includes(q) ? [i] : []));
  return exact.length ? exact : texts.flatMap((t, i) => (inOrder(q, t) ? [i] : []));
}
