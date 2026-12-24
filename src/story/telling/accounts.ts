// Which of a chapter's text is an account (plan/book-engine/c-author-and-narrator.md, C4): what a non-frame teller
// states is recorded by story memory as their claim, and a claim becomes a fact only when narration or a second teller
// confirms it. This reads a stored chapter and its brief into the text memory reads, and who is speaking where.
import type { Brief } from "@/src/story/brief";
import { isAccount } from "@/src/story/plan-telling";
import { proseForExactMatch } from "@/src/story/text-match";
import { parseMark, plainChapter, sectionIndexes } from "./typeset";

/** A chapter's text as memory reads it, with who is speaking in each paragraph of it. */
export interface ChapterTold {
  /** For each paragraph of the text (split on blank lines), the section it is in. */
  sectionOf: number[];
  /** For each section, the teller whose account it is, or null where it is narration. */
  tellers: (string | null)[];
  /**
   * For each section, the people its teller had it from: whoever told them, or wrote the document they read, and whoever that
   * writer had it from. What such a teller says (a frame voice that was told, or read, included) is no independent word on what they say.
   */
  sources: string[][];
  /**
   * Whether the chapter has the sections its brief asked for. Where it does not (a writer left a mark out), which teller
   * says what cannot be told, and nothing in it is attributed.
   */
  aligned: boolean;
  /** The text with each section's teller marked in square brackets, for the recorder to read; never quoted from. */
  marked: string;
}

/**
 * The text of a stored chapter, and, when it is told by someone in the story, who tells each part: the sections of its
 * brief that are accounts, or the teller the reader chose for the whole story (`whole`, with who told them) where the chapter has no sections.
 * A chapter with no marks, no sections and no such teller is its paragraphs joined, as it always was, and has no `told`.
 */
export function toldIn(
  paragraphs: string[],
  brief: Pick<Brief, "sections"> | null | undefined,
  protagonist: string,
  whole: { name: string; source: string | null } | null = null,
  /** For each document the plan has, whom it came from (documentMakers). */
  documents: Record<string, string[]> = {},
): { text: string; told: ChapterTold | null } {
  const sections = brief?.sections;
  if (!sections && !whole && !paragraphs.some((p) => parseMark(p))) return { text: paragraphs.join("\n\n"), told: null };
  const { text, sectionOf } = plainChapter(paragraphs);
  // The chapter's own sections are its telling; with none, the whole chapter is one teller's.
  const tellers = sections ? sections.map((s) => (isAccount(s.telling) ? (s.telling.narrator.teller.name ?? protagonist) : null)) : whole ? [whole.name] : [];
  const sources = sections
    ? sections.map(({ telling: { narrator } }) => {
        const { howTheyKnow, source } = narrator.teller;
        return howTheyKnow === "told-by" && source ? [source] : howTheyKnow === "read" && source ? (documents[source] ?? []) : [];
      })
    : whole
      ? [whole.source ? [whole.source] : []]
      : [];
  // A chapter is plain narration only where no one tells it and none of it came from someone: a section that had it from a person (a frame voice that was told or that read what they wrote, a chronicler) keeps who, whatever it is called.
  if (!tellers.some(Boolean) && !sources.some((from) => from.length)) return { text, told: null };
  const found = sections ? (sectionOf.at(-1) ?? 0) + 1 : 1;
  const aligned = found === tellers.length;
  const owners = sections ? sectionOf : sectionOf.map(() => 0);
  const parts = text.split(/\n\n+/);
  const marked = parts
    .map((p, i) => {
      const first = i === 0 || owners[i - 1] !== owners[i];
      const at = Math.min(owners[i] ?? 0, tellers.length - 1);
      const [who, from] = [tellers[at], (sources[at] ?? []).join(" and ")];
      const how = who ? `told by ${who}, an account${from ? `, had from ${from}` : ""}` : from ? `narration, had from ${from}` : "narration";
      return first ? `[Section ${(owners[i] ?? 0) + 1}: ${how}]\n${p}` : p;
    })
    .join("\n\n");
  return { text, told: { sectionOf: owners, tellers, sources, aligned, marked } };
}

