// The cloth a book is bound in: its world's colour and motif, and the book's own version of them. Drawn from the title's address, so
// a book looks the same on its cover, its spine and every page, and nothing is stored but the world's cloth. A world bound by the drafter
// (src/looks/binding.ts) brings its own stamps, foil, and the few repeats and boards that suit it, and each book combines them its own way.
import { z } from "zod";
import { REPEATS, stampBorder, StampSchema, stampTile } from "./stamp";

export const MOTIFS = ["scales", "lattice", "sprig", "fans", "arches", "chevron", "stars", "ripples"] as const;
export type Motif = (typeof MOTIFS)[number];
export const MOTIF_LABEL: Record<Motif, string> = {
  scales: "Scales",
  lattice: "Lattice",
  sprig: "Sprigs",
  fans: "Fans",
  arches: "Arches",
  chevron: "Chevrons",
  stars: "Stars",
  ripples: "Ripples",
};

/** How a cover is laid out: a picture between bands; set in patterned cloth; beside a patterned strip; or with its title on a label. */
export const BOARDS = ["bands", "framed", "side", "label"] as const;
export type BoardLayout = (typeof BOARDS)[number];
export const INVITATION_MAX = 160;

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, "a colour as #rrggbb");
export const ClothSchema = z.object({
  color: hex,
  /** One of the house's motifs, or "stamped": the world's own stamps. */
  motif: z.enum([...MOTIFS, "stamped"]),
  /** The colour the world's stamps are pressed in. */
  foil: hex.optional(),
  stamps: z.strictObject({ emblem: StampSchema, companion: StampSchema, repeats: z.array(z.enum(REPEATS)).min(1).max(3), boards: z.array(z.enum(BOARDS)).min(1).max(2) }).optional(),
  /** One sentence at the world's door, for its page. */
  invitation: z.string().trim().min(1).max(INVITATION_MAX).optional(),
});
/** The world's heading face, as its look sets it. The family goes into a page's style, so it can hold nothing but a name. */
const FaceSchema = z.object({ family: z.string().regex(/^[A-Za-z0-9 ]{1,40}$/), weight: z.number().int().min(100).max(900), tracking: z.number().min(-0.04).max(0.1) });
/** What a world's books wear: its cloth, and the face their titles are set in (none, and it is the imprint's). */
export const BookClothSchema = ClothSchema.omit({ invitation: true }).extend({ face: FaceSchema.optional().catch(undefined) });
/** A world's cloth: the colour its books' colours are taken from, the motif stamped on them and the face of their titles. */
export type Cloth = z.infer<typeof BookClothSchema>;

export const SPINES = ["ends", "whole", "head"] as const;
/** One book's binding. Two colours, an ink that reads on each, the motif as a CSS image, and how the spine wears it. */
export type Binding = {
  band: string;
  ink: string;
  figure: string;
  figureInk: string;
  /** The darker and the lighter of the two, for a mark printed on a light page or a dark one. */
  dark: string;
  light: string;
  image: string;
  /** The world's stamps as a single border, where it has them. */
  border: string | null;
  board: BoardLayout;
  /** The motif's repeat, in units of a spine's pixels. */
  repeat: number;
  spine: (typeof SPINES)[number];
  /** How much shorter than the tallest it stands on the shelf, in rems. */
  short: number;
};

type Lch = { l: number; c: number; h: number };

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const channels = (hex: string) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));

function toLch(hex: string): Lch {
  const [r, g, b] = channels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, y), h: (Math.atan2(y, a) * 180) / Math.PI };
}

/** The colour as hex, with its chroma brought down until a screen can show it. */
function toHex({ l, c, h }: Lch): string {
  for (let chroma = c; ; chroma -= 0.004) {
    const a = Math.max(chroma, 0) * Math.cos((h * Math.PI) / 180);
    const y = Math.max(chroma, 0) * Math.sin((h * Math.PI) / 180);
    const L = (l + 0.3963377774 * a + 0.2158037573 * y) ** 3;
    const M = (l - 0.1055613458 * a - 0.0638541728 * y) ** 3;
    const S = (l - 0.0894841775 * a - 1.291485548 * y) ** 3;
    const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
    if (chroma > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) continue;
    return `#${rgb
      .map((v) => Math.min(1, Math.max(0, v)))
      .map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0"))
      .join("")}`;
  }
}

