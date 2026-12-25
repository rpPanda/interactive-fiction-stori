// A world's look: the tokens that dress the reading page. Data, not code, so a model can
// draft one and a world builder can edit it. The schema bounds the shape; checkLook holds
// the readability floor, which no look may break. A kit (lib/kit.ts) is a look with more variables.

import type { CSSProperties } from "react";
import { z } from "zod";
import { ClothSchema } from "./cloth";
import { GENRE_BANDS } from "@/src/packs/genres.generated";
import fontCatalog from "./font-catalog.json";
import type { Kit } from "./kit";
import { kitStyle } from "./kit-style";

export { kitData as lookData, kitWords as lookWords } from "./kit-style";

export type FontFace = { weight: number; italic: boolean; file: string; bytes: number; sha256: string };
export type CatalogFont = {
  family: string;
  category: string;
  roles: string[];
  licence?: "OFL-1.1" | "Apache-2.0";
  licenceSource?: string;
  licenceFile?: string;
  ownerException?: string;
  retired: boolean;
  faces: FontFace[];
};

export const FONTS = fontCatalog as CatalogFont[];

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, "a colour as #rrggbb");

export const CHOICE_MARKS = ["ledger", "cameo", "rule"] as const;
export const CLOSES = ["double-rule", "oval", "rule"] as const;
export const PLATE_FRAMES = ["ruled", "bare"] as const;

export const LookSchema = z.object({
  name: z.string().trim().min(1).max(40),
  colors: z.object({
    ground: hex, // the page
    leaf: hex, // the journal, hover on a choice
    ink: hex, // text and rules
    ink2: hex, // secondary text
    hair: hex, // hairlines
  }),
  heading: z.object({
    family: z.string(),
    weight: z.number().int(),
    tracking: z.number().min(-0.04).max(0.1), // em
  }),
  body: z.object({
    family: z.string(),
    size: z.number().min(1).max(1.375), // rem
    leading: z.number().min(1.4).max(1.85),
    measure: z.number().min(24).max(36), // em; the line length, about 60 to 70 characters in most faces
  }),
  marks: z.object({
    choice: z.enum(CHOICE_MARKS),
    close: z.enum(CLOSES),
    plateFrame: z.enum(PLATE_FRAMES),
  }),
  plate: z.object({
    direction: z.string().trim().min(1).max(900), // the art direction every plate prompt starts with
    blend: z.enum(["multiply", "normal"]),
  }),
  cover: ClothSchema.optional(), // the cloth the world's books are bound in; none, and it is taken from the look (lib/cloth.ts)
});

export type Look = z.infer<typeof LookSchema>;

export type Problem = { field: string; message: string };

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function lighterThan(a: string, b: string) {
  return luminance(a) > luminance(b);
}

export const CONTRAST_PAIRS: { field: string; fg: keyof Look["colors"]; bg: keyof Look["colors"]; label: string }[] = [
  { field: "colors.ink", fg: "ink", bg: "ground", label: "Ink on the page" },
  { field: "colors.ink2", fg: "ink2", bg: "ground", label: "Secondary ink on the page" },
  { field: "colors.leaf", fg: "ink", bg: "leaf", label: "Ink on the journal" },
  { field: "colors.leaf", fg: "ink2", bg: "leaf", label: "Secondary ink on the journal" },
];

export const MIN_CONTRAST = 4.5;

/**
 * The genre bands and their inks, as app/globals.css sets them: each genre pack declares its own, and adventure, which has
 * no pack yet, keeps its colours here. The arrival flood sets band ink on the band, so the floor holds for it too.
 */
export const BANDS: Record<string, { band: string; ink: string }> = {
  ...Object.fromEntries(GENRE_BANDS.map(({ id, band, ink }) => [id, { band, ink }])),
  adventure: { band: "#2337c6", ink: "#ffffff" },
};

export function fontByFamily(family: string) {
  return FONTS.find((f) => f.family === family);
}

/** The readability floor. A look with problems is not published. */
export function checkLook(input: unknown): { look: Look | null; problems: Problem[] } {
  const parsed = LookSchema.safeParse(input);
  if (!parsed.success) {
    return {
      look: null,
      problems: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    };
  }
  const look = parsed.data;
  const problems: Problem[] = [];

  for (const p of CONTRAST_PAIRS) {
    const ratio = contrast(look.colors[p.fg], look.colors[p.bg]);
    if (ratio < MIN_CONTRAST) {
      problems.push({ field: p.field, message: `${p.label} is ${ratio.toFixed(1)}:1; it needs ${MIN_CONTRAST}:1.` });
    }
  }

  for (const [genre, { band, ink }] of Object.entries(BANDS)) {
    const ratio = contrast(ink, band);
    if (ratio < MIN_CONTRAST) {
      problems.push({ field: `band.${genre}`, message: `Band ink on the ${genre} band is ${ratio.toFixed(1)}:1; it needs ${MIN_CONTRAST}:1.` });
    }
  }

  const head = fontByFamily(look.heading.family);
  if (!head?.roles.includes("heading")) {
    problems.push({ field: "heading.family", message: `${look.heading.family} is not in the font list for headings.` });
  } else if (!head.faces.some((f) => !f.italic && f.weight === look.heading.weight)) {
    problems.push({
      field: "heading.weight",
      message: `${head.family} has no weight ${look.heading.weight}; it has ${head.faces.filter((f) => !f.italic).map((f) => f.weight).join(", ")}.`,
    });
  }

  const body = fontByFamily(look.body.family);
  if (!body?.roles.includes("body")) {
    problems.push({ field: "body.family", message: `${look.body.family} is not in the font list for running text.` });
  }

  return { look, problems };
}

const FALLBACK: Record<string, string> = {
  sans: "system-ui, sans-serif",
  condensed: "system-ui, sans-serif",
  deco: "system-ui, sans-serif",
};

function stack(family: string) {
  const category = fontByFamily(family)?.category ?? "serif";
  return `"${family}", ${FALLBACK[category] ?? "Georgia, serif"}`;
}

/**
 * The look as the reading page's CSS variables: today's, and for the kit's new variables the custom properties of
 * kitStyle (a look with no kit wears their defaults, which are today's page). The data attributes and the page's words
 * come from lookData and lookWords.
 */
export function lookStyle(look: Look | Kit): CSSProperties {
  return {
    "--ground": look.colors.ground,
    "--leaf": look.colors.leaf,
    "--ink": look.colors.ink,
    "--ink-2": look.colors.ink2,
    "--rule": look.colors.ink,
    "--hair": look.colors.hair,
    "--head": stack(look.heading.family),
    "--head-weight": String(look.heading.weight),
    "--head-tracking": `${look.heading.tracking}em`,
    "--body": stack(look.body.family),
    "--body-size": `${look.body.size}rem`,
    "--leading": String(look.body.leading),
    "--measure": `${look.body.measure}em`,
    "--plate-blend": look.plate.blend,
    ...kitStyle(look),
  } as CSSProperties;
}

/** The font files a look needs first, for preloading. */
export function lookFontFiles(look: Look) {
  const head = fontByFamily(look.heading.family)?.faces.find((f) => !f.italic && f.weight === look.heading.weight);
  const body = fontByFamily(look.body.family)?.faces.filter((f) => f.weight === 400);
  return [...new Set([head?.file, ...(body ?? []).map((f) => f.file)].filter((f): f is string => Boolean(f)))];
}
