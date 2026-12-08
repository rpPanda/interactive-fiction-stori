// One typography for every writer: models differ in whether they emit straight or curly quotes, and a reader
// (or a blind judge) should not be able to tell them apart by it.
const OPENS_AFTER = /[\s([{\u2014\u2013\u201c\u2018]/;

export function typeset(text: string): string {
  const chars = [...text.replace(/--/g, "\u2014").replace(/\.\.\./g, "\u2026")];
  return chars
    .map((ch, i) => {
      if (ch !== '"' && ch !== "'") return ch;
      const before = chars[i - 1];
      const opens = before === undefined || OPENS_AFTER.test(before);
      if (ch === '"') return opens ? "\u201c" : "\u201d";
      return opens ? "\u2018" : "\u2019";
    })
    .join("");
}