/** Black or white, whichever reads better: at least 4.58 to 1 on any colour. */
function inkOn(hex: string): string {
  const [r, g, b] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

/**
 * A world's cloth when its author has not chosen one. The colour is the strongest hue in the world's look, turned a little by the
 * world itself so two worlds on cream paper do not match; with no look, the hue is the world's own.
 */
export function clothOf(look: { colors?: Record<string, string>; cover?: unknown; heading?: unknown } | null | undefined, world: string): Cloth {
  const heading = FaceSchema.safeParse(look?.heading);
  const face = heading.success ? { face: heading.data } : {};
  const chosen = ClothSchema.safeParse(look?.cover);
  if (chosen.success) {
    const { color, motif, foil, stamps } = chosen.data;
    return { color, motif, ...(foil ? { foil } : {}), ...(stamps ? { stamps } : {}), ...face };
  }
  const seed = hash(world);
  const hues = Object.values(look?.colors ?? {})
    .filter((c) => /^#[0-9a-f]{6}$/i.test(c))
    .map(toLch)
    .sort((a, b) => b.c - a.c);
  const h = hues.length && hues[0].c > 0.008 ? hues[0].h + (seed % 13) - 6 : seed % 360;
  return { color: toHex({ l: 0.52, c: 0.085, h }), motif: MOTIFS[(seed >>> 9) % MOTIFS.length], ...face };
}

/** A shade of the cloth: its lightness, its share of the cloth's chroma, and how far its hue is turned. A yellow darkens to brown, as cloth does, not to olive. */
const shade = (l: number, c: number, turn: number) => (cloth: Lch): Lch => ({ l, c: cloth.c * c, h: cloth.h + turn - (cloth.h > 65 && cloth.h < 115 ? Math.max(0, 0.8 - l) * 55 : 0) });
/** Gold blocking, the one colour a book may wear that is not its cloth's. */
const gilt = (): Lch => ({ l: 0.79, c: 0.1, h: 84 });

/** The six pairs a world's books are bound in, cloth then figure. They differ by depth and keep to one hue, so a world reads as one set. */
const WAYS: [(cloth: Lch) => Lch, (cloth: Lch) => Lch][] = [
  [shade(0.36, 0.7, 0), shade(0.76, 0.55, 8)],
  [shade(0.84, 0.4, 4), shade(0.4, 0.75, 0)],
  [shade(0.5, 0.8, -5), shade(0.88, 0.35, 5)],
  [shade(0.25, 0.45, 0), gilt],
  [shade(0.92, 0.2, 6), shade(0.5, 0.9, 0)],
  [shade(0.68, 0.55, 6), shade(0.27, 0.5, 0)],
];

const light = (hex: string) => channels(hex).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const between = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

/** The colour, made lighter or darker by no more than it takes to stand `ratio` to 1 off another. */
export function standOff(color: string, other: string, ratio: number): string {
  const from = toLch(color);
  for (let step = 0; step <= 1; step += 0.02) {
    const [up, down] = [toHex({ ...from, l: Math.min(1, from.l + step) }), toHex({ ...from, l: Math.max(0, from.l - step) })];
    const [near, far] = light(color) >= light(other) ? [up, down] : [down, up];
    if (between(near, other) >= ratio) return near;
    if (between(far, other) >= ratio) return far;
  }
  return inkOn(other);
}

const mix = (hex: string, l: number, c: number) => {
  const from = toLch(hex);
  return toHex({ l, c: from.c * c, h: from.h });
};
/** How far a stamp stands off its cloth on every book, and the foil on the world's own. */
const SEEN = 2.2;
const FOILED = 3;
/** The pairs of a world that has its own foil, cloth then figure: its own first, then darker, turned over, pale, blind-stamped and faded. */
const FOIL_WAYS: ((cloth: string, foil: string) => [string, string])[] = [
  (cloth, foil) => [cloth, standOff(foil, cloth, FOILED)],
  (cloth, foil) => [mix(cloth, 0.26, 0.7), standOff(foil, mix(cloth, 0.26, 0.7), FOILED)],
  (cloth, foil) => [foil, standOff(cloth, foil, FOILED)],
  (cloth) => [mix(cloth, 0.9, 0.3), standOff(cloth, mix(cloth, 0.9, 0.3), FOILED)],
  (cloth) => [cloth, standOff(mix(cloth, toLch(cloth).l > 0.55 ? 0.3 : 0.75, 0.8), cloth, SEEN)],
  (cloth) => [mix(cloth, 0.7, 0.7), standOff(mix(cloth, 0.28, 0.7), mix(cloth, 0.7, 0.7), FOILED)],
];

/** The pairs whose cloth is dark enough to stand for the world itself, at the size of a screen, against its own paper. */
const DEEP = [WAYS[0], WAYS[2], WAYS[3]];

const f = (n: number) => String(Math.round(n * 100) / 100);

/** One repeat of each motif, `w` line weight, `full` whether its shapes are filled. Every tile is seamless. */
const DRAW: Record<Motif, (fig: string, ground: string, w: number, full: boolean) => { width: number; height: number; body: string }> = {
  scales: (fig, ground, w, full) => {
    const scale = (x: number, y: number) =>
      `<circle cx="${x}" cy="${y}" r="12" fill="${ground}"/><circle cx="${x}" cy="${y}" r="7.5" ${full ? `stroke="none" fill="${fig}"` : `fill="none"`}/><circle cx="${x}" cy="${y}" r="3" fill="${full ? ground : fig}" stroke="none"/>`;
    const rows = [0, 6, 12, 18, 24].map((y, i) => (i % 2 ? scale(12, y) : scale(0, y) + scale(24, y))).join("");
    return { width: 24, height: 12, body: `<g stroke="${fig}" stroke-width="${f(w)}">${rows}</g>` };
  },
  lattice: (fig, _ground, w, full) => ({
    width: 24,
    height: 32,
    body: `<g fill="none" stroke="${fig}" stroke-width="${f(w)}"><path d="M0 0L24 32M24 0L0 32"/></g><g fill="${fig}">${[[12, 0], [12, 32], [0, 16], [24, 16]].map(([x, y]) => (full ? `<path d="M${x} ${y - 7}l5 7l-5 7l-5-7z"/>` : `<circle cx="${x}" cy="${y}" r="2.6"/>`)).join("")}</g>`,
  }),
  sprig: (fig, _ground, w, full) => {
    const leaf = (x: number, y: number, s: number) => `<path d="M${x} ${y}q${s * 1.5}-7 ${s * 8.5}-7q-1.5 7 ${s * -8.5} 7z"/>`;
    const sprig = (x: number, y: number) =>
      `<path d="M${x} ${y + 13}V${y - 9}" fill="none" stroke="${fig}" stroke-width="${f(w)}"/><g fill="${full ? fig : "none"}" stroke="${fig}" stroke-width="${f(w * 0.8)}">${[10, 2].map((d) => leaf(x, y + d, 1) + leaf(x, y + d, -1)).join("")}</g><circle cx="${x}" cy="${y - 11}" r="2.4" fill="${fig}"/>`;
    return { width: 40, height: 36, body: sprig(10, 18) + sprig(30, 0) + sprig(30, 36) };
  },
  fans: (fig, _ground, w, full) => {
    const fan = (x: number, y: number) =>
      [0, 30, 60, 90, 120, 150, 180]
        .map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)])
        .map(([a, b]) => `M${f(x + 4 * a)} ${f(y - 4 * b)}L${f(x + 13 * a)} ${f(y - 13 * b)}`)
        .join("") + (full ? `M${x - 14.5} ${y}a14.5 14.5 0 0 1 29 0` : "");
    return { width: 32, height: 34, body: `<path d="${fan(16, 16)}${fan(0, 33)}${fan(32, 33)}" fill="none" stroke="${fig}" stroke-width="${f(w * 1.15)}"/>` };
  },
  arches: (fig, _ground, w, full) => {
    const arch = (x: number, y: number) =>
      `<path d="M${x - 10} ${y}v-14a10 10 0 0 1 20 0v14" fill="none"/><path d="M${x - 5} ${y}v-13a5 5 0 0 1 10 0v13z" fill="${full ? fig : "none"}"/><path d="M${x - 12} ${y}h24" fill="none"/>`;
    return { width: 24, height: 56, body: `<g stroke="${fig}" stroke-width="${f(w)}">${arch(12, 27)}${arch(0, 55)}${arch(24, 55)}</g>` };
  },
  chevron: (fig, _ground, w, full) => ({
    width: 24,
    height: 20,
    body: `<g fill="none" stroke="${fig}"><path d="M-2 11.7L12 0L26 11.7M-2 31.7L12 20L26 31.7" stroke-width="${f(full ? w * 3.4 : w)}"/><path d="M-2 21.7L12 10L26 21.7M-2 1.7L12-10L26 1.7" stroke-width="${f(w)}"/></g>`,
  }),
  stars: (fig, _ground, w, full) => {
    const star = (x: number, y: number, r: number) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}z"/>`;
    const small = [[24, 8], [8, 24]].map(([x, y]) => (full ? `<circle cx="${x}" cy="${y}" r="2"/>` : star(x, y, 4.5))).join("");
    return { width: 32, height: 32, body: `<g fill="${fig}" stroke="${fig}" stroke-width="${f(w * 0.45)}" stroke-linejoin="round">${star(8, 8, 8)}${star(24, 24, 8)}${small}</g>` };
  },
  ripples: (fig, _ground, w, full) => {
    const wave = (y: number, weight: number) => `<path d="M-6 ${y}q6-6 12 0t12 0t12 0" stroke-width="${f(weight)}"/>`;
    return { width: 24, height: 18, body: `<g fill="none" stroke="${fig}">${wave(4, w * (full ? 3 : 1.4))}${wave(10, w)}${wave(15, w * (full ? 1 : 0.6))}</g>` };
  },
};

