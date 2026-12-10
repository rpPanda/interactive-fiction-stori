// The vibe brief an author gives the kit drafter (plan/book-engine/g-art-and-vibe.md, G10): a few free words, four dials
// and, once there is somewhere to upload them, reference images by key. A leaf module (zod only) so the world's log, the
// drafting prompt and the author's form can all read it. The words are the author's and untrusted: the log's reducer
// scans them (checkText) and the prompt sends them as data (asData). Nothing here reaches the page.

import { z } from "zod";

export const VIBE_TEXT_MAX = 600;
export const VIBE_ERA_MAX = 60;
export const VIBE_REFERENCES_MAX = 4;

/** An R2 object key: the object is stored elsewhere (no upload pipeline yet); only its key is kept. */
const REFERENCE_KEY = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,119}$/;

/**
 * The four dials, each five steps from -2 to 2 (0 is the middle, and a dial left out is no preference). The first word of
 * each pair is the low end.
 */
export const DIALS = {
  warmth: { low: "warm", high: "cold", label: "Warm to cold" },
  ornament: { low: "plain", high: "ornate", label: "Plain to ornate" },
  density: { low: "airy", high: "dense", label: "Airy to dense" },
  light: { low: "light", high: "dark", label: "Light to dark" },
} as const;
export type Dial = keyof typeof DIALS;
export const DIAL_KEYS = Object.keys(DIALS) as Dial[];

const step = z.number().int().min(-2).max(2);

export const VibeBrief = z.strictObject({
  text: z.string().trim().max(VIBE_TEXT_MAX, `Keep the description under ${VIBE_TEXT_MAX} characters.`),
  dials: z.strictObject({ warmth: step.optional(), ornament: step.optional(), density: step.optional(), light: step.optional() }),
  /** A short period or place the pages should feel of ("1890s London"), when the author wants to say it in their own words. */
  era: z.string().trim().max(VIBE_ERA_MAX, `Keep the era under ${VIBE_ERA_MAX} characters.`).optional(),
  references: z.array(z.string().regex(REFERENCE_KEY, "an object key such as brief/fog.jpg").refine((k) => !k.includes(".."), "no ..")).max(VIBE_REFERENCES_MAX).default([]),
});
export type VibeBrief = z.infer<typeof VibeBrief>;

const STEP_WORDS = ["very {low}", "{low}", "neither", "{high}", "very {high}"] as const;

/** One dial's setting in words, for the drafting prompt and the author's form: "very warm", "neither", "cold". */
export function dialWords(dial: Dial, value: number): string {
  const { low, high } = DIALS[dial];
  return STEP_WORDS[value + 2].replace("{low}", low).replace("{high}", high);
}

/** The dials the author set, as "warm to cold: cold" lines. */
export function dialLines(brief: Pick<VibeBrief, "dials">): string[] {
  return DIAL_KEYS.flatMap((d) => (brief.dials[d] === undefined ? [] : [`${DIALS[d].label}: ${dialWords(d, brief.dials[d])}`]));
}

/** Whether a brief says anything at all. */
export const briefIsEmpty = (brief: VibeBrief): boolean => !brief.text && !brief.era && DIAL_KEYS.every((d) => brief.dials[d] === undefined) && !brief.references.length;

/**
 * A brief from a form's fields: `text`, `era`, and one field for each dial holding -2 to 2 or nothing. The references are
 * those the world already holds, since the form has no way to add one yet. A field that is not a whole step is left out.
 */
export function briefFromForm(get: (name: string) => unknown, references: string[] = []): VibeBrief {
  const dials: Record<string, number> = {};
  for (const d of DIAL_KEYS) {
    const raw = String(get(d) ?? "").trim();
    if (/^-?\d$/.test(raw)) dials[d] = Number(raw);
  }
  const era = String(get("era") ?? "").trim();
  return VibeBrief.parse({ text: String(get("text") ?? ""), dials, ...(era ? { era } : {}), references });
}
