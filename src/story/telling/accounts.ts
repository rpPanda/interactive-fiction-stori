// Which of a chapter's text is an account (plan/book-engine/c-author-and-narrator.md, C4): what a non-frame teller
// states is recorded by story memory as their claim, and a claim becomes a fact only when narration or a second teller
// confirms it. This reads a stored chapter and its brief into the text memory reads, and who is speaking where.
import type { Brief } from "@/src/story/brief";
import { isAccount } from "@/src/story/plan-telling";
import { parseMark, plainChapter } from "./typeset";

/** A chapter's text as memory reads it, with who is speaking in each paragraph of it. */
export interface ChapterTold {
  /** For each paragraph of the text (split on blank lines), the section it is in. */
  sectionOf: number[];
  /** For each section, the teller whose account it is, or null where it is narration. */
  tellers: (string | null)[];
  /** The text with each section's teller marked in square brackets, for the recorder to read; never quoted from. */
  marked: string;
}

/**
 * The text of a stored chapter, and, when it is told in sections some of which are accounts, who tells each part. A
 * chapter with no marks and no sections is its paragraphs joined, as it always was, and has no `told`.
 */
export function toldIn(paragraphs: string[], brief: Pick<Brief, "sections"> | null | undefined, protagonist: string): { text: string; told: ChapterTold | null } {
  if (!paragraphs.some((p) => parseMark(p)) && !brief?.sections) return { text: paragraphs.join("\n\n"), told: null };
  const { text, sectionOf } = plainChapter(paragraphs);
  const sections = brief?.sections ?? [];
  const tellers = sections.map((s) => (isAccount(s.telling) ? (s.telling.narrator.teller.name ?? protagonist) : null));
  if (!tellers.some(Boolean)) return { text, told: null };
  const parts = text.split(/\n\n+/);
  const marked = parts
    .map((p, i) => {
      const section = Math.min(sectionOf[i] ?? 0, Math.max(0, tellers.length - 1));
      const first = i === 0 || Math.min(sectionOf[i - 1] ?? 0, tellers.length - 1) !== section;
      const who = tellers[section];
      return first ? `[Section ${section + 1}: ${who ? `told by ${who}, an account` : "narration"}]\n${p}` : p;
    })
    .join("\n\n");
  return { text, told: { sectionOf: sectionOf.map((s) => Math.min(s, Math.max(0, tellers.length - 1))), tellers, marked } };
}

/** Whose account a quoted passage is in: the teller of the section holding it, or null for narration or a passage not found. */
export function accountOf(chapter: string, quote: string, told: ChapterTold | null | undefined): string | null {
  if (!told) return null;
  const at = chapter.split(/\n\n+/).findIndex((p) => p.includes(quote));
  return at < 0 ? null : (told.tellers[told.sectionOf[at]] ?? null);
}