const asImage = ({ width, height, body }: { width: number; height: number; body: string }) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`)}")`;

/** The binding of the book at this address, in its world's cloth; `deep` for the world's own. Null when the cloth is not one (an old or damaged record). */
export function bindingOf(slug: string, worn: Cloth | null | undefined, deep = false): Binding | null {
  if (!ClothSchema.safeParse(worn).success) return null;
  const { color, motif } = worn!;
  const seed = hash(slug);
  const base = toLch(color);
  const cloth = { ...base, c: Math.min(base.c, 0.17) };
  const ways = deep ? DEEP : WAYS;
  const [bandOf, figureOf] = ways[seed % ways.length];
  const [band, figure] = worn!.foil ? FOIL_WAYS[deep ? 0 : seed % FOIL_WAYS.length](color, worn!.foil) : [toHex(bandOf(cloth)), toHex(figureOf(cloth))];
  const [dark, pale] = light(band) < light(figure) ? [band, figure] : [figure, band];
  const weight = 1.4 + ((seed >>> 5) % 3) * 0.5;
  const other = Boolean((seed >>> 8) & 1);
  const own = motif === "stamped" ? worn!.stamps : undefined;
  const pick = <T,>(from: readonly T[], at: number) => from[(seed >>> at) % from.length];
  const tile = own ? stampTile(pick(own.repeats, 20), own, figure, band, weight, other) : DRAW[motif === "stamped" ? "lattice" : motif](figure, band, weight, other);
  const { width } = tile;
  return {
    band,
    ink: inkOn(band),
    figure,
    figureInk: inkOn(figure),
    dark,
    light: pale,
    image: asImage(tile),
    border: own ? asImage(stampBorder(own, figure, band)) : null,
    board: own ? pick(own.boards, 23) : "bands",
    repeat: Math.round(width * (own ? [0.85, 1, 1.2] : [0.72, 0.95, 1.25])[(seed >>> 10) % 3]),
    spine: SPINES[(seed >>> 13) % SPINES.length],
    short: ((seed >>> 16) % 4) * 0.4,
  };
}

/** How thick a spine stands, in pixels: each doubling of the chapters adds the same, so 100 chapters is twice 4 and not 25 times. */
export const spineWidth = (chapters: number) => Math.round(Math.min(26 + 9.4 * Math.log2(Math.max(chapters, 2)), 96));
