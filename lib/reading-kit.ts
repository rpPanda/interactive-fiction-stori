// What the reader's comfort does to a kit (plan/reading-ui-upgrade.md, UI-4): the night page and three text sizes. The
// reader's choice always wins over the kit, within the readability floor, so both are computed here from the kit and held
// to the floor: a kit's own night variant is checked by checkKit; a kit without one gets a computed one that passes the
// same floor; a text size moves the body's size, leading and measure together and stays inside the look's bounds. Pure.

import type { CSSProperties } from "react";
import type { Kit } from "./kit";
import { groupsOf } from "./kit-style";
import type { DOCUMENT_FORMS } from "./kit-vocab";
import { CONTRAST_PAIRS, contrast, LookSchema, MIN_CONTRAST, type Look } from "./look";

type Colors = Look["colors"];
type Night = { colors: Colors; blend: Look["plate"]["blend"] };

type Rgb = [number, number, number];
const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
/** `from`, moved `share` of the way to `to`. */
const toward = (from: string, to: string, share: number) => {
  const end = toRgb(to);
  return toHex(toRgb(from).map((c, i) => c + (end[i] - c) * share) as Rgb);
};

const passes = (c: Colors) => CONTRAST_PAIRS.every((p) => contrast(c[p.fg], c[p.bg]) >= MIN_CONTRAST);

/** What a page wears at night when nothing better can be drawn from the day inks: warm paper-black and bone ink. */
export const NEUTRAL_NIGHT: Colors = { ground: "#15130f", leaf: "#201d18", ink: "#efe9dc", ink2: "#bdb4a3", hair: "#3b362d" };

/**
 * A night page drawn from the day inks, for a kit that has none of its own: the day ink, deepened, becomes the ground,
 * and the day ground, softened, becomes the ink. A day page that is already dark stays as it is. The result passes the
 * same ink floor as the day inks, and where the sums cannot reach it, it is the neutral night page.
 */
export function nightColors(day: Colors): Colors {
  if (contrast(day.ground, "#000000") < 4) return day;
  const ground = toward(day.ink, "#000000", 0.3);
  const ink = toward(day.ground, ground, 0.06);
  const leaf = toward(ground, ink, 0.07);
  const hair = toward(ground, ink, 0.2);
  let ink2 = toward(ink, ground, 0.3);
  for (let i = 0; i < 6 && !passes({ ground, leaf, ink, ink2, hair }); i++) ink2 = toward(ink2, ink, 0.4);
  const night = { ground, leaf, ink, ink2, hair };
  return passes(night) ? night : NEUTRAL_NIGHT;
}

/**
 * The kit's night page: its own variant, or the computed one. A plate is never multiplied onto a dark page, so a
 * computed night lays it as it is; the page dims it (read.module.css).
 */
export function nightOf(look: Look | Kit): Night {
  return "night" in look && look.night ? look.night : { colors: nightColors(look.colors), blend: "normal" };
}

/** The night inks as the page's `--night-*` variables, for every look: the kit's own, or computed. */
export function nightStyle(look: Look | Kit): CSSProperties {
  const { colors, blend } = nightOf(look);
  return {
    "--night-ground": colors.ground,
    "--night-leaf": colors.leaf,
    "--night-ink": colors.ink,
    "--night-ink-2": colors.ink2,
    "--night-rule": colors.ink,
    "--night-hair": colors.hair,
    "--night-plate-blend": blend,
  } as CSSProperties;
}

// Text size: three steps from the look's own, which is the middle one. The column is fixed (38rem), so a larger size
// takes a shorter measure and a little less leading; a smaller size, a little more leading.

export const TEXT_STEPS = ["small", "standard", "large"] as const;
export type TextStep = (typeof TEXT_STEPS)[number];

/** The reading column, in rem, as read.module.css sets it. */
export const COLUMN_REM = 38;

const SIZE_STEP: Record<TextStep, number> = { small: -0.125, standard: 0, large: 0.1875 };
const LEADING_STEP: Record<TextStep, number> = { small: 0.03, standard: 0, large: -0.03 };

const bounds = LookSchema.shape.body.shape;
const within = (schema: { minValue: number | null; maxValue: number | null }, n: number) => Math.min(schema.maxValue ?? n, Math.max(schema.minValue ?? n, n));

/** The body's size (rem), leading and measure (em) at a step: always inside the floor the look's own are held to. */
export function textStep(body: Look["body"], step: TextStep): Look["body"] {
  const size = within(bounds.size, Math.round((body.size + SIZE_STEP[step]) * 10_000) / 10_000);
  const leading = within(bounds.leading, Math.round((body.leading + LEADING_STEP[step]) * 100) / 100);
  const measure = within(bounds.measure, Math.min(body.measure, Math.floor(COLUMN_REM / size)));
  return { ...body, size, leading, measure };
}

/** The body variables of a step; the middle step sets none, so the page is the look's own. */
export function textStyle(look: Look | Kit, step: TextStep): CSSProperties {
  if (step === "standard") return {};
  const { size, leading, measure } = textStep(look.body, step);
  return { "--body-size": `${size}rem`, "--leading": String(leading), "--measure": `${measure}em` } as CSSProperties;
}

/** A document form's template in the kit (the data attributes of lib/kit-style.ts carry the same, for the page's CSS). */
export const documentTemplate = (look: Look | Kit, form: (typeof DOCUMENT_FORMS)[number]) => groupsOf(look).documents[form];
