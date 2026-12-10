// What each kit variable is called and does, in the words the kit editor shows an author and the drafting prompt shows a
// model: one source, so the two never describe a variable differently. Client-safe (lib/ only). The vocabulary itself is
// lib/kit-vocab.ts and lib/kit.ts; adding a variable there fails tests/kit-author.test.ts until it is described here.

import { VARIABLES, type Variable } from "@/lib/kit";
import { GROUP_LABELS, type Groups } from "@/lib/kit-vocab";

export type GroupKey = keyof Groups;
export const GROUP_ORDER = Object.keys(GROUP_LABELS) as GroupKey[];

/** A variable as an author reads it: its name, a one-line effect, and a name for each closed value. */
export type Info = { label: string; effect: string; values?: Record<string, string> };

export const VARIABLE_INFO: Record<string, Info> = {
  "heading.tracking": { label: "Heading letter spacing", effect: "Opens up or tightens the letters of every heading." },
  "body.size": { label: "Text size", effect: "How large the running text is before a reader changes it." },
  "body.leading": { label: "Line spacing", effect: "The air between lines of running text." },
  "body.measure": { label: "Line length", effect: "How wide the column of text is, in letters." },

  "paper.texture": {
    label: "Paper texture",
    effect: "The grain printed into the page behind the text.",
    values: { none: "Plain", laid: "Laid", wove: "Wove", vellum: "Vellum", "fog-grain": "Fog grain", foxing: "Foxing" },
  },
  "paper.vignette": { label: "Page edge shading", effect: "How much the edges of the page darken, like a well-handled leaf." },
  "paper.margin": { label: "Side margins", effect: "How much room the page leaves either side of the column, against today's page." },

  "type.justify": { label: "Alignment", effect: "Ragged lines, or an even right edge with hyphenation.", values: { ragged: "Ragged", justified: "Justified" } },
  "type.paragraph": { label: "Paragraphs", effect: "Set apart by space, or by an indent on the first line.", values: { spaced: "Spaced", indented: "Indented" } },
  "type.firstLine": {
    label: "First line of a chapter",
    effect: "How a chapter's first words are set.",
    values: { plain: "Plain", "small-caps": "Small capitals", "spaced-capitals": "Spaced capitals" },
  },
  "type.headingCase": { label: "Heading case", effect: "Headings as typed, in small capitals, or in capitals.", values: { "as-set": "As set", "small-caps": "Small capitals", capitals: "Capitals" } },
  "type.headingAlign": { label: "Heading alignment", effect: "Headings at the left of the column, or centred.", values: { left: "Left", centre: "Centre" } },
  "type.figures": { label: "Figures", effect: "Numerals that sit in the line (old-style) or stand at capital height (lining).", values: { oldstyle: "Old-style", lining: "Lining" } },

  "openings.number": {
    label: "Chapter number",
    effect: "How a chapter's number is written at its head.",
    values: { word: "Word (Chapter Two)", roman: "Roman (II)", arabic: "Arabic (2)", ornamental: "Ornamental numerals" },
  },
  "openings.initial": {
    label: "Initial letter",
    effect: "The first letter of a chapter: left alone, raised, dropped into the text, or a drawn letter.",
    values: { none: "None", raised: "Raised cap", dropped: "Dropped cap", picture: "Drawn initial" },
  },
  "openings.initialLines": { label: "Dropped cap depth", effect: "How many lines a dropped cap spans." },
  "openings.epigraph": {
    label: "Epigraph",
    effect: "A line set under the chapter heading: none, from the source book, or written in the world's voice.",
    values: { none: "None", source: "From the book", invented: "In the world's voice" },
  },
  "openings.headpiece": {
    label: "Headpiece",
    effect: "What sits above a chapter's heading.",
    values: { none: "None", rule: "A rule", ornament: "An ornament", picture: "A drawn picture" },
  },

  "breaks.scene": {
    label: "Scene break",
    effect: "The mark between scenes inside a chapter.",
    values: { blank: "Blank line", asterism: "Asterism", dots: "Three dots", fleuron: "Fleuron" },
  },
  "breaks.close": {
    label: "Chapter close (beyond the three)",
    effect: "An ornament that closes a chapter in place of the look's own close; the look's own when left at its own.",
    values: { base: "The look's own", fleuron: "Fleuron", asterism: "Asterism", dots: "Three dots" },
  },
  "breaks.sections": {
    label: "Change of teller",
    effect: "How a change of narrator shows inside a chapter.",
    values: { heading: "A small heading", scene: "A scene break", rule: "A rule" },
  },
  "marks.close": {
    label: "Chapter close",
    effect: "How a chapter ends on the page.",
    values: { "double-rule": "Thick and thin rule", oval: "An oval", rule: "A rule" },
  },

  "choices.mark": {
    label: "Choice mark",
    effect: "What sits beside each choice, besides the look's own mark when left at its own.",
    values: { base: "The look's own", manicule: "Manicule", seal: "Seal", numbered: "Numbers", tab: "Index tab" },
  },
  "choices.legend": {
    label: "Question above the choices",
    effect: "Asked as a question, or as the protagonist's name.",
    values: { question: "A question", name: "The protagonist's name" },
  },
  "choices.told": { label: "The line after a choice", effect: "How the one line that tells what was chosen is set.", values: { italic: "Italic", roman: "Roman" } },
  "marks.choice": {
    label: "Choice style",
    effect: "How a choice is set off from the others.",
    values: { ledger: "Numbered block", cameo: "Cut oval", rule: "Rules only" },
  },

  "documents.tint": { label: "Document paper", effect: "The tint of a letter's or a cutting's paper against the page.", values: { none: "The page's own", warm: "Warm", cool: "Cool", grey: "Grey" } },
  "documents.rule": { label: "Document rules", effect: "The rule that frames a document.", values: { none: "None", hair: "Hairline", double: "Double" } },
  "documents.letter": { label: "Letter", effect: "How a letter is set: its date, salutation and signature.", values: { plain: "Plain", set: "Set", boxed: "Boxed" } },
  "documents.diary": { label: "Diary", effect: "How a diary entry is set.", values: { plain: "Plain", set: "Set", boxed: "Boxed" } },
  "documents.telegram": { label: "Telegram", effect: "How a telegram is set.", values: { plain: "Plain", set: "Set", boxed: "Boxed" } },
  "documents.testimony": { label: "Testimony", effect: "How a statement taken down is set.", values: { plain: "Plain", set: "Set", boxed: "Boxed" } },
  "documents.cutting": { label: "Newspaper cutting", effect: "How a cutting is set.", values: { plain: "Plain", set: "Set", boxed: "Boxed" } },
  "documents.caseFile": { label: "Case file", effect: "How a case file's notes are set.", values: { plain: "Plain", set: "Set", boxed: "Boxed" } },

  "motion.arrival": {
    label: "Arrival",
    effect: "How the page comes in when a book opens. Under reduced motion every one becomes a plain fade, or nothing.",
    values: { flood: "Band flood", wash: "Ink wash", fade: "Fade from paper", none: "None" },
  },
  "motion.reveal": {
    label: "Passage reveal",
    effect: "How a new passage arrives. Under reduced motion every one becomes a plain fade.",
    values: { rise: "Rise", fade: "Fade", bleed: "Ink bleed" },
  },
  "motion.tempo": { label: "Tempo", effect: "How fast the arrival and the reveal run, always inside the longest the page allows.", values: { slow: "Slow", measured: "Measured", brisk: "Brisk" } },

  "marks.plateFrame": { label: "Picture frame", effect: "A ruled frame round each picture, or none.", values: { ruled: "Ruled frame", bare: "No frame" } },
  "plate.blend": { label: "How a picture meets the page", effect: "Printed into the paper so it shows through, or shown as drawn.", values: { multiply: "Printed into the page", normal: "As drawn" } },
  "pictures.frequency": {
    label: "How often pictures appear",
    effect: "A picture for each new place, each part of the book, or each chapter, within the spending caps.",
    values: { place: "Per place", part: "Per part", chapter: "Per chapter" },
  },
  "pictures.cover": { label: "Cover treatment", effect: "A book's cover inside the book: the place picture, framed, or type alone.", values: { plate: "Picture", framed: "Framed picture", type: "Type only" } },

  "words.journal": { label: "The journal's name", effect: "What the side panel of notes is called, in one to a few plain words." },
  "words.continue": { label: "The Continue control", effect: "What the button that turns the page says." },
  "words.end": { label: "The end line", effect: "What closes the book." },
  "words.runningHead": { label: "Running head", effect: "What the line at the top of the page names.", values: { title: "The title", world: "The world", chapter: "The chapter" } },

  "marginalia.footnotes": { label: "Footnotes", effect: "An editor's notes in the frame narrator's voice, on or off.", values: { off: "Off", on: "On" } },
  "marginalia.whosWho": { label: "Who's who", effect: "Where the people of the story are described: in the journal, or in the margin on wide screens.", values: { journal: "In the journal", margin: "In the margin" } },
};

const humanize = (value: string) => value.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/** A value as an author reads it. */
export const valueLabel = (path: string, value: string | number): string =>
  typeof value === "number" ? String(value) : (VARIABLE_INFO[path]?.values?.[value] ?? humanize(value));

/** The variables of one group, in the order of the plan's table. */
export const variablesOf = (group: GroupKey): Variable[] => VARIABLES.filter((v) => v.group === group);

/** A variable's open range or list, in words: "from slow to brisk", "0 to 0.6". */
export function openWords(path: string, open: readonly (string | number)[]): string {
  return open.map((v) => valueLabel(path, v)).join(open.length === 2 && typeof open[0] === "number" ? " to " : ", ");
}
