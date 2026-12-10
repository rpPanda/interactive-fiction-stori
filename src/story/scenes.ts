// A chapter in scenes. Chapters of a story begun with the scene form (Settings.scenes) are three or four scenes of about
// 1,000 to 1,400 words, written one at a time and set apart by a scene break; choices still come only at the chapter's
// end. This file is the code half: how many scenes a chapter has, how its brief is divided among them, and how scenes
// are told apart in the stored paragraphs. It is a pure function of the chapter's brief and the genre's pacing, with no
// model and no storage, so the same state always gives the same scenes. The writer (telling/write.ts) writes from it.
//
// Scenes and sections (plan/book-engine/c-author-and-narrator.md, C2): a scene boundary is the page's scene break and a
// section boundary is a change of teller, form or author, and a section never ends inside a scene. Every section has at
// least one scene, a scene is written in the voice sheet of the one section it is in, and a section with more than one
// scene is set with scene breaks between them. A chapter has as many scenes as its sections if they are more than the pack's.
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

/** How many scenes a chapter has: its length over a scene's, within the pack's span, the least where the pace is to tighten, and never fewer than its sections. */
export function sceneCount(pack: Paced, length: Length, range: WordRange, pace: Brief["pace"], sections: number): number {
  const { min, max } = sceneSpan(pack, length);
  const wanted = pace === "tighten" ? min : clamp(Math.round(midWords(range) / SCENE_WORDS), min, max);
  return Math.max(wanted, sections);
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
/** Whether the text names the person: by a capitalised word of their name that the others of the cast do not share with the protagonist. */
const names = (person: string, text: string) => person.split(/\s+/).some((w) => /^\p{Lu}/u.test(w) && !HONORIFIC.test(w) && wordIn(w, text));

/** Scene counts among sections: one each, the rest to the section with most to land per scene, the earlier first. */
function scenesPerSection(landing: number[], count: number): number[] {
  const given = landing.map(() => 1);
  for (let extra = count - landing.length; extra > 0; extra--) {
    let best = 0;
    landing.forEach((n, i) => {
      if (n / given[i] > landing[best] / given[best]) best = i;
    });
    given[best]++;
  }
  return given;
}

/**
 * The scenes of a chapter's brief, in order. The must items go in runs to the scenes (an opening outcome to the first and the
 * closing passage to the last), the should and may items likewise, and the cast: the people on stage grow as scenes bring them
 * on, each in the first scene whose items name them (those no item names, in the first), the protagonist or hero in all. With
 * sections, each section's items go to its own scenes. The chapter's words are divided evenly among the scenes. The hook, and
 * the end of the chapter, belong to the last scene alone.
 */
export function splitScenes(brief: Brief, pack: Paced, length: Length = "short"): SceneBrief[] {
  const range = brief.wordRange ?? { min: brief.targetWords, max: brief.targetWords };
  const sections = brief.sections ?? [];
  const count = sceneCount(pack, length, range, brief.pace, sections.length);
  const groups = sections.length
    ? sections.map((s) => s.covers.filter((c) => c < brief.must.length))
    : [brief.must.map((_, i) => i)];
  const per = scenesPerSection(groups.map((g) => g.length), count);
  const scenes: { section?: number; must: number[]; should: number[]; may: number[] }[] = [];
  groups.forEach((covers, g) => {
    const at = placed(covers.length, per[g]);
    for (let s = 0; s < per[g]; s++) scenes.push({ ...(sections.length ? { section: g + 1 } : {}), must: covers.filter((_, i) => at[i] === s), should: [], may: [] });
  });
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
    const named = scenes.findIndex((scene) => [...scene.must.map((i) => brief.must[i]), ...scene.should.map((i) => brief.should[i]), ...scene.may.map((i) => brief.may[i])].some((t) => names(person, t)));
    const witness = scenes.findIndex((scene) => scene.section !== undefined && witnesses.get(scene.section) === person);
    const first = [named, witness].filter((n) => n >= 0);
    arrival.set(person, first.length ? Math.min(...first) : 0);
  });
  return scenes.map((scene, i) => ({
    number: i + 1,
    ...(scene.section ? { section: scene.section } : {}),
    present: [hero, ...others.filter((p) => arrival.get(p)! <= i)],
    must: scene.must,
    should: scene.should,
    may: scene.may,
    wordRange: i === count - 1 ? { min: range.min - wordsEach.min * (count - 1), max: range.max - wordsEach.max * (count - 1) } : wordsEach,
  }));
}

/** The lines code sets before a scene, which the writer never writes: the section's own heading where one opens, else a scene break. The first scene is set after nothing, or after its section's heading. */
export function openingLines(brief: Brief, number: number): string[] {
  const scene = brief.scenes?.[number - 1];
  const section = scene?.section ? brief.sections?.[scene.section - 1] : undefined;
  const opens = number === 1 || brief.scenes![number - 2].section !== scene?.section;
  const own = opens && section ? markLine(section.mark) : null;
  if (number === 1) return own?.startsWith("@heading") ? [own] : [];
  return [own?.startsWith("@heading") ? own : "@break"];
}

const isBoundary = (p: string) => {
  const mark = parseMark(p)?.mark;
  return mark === "break" || mark === "heading";
};

/** Stored paragraphs as the scenes they make: a scene break or a heading opens the next one, unless it follows another. */
export function storedScenes(paragraphs: string[]): string[][] {
  const scenes: string[][] = [];
  paragraphs.forEach((p, i) => {
    if (!scenes.length || (isBoundary(p) && i > 0 && !isBoundary(paragraphs[i - 1]))) scenes.push([]);
    scenes.at(-1)!.push(p);
  });
  return scenes;
}

/** The words of stored paragraphs, the marks not counted. */
export const wordsOf = (paragraphs: string[]) => paragraphs.filter((p) => !parseMark(p)).join(" ").split(/\s+/).filter(Boolean).length;

/** A scene cut off with this share of its least words or more is taken as whole: the grader allows a chapter this much under its range. */
const WHOLE_SHARE = 0.75;

/**
 * How many of a brief's scenes the stored paragraphs hold whole. The last one stored is whole once it has most of the words a scene
 * has: a writer cut off before that resumes it, and one cut off after it goes on to the next, since text once stored is never changed.
 */
export function scenesWhole(brief: Brief, paragraphs: string[]): number {
  const held = storedScenes(paragraphs);
  const scenes = brief.scenes!;
  const last = Math.min(held.length, scenes.length);
  if (!last) return 0;
  return wordsOf(held[last - 1]) >= scenes[last - 1].wordRange.min * WHOLE_SHARE ? last : last - 1;
}