/**
 * Whose account a quoted passage is in, and who told them it: the teller of the section holding it (null for narration)
 * and the people that teller had it from. Undefined where it cannot be said: the passage is not in the chapter, it is in the
 * words of more than one section (two tellers who say the same thing in the same words), or the chapter lacks the sections
 * its brief asked for. Nothing is attributed on a guess.
 */
export function spanOf(chapter: string, quote: string, told: ChapterTold | null | undefined): { teller: string | null; sources: string[] } | undefined {
  if (!told) return { teller: null, sources: [] };
  if (!told.aligned) return undefined;
  const exact = proseForExactMatch(quote);
  const hits = chapter.split(/\n\n+/).flatMap((p, i) => (proseForExactMatch(p).includes(exact) ? [told.sectionOf[i]] : []));
  return hits.length && new Set(hits).size === 1 ? { teller: told.tellers[hits[0]] ?? null, sources: told.sources[hits[0]] ?? [] } : undefined;
}

/** Whose account a quoted passage is in: the teller of the section holding it, null for narration, undefined where it cannot be said (spanOf). */
export const accountOf = (chapter: string, quote: string, told: ChapterTold | null | undefined): string | null | undefined => spanOf(chapter, quote, told)?.teller;

/**
 * Who a new fact from a passage is a claim of: the one who first said it, or null where the story itself says it. A passage
 * from a section that had it from someone (told by them, or read in papers they wrote, or that they had from another) is
 * their claim however it is told and by whom: a frame voice's retelling is not the story's word. Narration with no source
 * alone is settled. Undefined where it cannot be said (spanOf): nothing is recorded on a guess.
 */
export function claimantOf(chapter: string, quote: string, told: ChapterTold | null | undefined): string | null | undefined {
  const span = spanOf(chapter, quote, told);
  if (!span) return undefined;
  return span.sources.length ? span.sources[span.sources.length - 1] : span.teller;
}

/** The marks each form is set with: a chapter in the form that lacks them is not what the brief asked for. */
const FORM_MARKS = { prose: [], letter: ["date", "salutation", "signature"], diary: ["date"], "case-notes": ["date"], testimony: ["heading"], document: ["heading"] } as const;

/**
 * What a written chapter has wrong against the sections of its brief (C6, C8): the sections it has, the heading a section
 * was to open with, the marks of its form, and the words it has. Code's check for the bench and the grader; it never fails a chapter by itself.
 */
export function sectionProblems(paragraphs: string[], brief: Pick<Brief, "sections">): string[] {
  const sections = brief.sections;
  if (!sections) return [];
  const index = sectionIndexes(paragraphs);
  const found = (index.at(-1) ?? 0) + 1;
  const problems: string[] = [];
  if (found !== sections.length) problems.push(`the chapter has ${found} section${found === 1 ? "" : "s"}; the brief has ${sections.length}`);
  sections.forEach((s, i) => {
    if (i >= found) return;
    const mine = paragraphs.filter((_, j) => index[j] === i);
    const marks = mine.flatMap((p) => parseMark(p) ?? []);
    if (s.mark.kind === "heading" && !marks.some((m) => m.mark === "heading" && m.text === s.mark.text)) problems.push(`section ${i + 1} should open with the heading "${s.mark.text}"`);
    for (const need of FORM_MARKS[s.telling.form]) if (!marks.some((m) => m.mark === need)) problems.push(`section ${i + 1} is a ${s.telling.form} and has no ${need}`);
    const words = mine.filter((p) => !parseMark(p)).join(" ").split(/\s+/).filter(Boolean).length;
    if (words < s.minWords) problems.push(`section ${i + 1} has ${words} words; the least is ${s.minWords}`);
  });
  return problems;
}
