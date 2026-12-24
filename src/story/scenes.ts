// A chapter in scenes. Chapters of a story begun with the scene form (Settings.scenes) are split into up to three or four
// scenes of about 1,000 to 1,400 words, written one at a time and set apart by a scene break; choices still come only at
// the chapter's end. This file is the code half: how many scenes a chapter has, how its brief is divided among them, and
// how scenes are told apart in the stored paragraphs. It is a pure function of the chapter's brief and the genre's pacing,
// with no model and no storage, so the same state always gives the same scenes. The writer (telling/write.ts) writes from it.
//
// Scenes and sections (plan/book-engine/c-author-and-narrator.md, C2): the rule is that a section is a scene. A chapter told in
// sections (two or more) has one scene for each, in order, each written in its section's voice sheet and opened by the mark its
// section has (a heading naming the teller, a form's own marks, else the scene break), so a scene break and a section boundary
// are the same place on the page and everything that reads sections (claims, the grader, the reading page) reads scenes too. A
// chapter told in one piece has as many scenes as its events require, up to the pack's three or four; a chapter with a
// single section, which has nothing to break at, is written as it always was, in one call.
import type { Brief, SceneBrief } from "./brief";
import { markLine } from "./plan";
import type { Length } from "./terms";
import { midWords, type WordRange } from "./playbooks/words";
import type { Settings } from "./state";
import { parseMark } from "./telling/typeset";

/** About how long a scene runs, in words, which sets how many a chapter has. */
export const SCENE_WORDS = 1200;

/** The pacing a pack without chapterWords and scenes has: the upper end of a novel's chapter. */
export const DEFAULT_PACING = { chapterWords: { min: 3500, max: 4500 }, scenes: { min: 3, max: 4 } } as const;

interface Paced {
  pacing: Record<Length, { chapterWords?: { min: number; max: number }; scenes?: { min: number; max: number } }>;
}

/** Whether the story's chapters are written in scenes: a story begun with the scene form says so in its settings. */
export const inScenes = (settings: Pick<Settings, "scenes"> | null | undefined) => (settings?.scenes ?? 0) >= 1;

/** The words a chapter of a story in scenes has, from the genre's pacing for the story's length. */
export const chapterWords = (pack: Paced, length: Length = "short"): WordRange => pack.pacing[length].chapterWords ?? DEFAULT_PACING.chapterWords;

/** The fewest and most scenes a chapter has, from the genre's pacing for the story's length. */
export const sceneSpan = (pack: Paced, length: Length = "short") => pack.pacing[length].scenes ?? DEFAULT_PACING.scenes;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** The length- and pace-based scene target, before splitScenes caps it to the available events. */
export function sceneCount(pack: Paced, length: Length, range: WordRange, pace: Brief["pace"]): number {
  const { min, max } = sceneSpan(pack, length);
  return pace === "tighten" ? min : clamp(Math.round(midWords(range) / SCENE_WORDS), min, max);
}

/** Where each of `count` items goes among `parts` scenes, in order: evenly in runs (the later scenes, which carry the turn, taking the extra) or, with fewer items than scenes, spread from the first to the last. */
function placed(count: number, parts: number): number[] {
  if (count >= parts) {
    const base = Math.floor(count / parts);
    const extra = count % parts;
    return Array.from({ length: parts }, (_, i) => base + (i >= parts - extra ? 1 : 0)).flatMap((size, scene) => Array<number>(size).fill(scene));
  }
  return Array.from({ length: count }, (_, i) => (count === 1 ? 0 : Math.round((i * (parts - 1)) / (count - 1))));
}

