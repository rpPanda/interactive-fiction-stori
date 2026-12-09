// Numbers about a chapter's prose, in code: how much is dialogue, how long the sentences run, how far narration goes
// without a line of speech, how the chapter opens. They feed soft warnings in the grader (grade.ts) and the report
// over saved stories (scripts/prose-stats.ts). Nothing here fails a chapter: a book's own voice sets the bands.

export interface ProseStats {
  words: number;
  /** Words inside quotation marks, as a percentage of all words. */
  dialoguePct: number;
  sentenceMean: number;
  sentenceSd: number;
  /** The longest stretch of words with no quoted speech in it. */
  longestNoDialogue: number;
  opening: "scene" | "stamp";
  timeSkips: number;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a: number[]) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
const round = (x: number, places = 1) => Math.round(x * 10 ** places) / 10 ** places;

const TIME_SKIP =
  /\b(?:hours? later|days? later|weeks? later|months? later|the (?:next|following) (?:morning|day|evening)|time passed|days passed|weeks passed)\b/gi;

export const timeSkipsIn = (text: string) => (text.match(TIME_SKIP) ?? []).length;

/** Each word is dialogue or narration: a quote opens at an opening mark, and a paragraph that does not open with one closes an unclosed quote. */
export function speechSplit(paragraphs: string[]): { dialogue: number; narration: number; longestNoDialogue: number } {
  let inQuote = false;
  let dialogue = 0;
  let narration = 0;
  let run = 0;
  let longest = 0;
  for (const paragraph of paragraphs) {
    if (inQuote && !paragraph.startsWith("\u201c")) inQuote = false;
    for (const token of paragraph.match(/\u201c|\u201d|[^\s\u201c\u201d]+/g) ?? []) {
      if (token === "\u201c") inQuote = true;
      else if (token === "\u201d") inQuote = false;
      else if (inQuote) {
        dialogue++;
        run = 0;
      } else {
        narration++;
        run++;
        longest = Math.max(longest, run);
      }
    }
  }
  return { dialogue, narration, longestNoDialogue: longest };
}

const ABBREVIATIONS = /\b(Mr|Mrs|Dr|St|Ms|Messrs|Capt|Col|Rev|Sir)\./g;

export function sentenceLengths(paragraphs: string[]): number[] {
  return paragraphs
    .join(" ")
    .replace(ABBREVIATIONS, "$1")
    .split(/(?<=[.!?][\u201d\u2019]?)\s+/)
    .map(wordCount)
    .filter((n) => n > 0);
}

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const DAYS = "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday";
const HOURS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve";
const TIME_WORD = `o['\u2019]clock|(?:a )?quarter (?:to|past)|half[- ]past|morning|evening|afternoon|night|noon|midnight|dawn|dusk|daybreak|sunrise|sunset|${DAYS}|${MONTHS}|\\d{1,2}(?::\\d\\d)?\\s?(?:a\\.?m|p\\.?m)`;
/** A first sentence that stamps a time (or a date) before anything happens: "At nine o'clock on Monday morning…", "The clock struck nine…", "It was a wet evening in March". */
const STAMP = new RegExp(
  `^(?:(?:At|By|On|In|Towards?|Around|About|Early|Late|Just after|Shortly after|Shortly before)\\b[^,.;]{0,60}?\\b(?:${TIME_WORD})\\b|At (?:${HOURS})\\b|(?:The )?(?:\\w+ ){0,4}clock\\b|It was\\b[^,.;]{0,50}?\\b(?:${TIME_WORD})\\b|(?:The )?(?:next|following|same) (?:morning|day|evening|afternoon)\\b|(?:${DAYS})(?: morning| evening| afternoon| night)?\\b)`,
  "i",
);

/** How a chapter opens: "stamp" when its first sentence announces the time before anything happens, else "scene". */
export function openingType(paragraphs: string[]): "scene" | "stamp" {
  const first = (paragraphs[0] ?? "").trim().replace(ABBREVIATIONS, "$1");
  const sentence = first.split(/(?<=[.!?])\s+/)[0] ?? "";
  return STAMP.test(sentence) ? "stamp" : "scene";
}

export function proseStats(paragraphs: string[]): ProseStats {
  const words = wordCount(paragraphs.join(" "));
  const { dialogue, narration, longestNoDialogue } = speechSplit(paragraphs);
  const sentences = sentenceLengths(paragraphs);
  return {
    words,
    dialoguePct: round((100 * dialogue) / Math.max(1, dialogue + narration)),
    sentenceMean: round(mean(sentences)),
    sentenceSd: round(sd(sentences)),
    longestNoDialogue,
    opening: openingType(paragraphs),
    timeSkips: timeSkipsIn(paragraphs.join("\n")),
  };
}

/** What the prose is held to: a playbook's defaults, replaced where the world's own voice says otherwise (cadence.ts). */
export interface ProseTargets {
  /** Share of words in dialogue, in percent. */
  dialogue: readonly [number, number];
  sentenceMean: readonly [number, number];
  /** Narration may run this long without a line of speech. */
  noDialogueCap: number;
}

export interface ProseContext {
  /** Chapter 1 may orient the reader before the scene begins. */
  chapter: number;
  /** A story told in time jumps names its gaps on purpose. */
  allowTimeSkips: boolean;
}

/** Soft warnings: things a reader of the book's own kind would notice. They never fail a chapter. */
export function proseWarnings(stats: ProseStats, targets: ProseTargets, context: ProseContext): string[] {
  const out: string[] = [];
  const [dlgLow, dlgHigh] = targets.dialogue;
  if (stats.dialoguePct < dlgLow) out.push(`dialogue is ${stats.dialoguePct}% of the words, under the ${dlgLow}% this world's voice runs to`);
  if (stats.dialoguePct > dlgHigh) out.push(`dialogue is ${stats.dialoguePct}% of the words, over the ${dlgHigh}% this world's voice runs to`);
  const [lenLow, lenHigh] = targets.sentenceMean;
  if (stats.sentenceMean < lenLow || stats.sentenceMean > lenHigh) out.push(`sentences average ${stats.sentenceMean} words, outside ${lenLow} to ${lenHigh}`);
  if (stats.sentenceSd < 5) out.push(`sentence length hardly varies (spread ${stats.sentenceSd} words)`);
  if (stats.longestNoDialogue > targets.noDialogueCap) out.push(`${stats.longestNoDialogue} words without a line of speech, over the ${targets.noDialogueCap} this world's voice allows`);
  if (stats.opening === "stamp" && context.chapter > 1) out.push("the chapter opens on a time stamp, not inside the scene");
  if (stats.timeSkips && !context.allowTimeSkips) out.push(`${stats.timeSkips} time-skip phrase${stats.timeSkips > 1 ? "s" : ""} ("days later", "the next morning")`);
  return out;
}
