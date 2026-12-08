// One typography for every writer: models differ in whether they emit straight or curly quotes, and a reader
// (or a blind judge) should not be able to tell them apart by it.
const OPENS_AFTER = /[\s([{\u2014\u2013\u201c\u2018]/;
const STARTS_SPEECH = /[\p{L}\p{N}\u201c\u2018\u2026\u2014"']/u;
const ELISION = /(^|[\s(\u2014])'(em|tis|twas|twere|twould|un)\b/gi;

export function typeset(text: string): string {
  const chars = [
    ...text
      .replace(/--/g, "\u2014")
      .replace(/\.\.\./g, "\u2026")
      .replace(ELISION, "$1\u2019$2"),
  ];
  return chars
    .map((ch, i) => {
      if (ch !== '"' && ch !== "'") return ch;
      const before = chars[i - 1];
      const after = chars[i + 1];
      // A quote opens where a word could start and something to say follows: “I—” he said, “cut off by a — ”, but —“Go!”
      const opens = (before === undefined || OPENS_AFTER.test(before)) && after !== undefined && STARTS_SPEECH.test(after);
      if (ch === '"') return opens ? "\u201c" : "\u201d";
      return opens ? "\u2018" : "\u2019";
    })
    .join("");
}
