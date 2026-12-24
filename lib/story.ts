// What the reading page reads: a story as the engine hands it over, agreed with the S1
// session. Whole paragraphs only; nothing the protagonist could not know. The synthetic
// samples in lib/reading.ts are compiled to this shape by compile() below, so real
// chapters can take their place without the page changing.

import { parseMark, sectionIndexes } from "@/src/story/telling/typeset";
import { namedIn, numberWord } from "./reading-text";

/**
 * What a stored paragraph is when a chapter is told in sections or forms (src/story/telling/typeset.ts): prose, a heading
 * naming the teller, a date, a salutation or a signature (the parts of a letter, a diary or a statement), or a scene break.
 * A chapter written before marks has none of this: every paragraph is prose, and carries no kind.
 */
export type ParagraphKind = "prose" | "heading" | "date" | "salutation" | "signature" | "break";

/** The forms a section is set in (src/story/plan-telling.ts). */
export const SECTION_FORMS = ["prose", "letter", "diary", "case-notes", "testimony", "document"] as const;
export type SectionForm = (typeof SECTION_FORMS)[number];

/** A section of a chapter as the page sets it: its form, and the teller its heading names (null where it names none). */
export type SectionView = { form: SectionForm; teller: string | null };

export type InlineRun = { text: string; emphasis?: "italic" };

export type Paragraph = {
  id: string;
  text: string; // {name} is the reader's full name, {first} the first word of it; for a mark, its words (a break has none)
  place?: string; // the first paragraph set in a place carries its plate
  plate?: string; // a live paragraph that names a place; it can carry that place's plate, and it opens no passage
  learns?: string; // a fact the protagonist now knows
  meets?: string[]; // people met, by name
  /** Set, with `section`, only in a chapter told in sections or forms: what this paragraph is. */
  kind?: ParagraphKind;
  /** The section of the chapter it belongs to, counted from 0; a scene break, a heading or a letter's date opens the next. */
  section?: number;
  /** Typed inline formatting, parsed from stored prose so the page never displays Markdown markers. */
  inline?: InlineRun[];
};

export type ChapterView = {
  number: number;
  title: string; // known before the prose, from the brief
  last: boolean; // the engine has made this the final chapter
  paragraphs: Paragraph[]; // whole paragraphs written so far, in order
  complete: boolean; // the writer has finished: no more paragraphs, and choices (or the ending) are final
  /** For each section a chapter told in sections or forms has, how it is set; absent in a chapter that has none. */
  sections?: SectionView[];
  /** The part of a longer book this chapter belongs to, from 1; absent in a story of one part. */
  part?: number;
  /** The part's name, as the reader sees it on its title page. Never what the part is for: that is the plan's own. */
  partTitle?: string;
  /** How many parts the book has. */
  parts?: number;
  /** For a chapter that opens a part: the address of the headpiece picture drawn for the place the part opens in, when the kit's headpiece is a picture and it has been drawn. The page sets it in the title page's headpiece slot; it is decorative. */
  headpiece?: string;
  /** This is the last chapter of its part, and the story goes on into the next. */
  endsPart?: true;
  choices: { id: string; label: string }[]; // empty on the last chapter; a moment of the story, never a stated risk
  chosen: { id: string; told: string } | null;
};

// Every ending closes the story; the tone is never shown as a verdict, only felt in the prose.
export type EndingTone = "hopeful" | "bittersweet" | "dark";

export type EndingView = {
  tone: EndingTone;
  line: string; // how it came out, in one sentence
  epilogue: Paragraph[];
  sections?: SectionView[]; // as in a chapter, for an epilogue that has marks
};

/**
 * Where a story waits at an act break (a longer story planned act by act): the stage it is in, and when the stage began (an ISO time), so a page can say
 * in words what the wait is and how long it has been. "planning": the next act is being planned; "writing": it is planned, and its opening chapter is being
 * written. Absent (or null) once the opening is ready, and for a story that has no act breaks.
 */
export type ActBreak = { stage: "planning" | "writing"; since: string };

function inlineRuns(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  let plain = "";
  const addPlain = () => {
    const clean = plain.replaceAll("*", "");
    if (clean) runs.push({ text: clean });
    plain = "";
  };
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== "*" || text[start - 1] === "*" || text[start + 1] === "*" || /\s/.test(text[start + 1] ?? "")) {
      plain += text[start];
      continue;
    }
    const end = text.indexOf("*", start + 1);
    if (end <= start + 1 || text[end - 1] === "*" || text[end + 1] === "*" || /\s/.test(text[end - 1] ?? "")) {
      plain += text[start];
      continue;
    }
    addPlain();
    runs.push({ text: text.slice(start + 1, end), emphasis: "italic" });
    start = end;
  }
  addPlain();
  return runs;
}

function withInline<T extends Paragraph>(paragraph: T): T {
  if (!paragraph.text.includes("*") || /^\s*\*\s+\*\s+\*\s*$/u.test(paragraph.text)) return paragraph;
  const inline = inlineRuns(paragraph.text);
  return { ...paragraph, text: inline.map((run) => run.text).join(""), inline };
}

