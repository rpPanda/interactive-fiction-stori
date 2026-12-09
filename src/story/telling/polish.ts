// The stock-phrase pass on a chapter being written. The writer's whole paragraphs are stored as they complete, up to the
// first one that has a stock phrase; that one and every paragraph after wait for the end of the chapter, when one
// call rewrites only the flagged ones. A paragraph once stored, which the reader may have seen, is never checked or changed.
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { roleChoice } from "@/src/llm/providers";
import { rewritePrompt, type ChapterContext, type FlaggedParagraph } from "./prompt";
import { findStockPhrases } from "./stock-phrases";
import { typeset } from "./typeset";

/** In bytes, as tokenBound measures: the voice sheet, the brief, and each flagged paragraph with its two neighbours. */
export const POLISH_INPUT_CAP = 40_000;
/** Reasoning at low effort and a few rewritten paragraphs. */
export const POLISH_OUTPUT_CAP = 3_000;
/** A rewrite may be this much shorter or longer than the paragraph it replaces. */
const LENGTH_SLACK = 0.3;
/** Quoted speech this long, in words, must come through a rewrite unchanged. */
const SPEECH_WORDS = 3;
/** A slow polish costs the reader a wait at the end of the chapter, so it is cut off after this. */
const POLISH_MS = 90_000;
const polishModel = () => roleChoice("prose", "low");

const isFlagged = (paragraph: string) => findStockPhrases(paragraph).length > 0;

/** How many of a chapter's new paragraphs are safe to store now: those before the first with a stock phrase. */
export function releasable(paragraphs: string[]): number {
  const first = paragraphs.findIndex(isFlagged);
  return first === -1 ? paragraphs.length : first;
}

const SPEECH = /“[^”]*(?:”|$)|‘[^’]*’/g;

/** Passages of quoted speech longer than a few words, as typeset (with their marks). */
function speechIn(paragraph: string): string[] {
  return (paragraph.match(SPEECH) ?? []).filter((s) => s.split(/\s+/).filter(Boolean).length > SPEECH_WORDS);
}

const sentencesOf = (paragraph: string) => paragraph.split(/(?<=[.!?][”’]?)\s+/).filter(Boolean);

/**
 * Whether a rewrite (already typeset) may replace the paragraph: no stock phrase left, about the same length, every long
 * passage of quoted speech still there word for word, and every sentence without a stock phrase untouched, so a rewrite
 * can change the flagged sentences and nothing else of what happens.
 */
export function acceptRewrite(original: string, rewrite: string): boolean {
  if (findStockPhrases(rewrite).length > 0) return false;
  if (Math.abs(rewrite.length - original.length) > original.length * LENGTH_SLACK) return false;
  if (!speechIn(original).every((s) => rewrite.includes(s))) return false;
  // Each untouched sentence stands whole and in order among the rewrite's own sentences, not buried inside another.
  const kept = new Set(sentencesOf(rewrite));
  let at = 0;
  const after = sentencesOf(rewrite);
  return sentencesOf(original).every((sentence) => {
    if (isFlagged(sentence)) return true;
    const found = after.indexOf(sentence, at);
    if (found === -1 || !kept.has(sentence)) return false;
    at = found + 1;
    return true;
  });
}

/**
 * Rewrites the paragraphs from `from` on that have a stock phrase, keeping the original of any rewrite refused. A
 * failed or refused call changes nothing: polish never fails a chapter.
 */
export async function polishChapter(
  db: Db,
  context: ChapterContext,
  unit: string,
  paragraphs: string[],
  from: number,
  signal?: AbortSignal,
): Promise<string[]> {
  const flagged: FlaggedParagraph[] = [];
  paragraphs.forEach((paragraph, index) => {
    if (index < from) return;
    const hits = findStockPhrases(paragraph);
    if (hits.length) flagged.push({ index, paragraph, before: paragraphs[index - 1] ?? null, after: paragraphs[index + 1] ?? null, hits });
  });
  if (!flagged.length) return paragraphs;
  try {
    const result = await callStructured(
      {
        db,
        stage: "story-polish",
        tier: "small",
        unit,
        choice: polishModel(),
        noRetry: true,
        maxOutputTokens: POLISH_OUTPUT_CAP,
        maxInputTokens: POLISH_INPUT_CAP,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(POLISH_MS)]) : AbortSignal.timeout(POLISH_MS),
      },
      rewritePrompt,
      { context, flagged },
    );
    if (!result.ok) return paragraphs;
    const polished = [...paragraphs];
    for (const { index, text } of result.output.rewrites) {
      const original = flagged.find((f) => f.index === index)?.paragraph;
      const rewrite = typeset(text.trim());
      if (original !== undefined && polished[index] === original && acceptRewrite(original, rewrite)) polished[index] = rewrite;
    }
    return polished;
  } catch {
    return paragraphs;
  }
}
