// The prose bench's comparison of a chapter written in one call and a chapter written scene by scene (src/story/scenes.ts).
// SPECS AND CHECKS ONLY: nothing here calls a model. The writers `terra-long` and `terra-scenes` (run.ts) are registered to be
// run by name (`npm run bench -- --writers terra-long,terra-scenes`), on the same scenes, briefs and model, so that the only
// difference between their chapters is how they were written. Both are given the new chapter length of the genre's pacing.
//
// What the run is measured on, beside the blind judge's brief, voice and craft marks:
// - coherence across scenes: the judge is asked of each chapter whether a later scene contradicts or forgets an earlier one,
//   repeats its business, or changes how a person speaks (the verdict's `coherence` question below);
// - length hit: the chapter's words against the pack's range, and each scene's against its own (`sceneChecks`);
// - repetition between scenes: a run of words, or an opening, that two scenes share (`sceneChecks`), which the scene writer is
//   at risk of because each call sees the scenes before it only as text;
// - first words and whole chapter time and cost, which the scene writer should win and lose respectively: the first scene is
//   about a quarter of the chapter, and the cache holds the prompt's start from one scene's call to the next.
// The scene writer is chosen over the single call only if its coherence and repetition are no worse and it hits the range more often.
import type { Brief } from "@/src/story/brief";
import { getPack } from "@/src/packs";
import { chapterWords, splitScenes } from "@/src/story/scenes";
import type { SceneId } from "./fixtures";

/** The scenes of the bench the comparison runs on: not the last chapter, whose closing passage a scene split treats as its own. */
export const SCENE_BENCH_SCENES: SceneId[] = ["client", "roylott", "bar-of-gold", "walk"];

/** What stands between two scenes in the text of a bench chapter, so that its scenes can be told apart again. */
export const SCENE_MARK = "⁂";

const mystery = () => getPack("genre", "mystery", 1)!;

/** A bench scene's brief at the length of a chapter in scenes, with the scenes of its split when asked. */
export function longBrief(brief: Brief, withScenes: boolean): Brief {
  const range = chapterWords(mystery(), "short");
  const long: Brief = { ...brief, targetWords: Math.round((range.min + range.max) / 2), wordRange: range };
  return withScenes ? { ...long, scenes: splitScenes(long, mystery(), "short") } : long;
}

/** A chapter of the bench as the scenes it is made of: its text split at the marks the run puts between them. */
export const scenesOfText = (text: string) => text.split(new RegExp(`\\n\\s*${SCENE_MARK}\\s*\\n`)).map((s) => s.trim()).filter(Boolean);

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}'’-]+/gu) ?? [];
const grams = (text: string, size: number) => {
  const w = words(text);
  return new Set(Array.from({ length: Math.max(0, w.length - size + 1) }, (_, i) => w.slice(i, i + size).join(" ")));
};

/** The words of a run of this many that two scenes may share before it counts as repeating: a name and a place go in a row of three or four, a phrase or an image does not. */
export const REPEAT_RUN = 6;

export interface SceneChecks {
  scenes: number;
  words: number;
  /** The chapter is within the pack's range. */
  inRange: boolean;
  /** Each scene's words, and whether each is within its own range, from the brief's split. */
  perScene: { words: number; inRange: boolean }[];
  /** Runs of REPEAT_RUN words that more than one scene has, as the first scene to have each and the later: the writer's repetition between calls. */
  repeats: { run: string; scenes: number[] }[];
  /** Scenes that open on the same first three words as an earlier one. */
  sameOpening: number[];
}

/** The checks of a chapter written in scenes, against the brief it was written from (with `scenes`), by the scenes of its text. Pure: the run's report reads them beside the judge's marks. */
export function sceneChecks(text: string, brief: Brief): SceneChecks {
  const parts = scenesOfText(text);
  const range = brief.wordRange!;
  const counts = parts.map((p) => words(p).length);
  const total = counts.reduce((n, c) => n + c, 0);
  const seen = new Map<string, number[]>();
  parts.forEach((p, i) => {
    for (const gram of grams(p, REPEAT_RUN)) seen.set(gram, [...(seen.get(gram) ?? []), i + 1]);
  });
  const openings = parts.map((p) => words(p).slice(0, 3).join(" "));
  return {
    scenes: parts.length,
    words: total,
    inRange: total >= range.min && total <= range.max,
    perScene: counts.map((n, i) => {
      const own = brief.scenes?.[i]?.wordRange;
      return { words: n, inRange: own ? n >= own.min && n <= own.max : false };
    }),
    repeats: [...seen].flatMap(([run, at]) => (at.length > 1 ? [{ run, scenes: at }] : [])),
    sameOpening: openings.flatMap((o, i) => (o && openings.indexOf(o) < i ? [i + 1] : [])),
  };
}

/** The questions the blind judge answers of each chapter besides the bench's own marks, so that the two writers' chapters are read for what the scene writer risks. */
export const SCENE_JUDGE_QUESTIONS = [
  { id: "coherence", ask: "Does any later part of the chapter contradict, forget or needlessly retell an earlier part, or change how a person speaks or what they know?" },
  { id: "seams", ask: "Where the chapter changes place or time, does it begin cleanly in the new one, or does it recap, hang on the last part, or start from nothing?" },
  { id: "pace", ask: "Is the chapter's length earned, with each part moving the story on, or does it pad to fill the length?" },
] as const;