export type StoryView = {
  target: number; // the length the reader chose, in chapters; a target, not a count
  chapters: ChapterView[];
  ending: EndingView | null;
  people: Record<string, string>; // name to public part
  /** Each person met, by name, to what the protagonist knows of them from the chapters before this one, as short lines in story order. */
  peopleKnown?: Record<string, string[]>;
  /** For each of those lines, the chapter whose words it is: person, then line, to the chapter's number. */
  peopleKnownIn?: Record<string, Record<string, number>>;
  /** Between the acts: the reader has chosen at an act break and the next part is not in the book yet. Which stage it is at, and since when (ISO); null or absent when there is no act break to wait at. */
  actBreak?: ActBreak | null;
  /** The one picture the part-end page sets under the recap, the first of: the next part's headpiece, a cameo of someone central to the act, the place's plate; absent where none is drawn. */
  interludeArt?: string | null;
};

/**
 * Paragraphs as the page sets them, from paragraphs stored as the engine stores them (telling/typeset.ts): a paragraph
 * with a mark becomes a paragraph of that kind, with the mark's words, and every paragraph of a chapter told in sections
 * or forms carries its kind and the section it belongs to. `forms` holds each section's form where the brief says;
 * a section it does not cover is a letter if it holds a salutation or a signature, and prose otherwise. A section's teller
 * is the name its heading shows, never anything else (a brief may name whom the page does not). A mark with no words has
 * nothing to set, but a scene break. Paragraphs with no marks, in a chapter with no sections of another form, are returned
 * as they came, whole, and no sections: what every chapter written before marks reads as. Used for the engine's stories
 * and the samples alike, so a sample with marks takes the same path.
 */
export function typeParagraphs<T extends Paragraph>(items: T[], forms: (SectionForm | undefined)[] = []): { paragraphs: T[]; sections?: SectionView[] } {
  const stored = items.map((p) => p.text);
  const marks = stored.map(parseMark);
  if (!marks.some(Boolean) && forms.every((f) => f === undefined || f === "prose")) return { paragraphs: items.map(withInline) };
  const index = sectionIndexes(stored);
  const paragraphs = items.flatMap((p, i): T[] => {
    const m = marks[i];
    if (m && m.mark !== "break" && !m.text) return [];
    return [withInline({ ...p, text: m ? m.text : p.text, kind: m ? m.mark : "prose", section: index[i] })];
  });
  const count = (index.at(-1) ?? 0) + 1;
  const sections = Array.from({ length: count }, (_, i): SectionView => {
    const mine = paragraphs.filter((p) => p.section === i);
    const letter = mine.some((p) => p.kind === "salutation" || p.kind === "signature");
    return { form: forms[i] ?? (letter ? "letter" : "prose"), teller: mine.find((p) => p.kind === "heading")?.text ?? null };
  });
  return { paragraphs, sections };
}

// The synthetic sample: a small graph of chapters, walked by the reader's choices.

export type SampleParagraph = Paragraph & {
  learnsOf?: string; // the person the fact it `learns` is about
  after?: string[]; // set only if every one of these choices was made
  unless?: string[]; // left out if any of these choices was made
};

export type SampleChoice = {
  id: string;
  label: string;
  told: string; // the choice, once made, as one line of the story
  next: string; // the next chapter's id
};

export type SampleChapter = {
  title: string;
  paragraphs: SampleParagraph[];
  choices?: SampleChoice[];
  // A last chapter names its ending, or picks one by an earlier choice. Plain data, so a
  // story can be handed from the server to the page.
  ending?: string | { ifMade: string; then: string; otherwise: string };
};

export type SampleStory = {
  slug: string;
  target: number;
  /** The parts of a longer sample, by the chapters of the walk (the first chapter walked is 1). */
  parts?: PartSpan[];
  start: string;
  chapters: Record<string, SampleChapter>;
  endings: Record<string, EndingView>;
  people: Record<string, string>;
};

function keep(p: SampleParagraph, made: string[]) {
  if (p.after && !p.after.every((c) => made.includes(c))) return false;
  if (p.unless && p.unless.some((c) => made.includes(c))) return false;
  return true;
}

function strip({ id, text, place, learns, meets }: SampleParagraph): Paragraph {
  return { id, text, place, learns, meets };
}

/**
 * The story as far as the reader's choices have taken it. The walk stops at the first
 * choice that is not on offer, and only the choices actually walked shape the prose and
 * the ending; anything after that is ignored.
 */
