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

// Marks (plan/book-engine/c-author-and-narrator.md, C6; reading UI plan, UI-9). A chapter told in sections or in a
// form has paragraphs that are not prose: a scene break, a heading naming the teller, a letter's date, salutation and
// signature. The writer writes each as a line of its own beginning with its mark; the stored paragraph keeps it, so the
// reading page can set it as print. A paragraph that is not marked is prose, as every paragraph of every chapter written
// before marks was.
export const PARAGRAPH_MARKS = ["break", "heading", "date", "salutation", "signature"] as const;
export type ParagraphMark = (typeof PARAGRAPH_MARKS)[number];
const MARK_WORDS = PARAGRAPH_MARKS.join("|");
const MARKED = new RegExp(`^@(${MARK_WORDS})(?:[ \\t]+([\\s\\S]*))?$`);
const MARK_LINE = (finished: boolean) => new RegExp(`^@(?:${MARK_WORDS})(?=\\s|$)[^\\n]*${finished ? "$" : "(?=\\n)"}`, "gm");

/** A stored paragraph as a mark and its text, or null for prose. */
export function parseMark(paragraph: string): { mark: ParagraphMark; text: string } | null {
  const m = MARKED.exec(paragraph.trim());
  return m ? { mark: m[1] as ParagraphMark, text: (m[2] ?? "").trim() } : null;
}

/** The stored paragraph for a mark and its text. */
export const markedParagraph = (mark: ParagraphMark, text = "") => (text ? `@${mark} ${text}` : `@${mark}`);

/**
 * Text with a blank line round every mark line, so each is a paragraph of its own whether or not the writer left one.
 * A mark line still being written (the text is not finished and it has no line end yet) is left alone: a paragraph once
 * stored is never taken back.
 */
export const separateMarks = (text: string, finished = true) => text.replace(MARK_LINE(finished), (line) => `\n\n${line}\n\n`).replace(/\n{3,}/g, "\n\n");

/** For each paragraph, the section it belongs to: a scene break, a heading, or a dated or addressed form begins the next, unless the paragraph before it began one too. */
export function sectionIndexes(paragraphs: string[]): number[] {
  let index = 0;
  let opening = true;
  return paragraphs.map((p) => {
    const mark = parseMark(p)?.mark;
    const boundary = mark === "break" || mark === "heading" || mark === "date" || mark === "salutation";
    if (boundary && !opening) index++;
    opening = boundary;
    return index;
  });
}

/**
 * A chapter's paragraphs as plain text for whatever reads the story and not the page (memory, the grader's prose
 * checks): scene breaks and headings dropped, a letter's date, salutation and signature kept as the lines they are. With
 * the section each paragraph belongs to. A chapter with no marks comes back unchanged.
 */
export function plainChapter(paragraphs: string[]): { text: string; sectionOf: number[] } {
  const sections = sectionIndexes(paragraphs);
  const kept = paragraphs.flatMap((p, i) => {
    const m = parseMark(p);
    if (!m) return [{ text: p, section: sections[i] }];
    return m.mark === "break" || m.mark === "heading" || !m.text ? [] : [{ text: m.text, section: sections[i] }];
  });
  return { text: kept.map((k) => k.text).join("\n\n"), sectionOf: kept.map((k) => k.section) };
}