const HONORIFIC = /^(?:Mr|Mrs|Miss|Ms|Dr|Sir|Lady|Lord)\.?$/;
const wordIn = (w: string, text: string) => new RegExp(`(?<![\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u").test(text);
/** Whether text names a person by one of their capitalised name words not shared with another cast member. */
const names = (person: string, text: string, cast: string[]) =>
  person.split(/\s+/).some(
    (word) =>
      /^\p{Lu}/u.test(word) &&
      !HONORIFIC.test(word) &&
      !cast.some((other) => other !== person && other.split(/\s+/).some((name) => name.toLowerCase() === word.toLowerCase())) &&
      wordIn(word, text),
  );

/**
 * The scenes of a chapter's brief, in order; none for a chapter with a single section. Without sections, fewer than two
 * events means a single-call chapter; otherwise scenes are capped at one per turn (or one per must item when there is no
 * through-line), so each advances something. With sections, the planned section count fixes the scene count. The must,
 * should and may items go in order, as do turns, and people come on in the first scene whose items name them (those no item
 * names, in the first). The chapter's words are divided evenly among scenes. The hook belongs only to the last scene.
 */
export function splitScenes(brief: Brief, pack: Paced, length: Length = "short"): SceneBrief[] {
  const range = brief.wordRange ?? { min: brief.targetWords, max: brief.targetWords };
  const sections = brief.sections ?? [];
  if (sections.length === 1) return [];
  const turns = brief.protagonist?.turns ?? [];
  const events = turns.length || brief.must.length;
  if (!sections.length && events < 2) return [];
  const count = sections.length || Math.min(sceneCount(pack, length, range, brief.pace), events);
  const fallbackTurnAt = placed(turns.length, count);
  const turnAt = turns.map((_, turn) => {
    if (sections.length) {
      const must = brief.items?.findIndex((item) => item.kind === "beat" && item.index === turn) ?? -1;
      const section = must < 0 ? -1 : sections.findIndex((candidate) => candidate.covers.includes(must));
      if (section >= 0) return section;
    }
    return fallbackTurnAt[turn];
  });
  const at = placed(brief.must.length, count);
  const scenes: { section?: number; must: number[]; should: number[]; may: number[] }[] = sections.length
    ? sections.map((s, i) => ({ section: i + 1, must: s.covers.filter((c) => c < brief.must.length), should: [], may: [] }))
    : Array.from({ length: count }, (_, i) => ({ must: at.flatMap((scene, item) => (scene === i ? [item] : [])), should: [], may: [] }));
  // Callbacks, bonds, colour: each in the scene its place in the list gives it.
  for (const [key, list] of [["should", brief.should], ["may", brief.may]] as const) {
    placed(list.length, count).forEach((scene, i) => scenes[scene][key].push(i));
  }
  const [hero, ...others] = brief.present;
  const wordsEach = { min: Math.round(range.min / count), max: Math.round(range.max / count) };
  // Who is on stage: the hero throughout, a section's witness from its first scene, the rest from the first scene that names them.
  const arrival = new Map<string, number>();
  const witnesses = new Map(sections.flatMap((s, i) => (s.howTheyKnow === "witnessed" && s.knower ? [[i + 1, s.knower] as const] : [])));
  others.forEach((person) => {
    const named = scenes.findIndex((scene, sceneIndex) =>
      [
        ...scene.must.map((i) => brief.must[i]),
        ...scene.should.map((i) => brief.should[i]),
        ...scene.may.map((i) => brief.may[i]),
        ...turns.filter((_, turn) => turnAt[turn] === sceneIndex).map((turn) => turn.event),
      ].some((text) => names(person, text, brief.present)),
    );
    const witness = scenes.findIndex((scene) => scene.section !== undefined && witnesses.get(scene.section) === person);
    const first = [named, witness].filter((n) => n >= 0);
    arrival.set(person, first.length ? Math.min(...first) : 0);
  });
  return scenes.map((scene, i) => ({
    number: i + 1,
    ...(scene.section ? { section: scene.section } : {}),
    present: [hero, ...others.filter((p) => arrival.get(p)! <= i)],
    ...(brief.protagonist ? { turns: turns.filter((_, turn) => turnAt[turn] === i) } : {}),
    must: scene.must,
    should: scene.should,
    may: scene.may,
    wordRange: i === count - 1 ? { min: range.min - wordsEach.min * (count - 1), max: range.max - wordsEach.max * (count - 1) } : wordsEach,
  }));
}

/** The lines code sets before a scene, which the writer never writes: its section's heading where it has one, else a scene break; the first scene is set after nothing, or after its section's heading. */
export function openingLines(brief: Brief, number: number): string[] {
  const section = brief.sections?.[(brief.scenes?.[number - 1]?.section ?? 0) - 1];
  const own = section ? markLine(section.mark) : null;
  const heading = own?.startsWith("@heading") ? own : null;
  return number === 1 ? (heading ? [heading] : []) : [heading ?? "@break"];
}

/**
 * Where each scene of a stored chapter begins, as the index of its first paragraph. The writer keeps them beside the paragraphs
 * (story_chapter.scene_starts, set in the one fenced write that stores the text), so that where a scene begins is code's and
 * never read from the writer's text, whose headings and marks are its own. A chapter stored before they were kept has none: its
 * scenes begin where the scene breaks that code set are (the writer's own are never stored), the first at the start.
 */
export function sceneStartsOf(paragraphs: string[], kept: unknown): number[] {
  if (!paragraphs.length) return [];
  if (Array.isArray(kept) && kept.length && kept.every((n, i) => Number.isInteger(n) && n < paragraphs.length && (i === 0 ? n === 0 : n > kept[i - 1]))) return kept as number[];
  const isBreak = (p: string | undefined) => p !== undefined && parseMark(p)?.mark === "break";
  return [0, ...paragraphs.flatMap((p, i) => (i > 0 && isBreak(p) && !isBreak(paragraphs[i - 1]) ? [i] : []))];
}

/** The scenes the starts make of the paragraphs: every paragraph is in one, in order, so what is joined again is what was split. */
export const scenesByStarts = (paragraphs: string[], starts: number[]): string[][] => starts.map((from, i) => paragraphs.slice(from, starts[i + 1] ?? paragraphs.length));

/** The words of stored paragraphs, the marks not counted. */
export const wordsOf = (paragraphs: string[]) => paragraphs.filter((p) => !parseMark(p)).join(" ").split(/\s+/).filter(Boolean).length;

/** A scene cut off with this share of its least words or more is taken as whole: the grader allows a chapter this much under its range. */
const WHOLE_SHARE = 0.75;

/**
 * How many of a brief's scenes the stored paragraphs hold whole. The last one stored is whole once it has most of the words a scene
 * has: a writer cut off before that resumes it, and one cut off after it goes on to the next, since text once stored is never changed.
 */
export function scenesWhole(brief: Brief, paragraphs: string[], starts: number[]): number {
  const held = scenesByStarts(paragraphs, starts);
  const scenes = brief.scenes!;
  const last = Math.min(held.length, scenes.length);
  if (!last) return 0;
  return wordsOf(held[last - 1]) >= scenes[last - 1].wordRange.min * WHOLE_SHARE ? last : last - 1;
}
