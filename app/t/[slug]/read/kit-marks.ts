// What the reading page sets from a kit that is not style: the ornaments, a chapter's number in each of its forms, where
// a scene breaks, and the page's words. Fixed data and pure functions, so the page and its tests read one source. The
// ornaments are authored shapes of geometry (no model's markup ever reaches the page, plan G12); each stays under the byte
// size lib/kit-vocab.ts gives it.

import type { DOCUMENT_FORMS, Groups } from "@/lib/kit-vocab";
import { namedIn, numberWord } from "@/lib/reading-text";
import type { Paragraph, SectionForm, StoryView } from "@/lib/story";

export type Piece = { d: string; stroke?: true; mirror?: true; evenodd?: true };
export type OrnamentShape = { box: string; pieces: Piece[] };

/** An asterisk of three strokes, centred on a point. */
const asterisk = (cx: number, cy: number, r: number) => {
  const h = +(r * 0.866).toFixed(2);
  const v = +(r * 0.5).toFixed(2);
  return `M${cx} ${cy - r}V${cy + r}M${+(cx - h).toFixed(2)} ${cy - v}L${+(cx + h).toFixed(2)} ${cy + v}M${+(cx - h).toFixed(2)} ${cy + v}L${+(cx + h).toFixed(2)} ${cy - v}`;
};

