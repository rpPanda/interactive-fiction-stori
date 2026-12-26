// A binder's stamp: one small thing drawn as data, so a model can draw it and nothing it writes reaches the page as markup. Shapes are
// painted in order in a box 100 by 100: solids in the foil, cuts in the cloth, strokes as open lines.
import { z } from "zod";

export const SHAPES = ["line", "curve", "circle"] as const;
export const PAINTS = ["solid", "cut", "stroke"] as const;
const MAX_SHAPES = 14;
const MAX_POINTS = 24;
/** How far outside its box a point may lie. */
const OVER = 4;

const at = z.number().min(-OVER).max(100 + OVER);
export const StampSchema = z.strictObject({
  of: z.string().trim().min(1).max(60),
  /** Every shape again, reflected about the middle. */
  mirror: z.boolean(),
  shapes: z.array(z.strictObject({ kind: z.enum(SHAPES), points: z.array(z.array(at).length(2)).min(2).max(MAX_POINTS), paint: z.enum(PAINTS) })).min(1).max(MAX_SHAPES),
});
export type Stamp = z.infer<typeof StampSchema>;

/** A drawing as a model gives it, brought within the bounds: points rounded and held to the box, what is too much left out. Null when nothing is left to stamp. */
export function stampOf(drawn: { of: string; mirror: boolean; shapes: { kind: string; points: number[][]; paint: string }[] }): Stamp | null {
  const hold = (v: number) => Math.min(100 + OVER, Math.max(-OVER, Math.round(v)));
  const shapes = drawn.shapes
    .map((s) => ({ ...s, points: s.points.filter((p) => p.length === 2 && p.every(Number.isFinite)).map((p) => p.map(hold)).slice(0, s.kind === "circle" ? 2 : MAX_POINTS) }))
    .filter((s) => s.points.length > 1)
    .slice(0, MAX_SHAPES);
  const stamp = StampSchema.safeParse({ of: drawn.of.trim().slice(0, 60), mirror: drawn.mirror, shapes });
  return stamp.success && stamp.data.shapes.some((s) => s.paint !== "cut") ? stamp.data : null;
}

const n = (v: number) => String(Math.round(v * 10) / 10);

function outline({ kind, points: p, paint }: Stamp["shapes"][number]): string {
  if (kind === "circle") return `<circle cx="${n(p[0][0])}" cy="${n(p[0][1])}" r="${n(Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]))}"`;
  const closed = paint !== "stroke";
  if (kind === "line" || p.length < 3) return `<path d="M${p.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}${closed ? "Z" : ""}"`;
  // A smooth line through the points (Catmull-Rom, as cubic curves).
  const get = (i: number) => (closed ? p[(i + p.length) % p.length] : p[Math.max(0, Math.min(p.length - 1, i))]);
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
    const [a, b, c, e] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    d += `C${[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(n).join(" ")}`;
  }
  return `<path d="${d}${closed ? "Z" : ""}"`;
}

/** The stamp as SVG, in its box of 100 by 100. */
export function drawStamp(stamp: Stamp, foil: string, cloth: string): string {
  const paints = {
    // The hairline closes the seam where the two halves of a mirrored solid meet.
    solid: `fill="${foil}" stroke="${foil}" stroke-width=".8"`,
    cut: `fill="${cloth}"`,
    stroke: `fill="none" stroke="${foil}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"`,
  };
  return stamp.shapes
    .map((s) => {
      const drawn = `${outline(s)} ${paints[s.paint]}/>`;
      return stamp.mirror ? `${drawn}<g transform="matrix(-1 0 0 1 100 0)">${drawn}</g>` : drawn;
    })
    .join("");
}

export const REPEATS = ["rows", "brick", "lattice", "roundels", "arcade", "stripes"] as const;
export type Repeat = (typeof REPEATS)[number];

/** One seamless tile of two stamps laid over the cloth, `w` the weight of any rule between them; `turned` faces every other emblem the other way. */
export function stampTile(repeat: Repeat, { emblem, companion }: { emblem: Stamp; companion: Stamp }, foil: string, cloth: string, w: number, turned: boolean): { width: number; height: number; body: string } {
  const defs = `<defs><g id="e">${drawStamp(emblem, foil, cloth)}</g><g id="c">${drawStamp(companion, foil, cloth)}</g></defs>`;
  const press = (id: "e" | "c", x: number, y: number, size: number, flip = false) => `<use href="#${id}" transform="translate(${n(x + (flip ? size / 2 : -size / 2))} ${n(y - size / 2)}) scale(${flip ? -size / 100 : size / 100} ${size / 100})"/>`;
  const corners = (id: "e" | "c", width: number, height: number, size: number, flip = false) => [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => press(id, x, y, size, flip)).join("");
  const rule = (body: string) => `<g fill="none" stroke="${foil}" stroke-width="${n(w)}">${body}</g>`;
  switch (repeat) {
    case "rows":
      return { width: 48, height: 48, body: defs + press("e", 24, 24, 32) + corners("c", 48, 48, 13) };
    case "brick":
      return { width: 56, height: 72, body: defs + press("e", 28, 18, 34) + press("e", 0, 54, 34, turned) + press("e", 56, 54, 34, turned) + press("c", 0, 18, 13) + press("c", 56, 18, 13) + press("c", 28, 54, 13) };
    case "lattice":
      return { width: 60, height: 76, body: defs + rule(`<path d="M30 0L60 38L30 76L0 38Z"/>`) + press("e", 30, 38, 34) + corners("e", 60, 76, 34, turned) + [[30, 0], [30, 76], [0, 38], [60, 38]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7.5" fill="${cloth}"/>${press("c", x, y, 11)}`).join("") };
    case "roundels":
      return { width: 60, height: 60, body: defs + rule(`<circle cx="30" cy="30" r="26"/>`) + press("e", 30, 30, 33) + corners("c", 60, 60, 15) };
    case "arcade":
      return { width: 52, height: 62, body: defs + rule(`<path d="M5 62V26a21 21 0 0 1 42 0V62M0 61.5H52"/>`) + press("e", 26, 36, 32) + corners("c", 52, 0, 11) + corners("c", 52, 124, 11) };
    case "stripes":
      return { width: 64, height: 44, body: defs + rule(`<path d="M46 0V44M64 0V44M0 0V44"/>`) + press("e", 23, 22, 33) + press("c", 55, 22, 11) };
  }
}

/** One length of a border: the two stamps by turns between two rules, for wherever the pattern is a single band. */
export function stampBorder({ emblem, companion }: { emblem: Stamp; companion: Stamp }, foil: string, cloth: string): { width: number; height: number; body: string } {
  return {
    width: 60,
    height: 44,
    body: `<path d="M0 2H60M0 42H60" stroke="${foil}" stroke-width="1.5"/><g transform="translate(6 7) scale(.3)">${drawStamp(emblem, foil, cloth)}</g><g transform="translate(42 16) scale(.12)">${drawStamp(companion, foil, cloth)}</g>`,
  };
}
