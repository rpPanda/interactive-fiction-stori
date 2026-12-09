// A world's cadence: how much of its book is speech, how long its sentences run, how far its narration goes without
// a line of talk, and one passage of 500 to 1,000 words that shows all three (the prose anchor). All of it is worked out
// in code from the book's own paragraphs, once, when the world is built; the writer is told to match the cadence and
// the share of dialogue, never the passage's events. The numbers become the soft bands the grader holds a chapter to.
import { sentenceLengths, speechSplit, type ProseTargets } from "./prose-stats";
import { typeset } from "./typeset";

export interface Cadence {
  /** Percent of the book's words that are inside quotation marks, held between 25 and 65. */
  dialogue: number;
  /** Words in a sentence, speech included. */
  sentenceMean: number;
  /** Words the narration may run without a line of speech: what three chapters in four of the book's own voice stay under. */
  noDialogueCap: number;
}

export interface BookParagraph {
  address: string;
  text: string;
  /** Paragraphs of one division (a chapter, a story) are consecutive; an anchor never crosses two. */
  division: string;
}

export const ANCHOR_WORDS = { min: 500, max: 1000 } as const;
/** The cap on narration without speech stays inside what a chapter of this length can hold, and above a scene's breath. */
const CAP_BOUNDS = { min: 300, max: 900 } as const;
/** Chapters are about this long, so the book is read in slices of this length to see what a chapter of its own voice does. */
const SLICE_WORDS = 1_700;
/** A book's longest stretch without speech, slice by slice, is set at this share of its slices: a chapter in its voice usually stays under it. */
const CAP_PERCENTILE = 0.75;
/** A chapter that is nearly all speech reads as a script, so the dialogue share is held to what narrated fiction bears. */
const DIALOGUE_BOUNDS = { min: 25, max: 65 } as const;

const round = (x: number, to: number) => Math.round(x / to) * to;
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** For each chapter-length slice of a division, the longest stretch of its words without speech. */
function longestRuns(divisions: string[][]): number[] {
  const out: number[] = [];
  for (const paragraphs of divisions) {
    let slice: string[] = [];
    let words = 0;
    const close = () => {
      if (words >= SLICE_WORDS / 2) out.push(speechSplit(slice).longestNoDialogue);
      slice = [];
      words = 0;
    };
    for (const paragraph of paragraphs) {
      slice.push(paragraph);
      words += wordCount(paragraph);
      if (words >= SLICE_WORDS) close();
    }
    close();
  }
  return out;
}

/** The book's cadence, from its paragraphs in reading order; null when it has too little speech or text to tell. */
export function cadenceOf(book: BookParagraph[]): Cadence | null {
  const divisions = new Map<string, string[]>();
  for (const p of book) divisions.set(p.division, [...(divisions.get(p.division) ?? []), typeset(p.text)]);
  const all = [...divisions.values()];
  const { dialogue, narration } = speechSplit(all.flat());
  if (dialogue + narration < 5_000 || dialogue < 100) return null;
  const sentences = sentenceLengths(all.flat());
  const runs = longestRuns(all).sort((a, b) => a - b);
  const cap = runs[Math.min(runs.length - 1, Math.floor(runs.length * CAP_PERCENTILE))] ?? 0;
  return {
    dialogue: clamp(Math.round((100 * dialogue) / (dialogue + narration)), DIALOGUE_BOUNDS.min, DIALOGUE_BOUNDS.max),
    sentenceMean: Math.round((sentences.reduce((a, b) => a + b, 0) / sentences.length) * 10) / 10,
    noDialogueCap: clamp(round(cap, 50), CAP_BOUNDS.min, CAP_BOUNDS.max),
  };
}

/** The world's voice line for its cadence. The numbers in it are read back by parseCadence. */
export function cadenceText(c: Cadence): string {
  return `Cadence of the book: about ${c.dialogue}% of its words are speech; its sentences average ${c.sentenceMean} words; its narration runs up to about ${c.noDialogueCap} words without a line of speech. Match this cadence and this share of dialogue, not the events of the passage.`;
}

const CADENCE_LINE = /about (\d+)% of its words are speech; its sentences average ([\d.]+) words; its narration runs up to about (\d+) words/;

export function parseCadence(text: string): Cadence | null {
  const m = CADENCE_LINE.exec(text);
  return m ? { dialogue: Number(m[1]), sentenceMean: Number(m[2]), noDialogueCap: Number(m[3]) } : null;
}

/**
 * The bands a chapter is held to: the playbook's, or, where the world has a cadence, a band around the book's own
 * numbers (a narrator who runs long, as some books do by design, is not held to a global cap).
 */
export function targetsFor(playbook: ProseTargets, cadence: Cadence | null): ProseTargets {
  if (!cadence) return playbook;
  return {
    dialogue: [Math.max(10, cadence.dialogue - 15), Math.min(80, cadence.dialogue + 15)],
    sentenceMean: [Math.max(6, Math.floor(cadence.sentenceMean * 0.6)), Math.ceil(cadence.sentenceMean * 1.4)],
    noDialogueCap: Math.max(playbook.noDialogueCap, cadence.noDialogueCap),
  };
}

/**
 * The passage that shows the book's cadence best: consecutive paragraphs of one division, 500 to 1,000 words, whose
 * share of speech and sentence length sit closest to the whole book's and that have speech in them. The earliest wins a tie.
 */
export function pickAnchor(book: BookParagraph[], cadence: Cadence): { addresses: string[]; words: number } | null {
  let best: { score: number; start: number; end: number; words: number } | null = null;
  for (let start = 0; start < book.length; start++) {
    let words = 0;
    for (let end = start; end < book.length && book[end].division === book[start].division; end++) {
      words += wordCount(book[end].text);
      if (words > ANCHOR_WORDS.max) break;
      if (words < ANCHOR_WORDS.min) continue;
      const paragraphs = book.slice(start, end + 1).map((p) => typeset(p.text));
      const { dialogue, narration } = speechSplit(paragraphs);
      if (!dialogue) break;
      const sentences = sentenceLengths(paragraphs);
      const mean = sentences.reduce((a, b) => a + b, 0) / sentences.length;
      const score = Math.abs((100 * dialogue) / (dialogue + narration) - cadence.dialogue) / 10 + Math.abs(mean - cadence.sentenceMean) / 3;
      if (!best || score < best.score) best = { score, start, end, words };
      break;
    }
  }
  return best ? { addresses: book.slice(best.start, best.end + 1).map((p) => p.address), words: best.words } : null;
}