/** A scalloped disc with a ring cut out of it: a seal, as points alternately far and near the centre. */
const scallops = (lobes: number, outer: number, inner: number) =>
  Array.from({ length: lobes * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / lobes - Math.PI / 2;
    return `${i ? "L" : "M"}${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
  }).join("") + "ZM12 5.6a6.4 6.4 0 1 0 0 12.8 6.4 6.4 0 1 0 0-12.8zM12 6.9a5.1 5.1 0 1 1 0 10.2 5.1 5.1 0 1 1 0-10.2z";

const LEAF = "M19.5 10C16.5 5.5 9.5 4.5 3.5 8 7.5 8.2 10 9.8 11.5 12.5 14.5 11 17 10.5 19.5 10z";

export type OrnamentName = "fleuron" | "asterism" | "dots" | "headpiece" | "manicule" | "seal" | "tab";

export const ORNAMENTS: Record<OrnamentName, OrnamentShape> = {
  fleuron: { box: "0 0 48 20", pieces: [{ d: "M24 5l4 5-4 5-4-5z" }, { d: LEAF }, { d: LEAF, mirror: true }] },
  asterism: { box: "0 0 32 28", pieces: [{ d: [asterisk(16, 6, 4.5), asterisk(7, 21, 4.5), asterisk(25, 21, 4.5)].join(""), stroke: true }] },
  dots: { box: "0 0 20 6", pieces: [{ d: "M1 3a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 3a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 3a2 2 0 1 0 4 0 2 2 0 1 0-4 0" }] },
  headpiece: { box: "0 0 120 16", pieces: [{ d: "M2 8H46M74 8H118", stroke: true }, { d: "M60 2l6 6-6 6-6-6z" }, { d: "M49 8l2.5-2.5L54 8l-2.5 2.5zM66 8l2.5-2.5L71 8l-2.5 2.5z" }] },
  manicule: {
    box: "0 0 40 16",
    pieces: [{ d: "M0 3h5v10H0z" }, { d: "M6 4 16 3.2C20 3 22 3.6 24 4.2L37.5 5.6C39 5.8 39 8 37.5 8.2L26 8.8C27.5 9.6 27.5 11 26 11.6 27 12.3 26.8 13.6 25.6 13.8L16 14 6 13z" }],
  },
  seal: { box: "0 0 24 24", pieces: [{ d: scallops(14, 11.5, 10.2), evenodd: true }] },
  tab: { box: "0 0 14 32", pieces: [{ d: "M0 0h9a5 5 0 0 1 5 5v22a5 5 0 0 1-5 5H0z" }] },
};

/** The bytes an ornament weighs as the page ships it: its box and every piece's path. */
export const ornamentBytes = (name: OrnamentName) =>
  new TextEncoder().encode(ORNAMENTS[name].box + ORNAMENTS[name].pieces.map((p) => p.d).join("")).length;

/** The ornament a chapter close, scene break or headpiece names, when it is one. */
export const markOrnament = (mark: string): OrnamentName | null => (mark === "fleuron" || mark === "asterism" || mark === "dots" ? mark : null);

// A chapter's number, in each of the kit's forms.

const ROMAN: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

export function roman(n: number) {
  let rest = Math.max(1, Math.floor(n));
  let out = "";
  for (const [value, glyph] of ROMAN) {
    while (rest >= value) {
      out += glyph;
      rest -= value;
    }
  }
  return out;
}

/** What a chapter's number says: `shown` is what the page sets, and `spoken` what a screen reader hears when they differ. */
export function chapterNumber(style: Groups["openings"]["number"], n: number, last: boolean) {
  const tail = last ? ", the last" : "";
  const spoken = `Chapter ${numberWord(n)}${tail}`;
  const shown =
    style === "word" ? spoken : style === "roman" ? `Chapter ${roman(n)}${tail}` : style === "arabic" ? `Chapter ${n}${tail}` : `${roman(n)}${tail}`;
  return { shown, spoken };
}

/**
 * Whether a scene begins at this paragraph: it is set in another place than the last one that named a place in this
 * chapter. The first paragraph of a chapter begins the chapter, not a scene.
 */
export function startsScene(lastPlace: string | undefined, place: string | undefined) {
  return Boolean(lastPlace && place && place !== lastPlace);
}

/** The page's running head, by the kit's choice. A chapter not yet set leaves the book's title. */
export function runningHead(kind: Groups["words"]["runningHead"], parts: { title: string; world: string | null; chapter: string | null }) {
  if (kind === "world") return parts.world ?? parts.title;
  if (kind === "chapter") return parts.chapter ?? parts.title;
  return parts.title;
}

/** The legend over the choices: the question, or the name of whom the story is with. */
export function legendOf(kind: Groups["choices"]["legend"], question: string, first: string | null) {
  return kind === "name" && first ? first : question;
}

/** The people the reader has met, by name, with their public part: those a paragraph names or the shown prose names. */
export function peopleMet(
  read: Paragraph[],
  view: Pick<StoryView, "people"> | null,
  cast: { name: string; part: string }[],
): { name: string; part: string }[] {
  const readText = read.map((b) => b.text).join("\n");
  const met = new Set([...read.flatMap((b) => b.meets ?? []), ...Object.keys(view?.people ?? {}).filter((n) => namedIn(readText, n))]);
  const parts = new Map([...cast.map((c) => [c.name, c.part] as const), ...Object.entries(view?.people ?? {})]);
  return [...met].filter((n) => parts.has(n)).map((name) => ({ name, part: parts.get(name)! }));
}

// Sections and forms (plan/reading-ui-upgrade.md, UI-9): a chapter told in sections has its paragraphs typed (lib/story.ts),
// and the page sets each section by its form.

/** A section's paragraphs, in the order shown: a run is the paragraphs of one section among those the reader has been given. */
export type Run = { section: number; items: Paragraph[] };

/** Contiguous paragraphs of one section. A paragraph with no section (a chapter with none) is a run of its own, whole. */
export function sectionRuns(paragraphs: Paragraph[]): Run[] {
  const runs: Run[] = [];
  for (const p of paragraphs) {
    const last = runs.at(-1);
    if (last && p.section !== undefined && last.section === p.section) last.items.push(p);
    else runs.push({ section: p.section ?? -1, items: [p] });
  }
  return runs;
}

/** The kit's document form a section's form is set in, or null for prose. Case notes are a case file; a document of the story is printed matter, a cutting. */
export const documentFormOf = (form: SectionForm): (typeof DOCUMENT_FORMS)[number] | null =>
  ({ prose: null, letter: "letter", diary: "diary", "case-notes": "caseFile", testimony: "testimony", document: "cutting" } as const)[form];

/** What a screen reader calls a section's form, so a reader can tell where a letter, or a statement, begins. */
export const SECTION_LABEL: Record<Exclude<SectionForm, "prose">, string> = {
  letter: "A letter",
  diary: "A diary entry",
  "case-notes": "Case notes",
  testimony: "A statement",
  document: "A document",
};

// Pictures (plan G9: how often pictures appear): a plate for a place the page has a picture of, by the kit's frequency.

/**
 * Whether a place's plate is set here. By place: the first time the reader arrives there. By chapter: once in each
 * chapter, for the first place with a plate. By part: once in each part of the book (a story of one part has one), for
 * the first place with a plate. Only plates that exist are ever set.
 */
export function platesHere(
  frequency: Groups["pictures"]["frequency"],
  at: { hasPlate: boolean; placeSeen: boolean; chapterPlated: boolean; partPlated: boolean },
) {
  if (!at.hasPlate) return false;
  return frequency === "place" ? !at.placeSeen : frequency === "chapter" ? !at.chapterPlated : !at.partPlated;
}

// Slots the page holds for what the plan will supply. Each renders only when the kit asks for it and the story gives it;
// what arrives is checked here, so nothing supplied wrongly breaks a page.

/** An epigraph for a chapter's head, from the brief or the plan: the words, and whom they are from. */
export type Epigraph = { text: string; from?: string };
/** A note in the frame narrator's voice (an editor's note), set at the foot of the chapter. */
export type Footnote = { mark: string; text: string };
/** What a chapter may carry beyond what a story view has today; nothing sends these yet. */
export type ChapterExtras = { epigraph?: Epigraph | null; notes?: Footnote[] };

const plain = (value: unknown, max: number) => (typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null);

/** The epigraph a chapter carries, if it is a well-formed one: words, and a source in a few words. */
export function epigraphOf(chapter: ChapterExtras): Epigraph | null {
  const text = plain(chapter.epigraph?.text, 400);
  return text ? { text, from: plain(chapter.epigraph?.from, 120) ?? undefined } : null;
}

/** The notes a chapter carries that are well-formed (a short mark and words), each mark once, in order. A chapter's notes that are not a list are none. */
export function notesOf(chapter: ChapterExtras): Footnote[] {
  if (!Array.isArray(chapter.notes)) return [];
  const seen = new Set<string>();
  return chapter.notes.flatMap((n) => {
    const mark = plain(n?.mark, 6);
    const text = plain(n?.text, 600);
    if (!mark || !text || seen.has(mark)) return [];
    seen.add(mark);
    return [{ mark, text }];
  });
}

// Who's who in the prose, and the part-end page (DESIGN.md, "Who's who" and "Interlude"): pure, so the page and its tests read one source.

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** How each person is named in the prose: their full name, and their surname when no one else of the cast shares it. */
export function nameForms(names: string[], everyone: string[]): { who: string; forms: string[] }[] {
  const last = (n: string) => n.split(" ").at(-1)!;
  return names.map((who) => ({ who, forms: [who, ...(last(who) !== who && last(who).length >= 3 && !everyone.some((o) => o !== who && last(o) === last(who)) ? [last(who)] : [])] }));
}

/**
 * A paragraph's text as runs, the first mention of each person asked for set apart as theirs (`seen` holds those already set apart in
 * this chapter, and is added to). A name is a whole word, never part of one; no run is ever left out or reworded.
 */
export function nameRuns(text: string, people: { who: string; forms: string[] }[], seen: Set<string>): { text: string; who?: string }[] {
  const forms = people.filter((p) => !seen.has(p.who)).flatMap((p) => p.forms.map((form) => ({ who: p.who, form }))).sort((a, b) => b.form.length - a.form.length);
  if (!forms.length) return [{ text }];
  const found = new RegExp(`(?<![\\p{L}])(${forms.map((f) => escaped(f.form)).join("|")})(?![\\p{L}])`, "gu");
  const runs: { text: string; who?: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(found)) {
    const who = forms.find((f) => f.form === m[1])!.who;
    if (seen.has(who)) continue;
    seen.add(who);
    if (m.index > at) runs.push({ text: text.slice(at, m.index) });
    runs.push({ text: m[1], who });
    at = m.index + m[1].length;
  }
  return at ? [...runs, ...(at < text.length ? [{ text: text.slice(at) }] : [])] : [{ text }];
}

/** The most lines of the story so far a part-end page holds: the latest turns, not the whole of it (the journal keeps that). */
export const RECAP_LINES = 4;

/** The story so far for a part-end page, from the reader's own choices: the told line of each turn taken before the last, which stands above it. No model, nothing but what the reader chose. */
export function recapOf(chapters: Pick<StoryView["chapters"][number], "chosen">[]): string[] {
  return chapters.slice(0, -1).flatMap((c) => (c.chosen ? [c.chosen.told] : [])).slice(-RECAP_LINES);
}

/** The honest stage of the wait between the acts, in plain words: no count, no percent, no time. Where the stage is not known, the page says what it always said. */
export function partEndWords(stage: "planning" | "writing" | undefined): string {
  return stage === "planning" ? "The next part is being planned." : stage === "writing" ? "The next part is being written." : "The next part is being set.";
}
