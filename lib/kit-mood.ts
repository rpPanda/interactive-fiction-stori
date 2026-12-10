// A story's mood (plan/book-engine/g-art-and-vibe.md, G5): the variables a kit leaves open to the director, moved for one
// story, within the author's ranges. A mood is data (a few variable paths and their values), kept in the story's settings;
// the reading page applies it through the same variables and attributes as the kit. applyMood trusts nothing it is given:
// it moves only variables the worn kit leaves open, only to values within the open list or range, and only if the result
// still passes checkKit (the day inks, the night inks, the floor), else the kit is worn as it is. The reader's comfort
// (night, text size, reduced motion) is not a kit variable, so no mood can touch it. Pure.

import { z } from "zod";
import { checkKit, directorMay, isKit, lockOf, type Kit } from "./kit";
import type { Look } from "./look";

export const MOOD_ENTRIES_MAX = 12;

export const MoodSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a mood's id, such as hush"),
  /** The variables the director moved, by path ("motion.tempo"), and what it moved each to. */
  set: z
    .record(z.string().max(40), z.union([z.string().max(60), z.number()]))
    .refine((set) => Object.keys(set).length <= MOOD_ENTRIES_MAX, `at most ${MOOD_ENTRIES_MAX} variables`),
});
export type Mood = z.infer<typeof MoodSchema>;

/** A copy of the kit with one variable set, by its dotted path. Does not check the value. */
export function setVariable(kit: Kit, path: string, value: string | number): Kit {
  const next = structuredClone(kit) as unknown as Record<string, unknown>;
  const keys = path.split(".");
  const last = keys.pop()!;
  let at = next;
  for (const key of keys) at = at[key] as Record<string, unknown>;
  at[last] = value;
  return next as unknown as Kit;
}

/** What a wished-for value comes to under a lock: a number is held to the open range, a word must be on the open list. Null when the lock is fixed or the value is not open. */
export function fitToLock(kit: Kit, path: string, value: string | number): string | number | null {
  const lock = lockOf(kit, path);
  if (lock === "fixed") return null;
  const open: readonly (string | number)[] = lock.open;
  const fitted = typeof value === "number" && typeof open[0] === "number" ? Math.min(Math.max(value, open[0]), open[1] as number) : value;
  return directorMay(kit, path, fitted) ? fitted : null;
}

/**
 * The kit as a story's mood sets it: only the variables the kit leaves open, only within the open range or list, and only if
 * the result passes checkKit for the day and the night. A look that is not a kit has nothing open. Returns the very kit
 * when the mood changes nothing or would break the floor.
 */
export function applyMood<T extends Look | Kit>(look: T, mood: Mood | null | undefined): T {
  if (!mood || !isKit(look)) return look;
  let next: Kit = look;
  for (const [path, value] of Object.entries(mood.set)) {
    if (directorMay(look, path, value)) next = setVariable(next, path, value);
  }
  return next !== look && checkKit(next).problems.length === 0 ? (next as T) : look;
}
