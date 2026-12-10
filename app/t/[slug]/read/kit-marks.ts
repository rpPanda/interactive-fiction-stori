// What the reading page sets from a kit that is not style: the ornaments, a chapter's number in each of its forms, where
// a scene breaks, and the page's words. Fixed data and pure functions, so the page and its tests read one source. The
// ornaments are authored shapes of geometry (no model's markup ever reaches the page, plan G12); each stays under the byte
// size lib/kit-vocab.ts gives it.

import type { Groups } from "@/lib/kit-vocab";
import { namedIn, numberWord } from "@/lib/reading-text";
import type { Paragraph, StoryView } from "@/lib/story";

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

// Slots the page holds for what the plan will supply. Each renders only when the kit asks for it and the story gives it.

/** An epigraph for a chapter's head, from the brief or the plan: the words, and whom they are from. */
export type Epigraph = { text: string; from?: string };
/** A note in the frame narrator's voice (an editor's note), set at the foot of the chapter. */
export type Footnote = { mark: string; text: string };
/** What a chapter may carry beyond what a story view has today; nothing sends these yet. */
export type ChapterExtras = { epigraph?: Epigraph | null; notes?: Footnote[] };
