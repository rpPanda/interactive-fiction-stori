// The director's mood for a story (plan/book-engine/g-art-and-vibe.md, G5): at story start, code picks one named variant from
// the plan's tone and the genre, and it moves only the variables the world's kit leaves open to the director, within the
// ranges the author set. Every variant passes checkKit as applied, so a mood can never break the floor, in the day or at
// night. The showrunner may pick again per act later; this is the pure function it will call. Server code reads the kit
// from the world's log (moodFor); the rest is pure.
import { sql } from "kysely";
import { isKit, kitOf, type Kit } from "@/lib/kit";
import { applyMood, fitToLock, MoodSchema, type Mood } from "@/lib/kit-mood";
import type { Db } from "@/src/db";
import { storedLook } from "@/src/plates/style";

/** A named variant: the variables it would move, and to what. It moves only those the kit leaves open. */
export interface MoodVariant {
  id: string;
  label: string;
  wish: Record<string, string | number>;
}

export const MOODS: readonly MoodVariant[] = [
  { id: "hush", label: "A hush: slower, softer", wish: { "motion.tempo": "slow", "motion.reveal": "fade", "paper.vignette": 0.6, "breaks.scene": "dots" } },
  { id: "lamplit", label: "Lamplit: shaded edges, quiet ornament", wish: { "paper.vignette": 0.9, "paper.texture": "vellum", "breaks.scene": "fleuron", "openings.headpiece": "ornament" } },
  { id: "brisk", label: "Brisk: quicker, plainer", wish: { "motion.tempo": "brisk", "motion.reveal": "rise", "paper.vignette": 0.15, "breaks.scene": "blank" } },
  { id: "ornate", label: "Ornate: fleurons and a dropped capital", wish: { "breaks.scene": "fleuron", "breaks.close": "fleuron", "openings.headpiece": "ornament", "openings.initial": "dropped" } },
  { id: "spare", label: "Spare: no ornament, bare paper", wish: { "breaks.scene": "blank", "openings.headpiece": "none", "paper.texture": "none", "paper.vignette": 0 } },
  { id: "weathered", label: "Weathered: foxed paper, ink that bleeds in", wish: { "paper.texture": "foxing", "paper.vignette": 0.45, "motion.reveal": "bleed" } },
  { id: "bright", label: "Bright: open paper, light marks", wish: { "paper.vignette": 0, "paper.texture": "wove", "motion.tempo": "measured", "motion.reveal": "rise", "breaks.scene": "asterism" } },
];

/** The variants each tone leans to, most first. */
const BY_TONE: Record<string, string[]> = {
  light: ["bright", "brisk", "ornate"],
  wry: ["ornate", "bright", "spare"],
  tense: ["brisk", "hush", "weathered"],
  dark: ["lamplit", "hush", "weathered"],
};

/** The variants each genre leans to, most first. A genre with no entry leans to none. */
const BY_GENRE: Record<string, string[]> = {
  mystery: ["lamplit", "hush", "weathered"],
  romance: ["ornate", "bright", "hush"],
};

const lean = (list: string[] | undefined, id: string) => {
  const at = list?.indexOf(id) ?? -1;
  return at < 0 ? 0 : 3 - Math.min(at, 2);
};

/** What a variant comes to for this kit: its wish, held to what the kit leaves open and to the ranges the author set, without what is already so. */
export function variantFor(kit: Kit, variant: MoodVariant): Mood {
  const set: Mood["set"] = {};
  for (const [path, wish] of Object.entries(variant.wish)) {
    const value = fitToLock(kit, path, wish);
    const current = path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], kit);
    if (value !== null && value !== current) set[path] = value;
  }
  return { id: variant.id, set };
}

/**
 * The mood for a story of this tone and genre in this kit, or null when the kit leaves the director nothing open that a
 * variant would move. The variant the tone and genre lean to most wins, ties going to the order of MOODS; each must move
 * something and pass checkKit as applied, so a variant that would break the floor is passed over for the next.
 */
export function pickMood(kit: Kit, { tone, genre }: { tone: string; genre?: string | null }): Mood | null {
  const ranked = MOODS.map((v, i) => ({ v, score: lean(BY_TONE[tone], v.id) + lean(genre ? BY_GENRE[genre] : undefined, v.id), i })).sort((a, b) => b.score - a.score || a.i - b.i);
  for (const { v } of ranked) {
    const mood = variantFor(kit, v);
    if (Object.keys(mood.set).length && applyMood(kit, mood) !== kit) return mood;
  }
  return null;
}

/**
 * The mood for a story about to begin on this world as it stood at `seq` (the pin the story takes), read from the kit its log
 * records unless a validated title experience supplies its frozen effective kit. A world with no kit of its own, or whose look cannot be read,
 * gives none: the story wears the house style.
 */
export async function moodFor(db: Db, worldId: string, seq: number | string | null, ctx: { tone: string; genre?: string | null }, effectiveKit?: Kit): Promise<Mood | null> {
  const stored = effectiveKit ? undefined : await storedLook(db, worldId, seq).catch(() => undefined);
  const kit = effectiveKit ?? kitOf(stored);
  return kit && isKit(kit) ? pickMood(kit, ctx) : null;
}

/** The mood a story picked when it began, read from its start (the only place its settings are set); null for a story begun without one. */
export async function storyMood(db: Db, storyId: string): Promise<Mood | null> {
  const start = await db
    .selectFrom("story_operation")
    .select(sql<unknown>`payload->'settings'->'mood'`.as("mood"))
    .where("story_id", "=", storyId)
    .orderBy("seq")
    .limit(1)
    .executeTakeFirst();
  const mood = MoodSchema.safeParse(start?.mood);
  return mood.success ? mood.data : null;
}
