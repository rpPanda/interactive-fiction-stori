// The stock-phrase pass on a chapter being written. The writer's whole paragraphs are stored as they complete, up to the
// first one that has a stock phrase; that one and every paragraph after wait for the end of the chapter, when one
// call rewrites only the flagged ones. A paragraph once stored, which the reader may have seen, is never checked or changed.
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { roleChoice } from "@/src/llm/providers";
import { rewritePrompt, rewriteTellingPrompt, type ChapterContext, type FlaggedParagraph } from "./prompt";
import { findClosingSummary, findStockPhrases } from "./stock-phrases";
import { parseMark, sectionIndexes, typeset } from "./typeset";

/** In bytes, as tokenBound measures: the voice sheet, the brief, and each flagged paragraph with its two neighbours. */
export const POLISH_INPUT_CAP = 40_000;
/** A few rewritten paragraphs, and the reasoning before them: 3k when the pass ran at low effort (1.8k used on average), 10k now the prose role's site model runs at xhigh, where a cap the reasoning fills leaves a polish that changes nothing. */
export const POLISH_OUTPUT_CAP = 10_000;
/** A rewrite may be this much shorter or longer than the paragraph it replaces. */
const LENGTH_SLACK = 0.3;
/** A closing paragraph that drops its summing-up sentence may be this much shorter. */
const CLOSING_SHRINK = 0.7;
/** Quoted speech this long, in words, must come through a rewrite unchanged. */
const SPEECH_WORDS = 3;
/** A slow polish costs the reader a wait at the end of the chapter, so it is cut off after this. */
const POLISH_MS = 90_000;
const polishModel = () => roleChoice("prose", "low");

/** `closing`: the paragraph is a chapter's last, which must also not sum up or point a moral. */
const hitsIn = (paragraph: string, closing: boolean) => [...findStockPhrases(paragraph), ...(closing ? findClosingSummary(paragraph) : [])];
const isFlagged = (paragraph: string, closing = false) => hitsIn(paragraph, closing).length > 0;

/** How many of a chapter's new paragraphs are safe to store now: those before the first with a stock phrase. */
export function releasable(paragraphs: string[]): number {
  const first = paragraphs.findIndex((p) => !parseMark(p) && isFlagged(p));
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
 * can change the flagged sentences and nothing else of what happens. A closing paragraph may lose its summing-up
 * outright, so it may also get much shorter.
 */
export function acceptRewrite(original: string, rewrite: string, closing = false): boolean {
  if (isFlagged(rewrite, closing)) return false;
  const shorter = closing ? CLOSING_SHRINK : LENGTH_SLACK;
  if (rewrite.length < original.length * (1 - shorter) || rewrite.length > original.length * (1 + LENGTH_SLACK)) return false;
  if (!speechIn(original).every((s) => rewrite.includes(s))) return false;
  // Each untouched sentence stands whole and in order among the rewrite's own sentences, not buried inside another.
  const kept = new Set(sentencesOf(rewrite));
  let at = 0;
  const after = sentencesOf(rewrite);
  return sentencesOf(original).every((sentence) => {
    if (isFlagged(sentence, closing)) return true;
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
  /** False for the paragraphs of a chapter so far (a scene written live), whose last paragraph is a scene's and not the chapter's: it is not held to landing the hook. */
  endsChapter = true,
): Promise<string[]> {
  const flagged: FlaggedParagraph[] = [];
  // The last paragraph of every chapter but the one that ends the story must land the hook and stop; the ending's closing passage may look back.
  const lands = context.brief.chapter.number < context.brief.chapter.of;
  const sections = context.voice.telling?.sections ? sectionIndexes(paragraphs) : null;
  paragraphs.forEach((paragraph, index) => {
    // A mark (a scene break, a letter's date) is not prose: no stock phrase is looked for in it.
    if (index < from || parseMark(paragraph)) return;
    const closing = lands && endsChapter && index === paragraphs.length - 1;
    const hits = hitsIn(paragraph, closing);
    if (hits.length) flagged.push({ index, paragraph, before: paragraphs[index - 1] ?? null, after: paragraphs[index + 1] ?? null, hits, closing, ...(sections ? { section: sections[index] + 1 } : {}) });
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
      context.voice.telling ? rewriteTellingPrompt : rewritePrompt,
      { context, flagged },
    );
    if (!result.ok) return paragraphs;
    const polished = [...paragraphs];
    for (const { index, text } of result.output.rewrites) {
      const target = flagged.find((f) => f.index === index);
      const rewrite = typeset(text.trim());
      if (target && polished[index] === target.paragraph && acceptRewrite(target.paragraph, rewrite, target.closing)) polished[index] = rewrite;
    }
    return polished;
  } catch {
    return paragraphs;
  }
}