export function compile(story: SampleStory, made: string[]): StoryView {
  const chapters: ChapterView[] = [];
  const walked: string[] = [];
  const kept: SampleParagraph[][] = [];
  let ending: EndingView | null = null;
  let id: string | undefined = story.start;

  for (let i = 0; id; i++) {
    const c: SampleChapter | undefined = story.chapters[id];
    if (!c) break;
    const choice: SampleChoice | null = c.choices?.find((x) => x.id === made[i]) ?? null;
    const here = c.paragraphs.filter((p) => keep(p, walked));
    kept.push(here);
    const typed = typeParagraphs(here.map(strip));
    chapters.push({
      number: i + 1,
      title: c.title,
      last: Boolean(c.ending),
      ...partFields(story.parts, i + 1),
      paragraphs: typed.paragraphs,
      ...(typed.sections ? { sections: typed.sections } : {}),
      complete: true,
      choices: (c.choices ?? []).map(({ id, label }) => ({ id, label })),
      chosen: choice ? { id: choice.id, told: choice.told } : null,
    });
    if (c.ending) {
      const which =
        typeof c.ending === "string" ? c.ending : walked.includes(c.ending.ifMade) ? c.ending.then : c.ending.otherwise;
      const e = story.endings[which];
      if (e) {
        const epilogue = typeParagraphs(e.epilogue);
        ending = epilogue.sections ? { ...e, epilogue: epilogue.paragraphs, sections: epilogue.sections } : e;
      }
    }
    if (choice) walked.push(choice.id);
    id = choice?.next;
  }

  // What the protagonist knows of each person met, from the chapters before the one being read.
  const before = kept.slice(0, -1).flatMap((paragraphs, i) => paragraphs.map((p) => ({ p, chapter: i + 1 })));
  const text = before.map(({ p }) => p.text).join("\n");
  const met = (name: string) => before.some(({ p }) => p.meets?.includes(name)) || namedIn(text, name);
  const peopleKnown: Record<string, string[]> = {};
  const peopleKnownIn: Record<string, Record<string, number>> = {};
  for (const { p, chapter } of before) {
    if (!p.learns || !p.learnsOf || !met(p.learnsOf)) continue;
    const lines = (peopleKnown[p.learnsOf] ??= []);
    if (lines.includes(p.learns)) continue;
    lines.push(p.learns);
    (peopleKnownIn[p.learnsOf] ??= {})[p.learns] = chapter;
  }
  return { target: story.target, chapters, ending, people: story.people, peopleKnown, peopleKnownIn };
}

/** The parts of a longer book as the reader may know them: each one's name and the chapters it spans. What a part is for stays in the plan. */
export type PartSpan = { title: string; from: number; to: number };

/** The part a chapter belongs to, as the page and the journal read it; nothing for a story of one part. */
export function partFields(parts: PartSpan[] | undefined, number: number): Pick<ChapterView, "part" | "partTitle" | "parts" | "endsPart"> {
  const index = parts?.findIndex((p) => number >= p.from && number <= p.to) ?? -1;
  if (!parts || index < 0) return {};
  return { part: index + 1, partTitle: parts[index].title, parts: parts.length, ...(number === parts[index].to && index < parts.length - 1 ? { endsPart: true as const } : {}) };
}

/** A chapter opens its part, and so a title page: the first chapter of the book, or one whose part is not the one before it. A story of one part has none. */
export const opensPart = (chapters: ChapterView[], i: number) => chapters[i]?.partTitle !== undefined && (i === 0 || chapters[i].part !== chapters[i - 1].part);

/** Where a chapter stands in a longer book, as the journal says it: "Part two of four, chapter six". A story of one part says only the chapter. */
export function whereLine(chapter: Pick<ChapterView, "number" | "part" | "parts">) {
  const chapterWords = `chapter ${numberWord(chapter.number)}`;
  if (!chapter.part || !chapter.parts) return chapterWords;
  return `part ${numberWord(chapter.part)} of ${numberWord(chapter.parts)}, ${chapterWords}`;
}

/**
 * The paragraph the page lands on when it opens: the one the reader last had in view (`at`, kept with the edition), if it
 * is one they have been given in this chapter; else the last paragraph revealed; else none, and the page lands on the
 * chapter's heading.
 */
export function landingOf(given: Paragraph[], at: string | undefined): string | undefined {
  return (at && given.some((p) => p.id === at) ? at : given.at(-1)?.id) ?? undefined;
}

const PASSAGE_WORDS = 70;

/**
 * Where each passage ends, as a count of paragraphs. A passage closes once it holds about
 * seventy words; a new place, a new section and the epilogue always open a new one. Boundaries depend only
 * on what comes before them, so they hold still while the rest of the chapter streams in.
 * The last, short passage counts only once the chapter is wholly set.
 */
export function passageEnds(paras: Paragraph[], set: number, epilogueAt: number, allSet: boolean) {
  const ends: number[] = [];
  let start = 0;
  let words = 0;
  for (let i = 0; i < set; i++) {
    const section = paras[i].section;
    // A new place, a new section (another teller, a scene break, a letter's date) and the epilogue each begin a passage.
    if (i > start && (paras[i].place || i === epilogueAt || (section !== undefined && section !== paras[i - 1].section))) {
      ends.push(i);
      start = i;
      words = 0;
    }
    words += paras[i].kind === "break" ? 0 : paras[i].text.split(/\s+/).length;
    if (words >= PASSAGE_WORDS) {
      ends.push(i + 1);
      start = i + 1;
      words = 0;
    }
  }
  if (allSet && start < set) ends.push(set);
  return ends;
}
