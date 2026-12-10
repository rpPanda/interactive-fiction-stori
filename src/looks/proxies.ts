// Numbers a kit can be measured by, so a golden set can ask whether a draft went the way a dial or a few words asked
// without a person looking (eval/golden/look.draft). Each is a proxy: it says which way a kit leans, not whether it is
// good. Pure.
import { motionMs } from "@/lib/kit-vocab";
import type { Kit } from "@/lib/kit";
import { contrast } from "@/lib/look";

/** sRGB #rrggbb as 0 to 1 channels. */
const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** Relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The ornaments a kit uses beyond plain print: each one of these choices counts once. */
export function ornamentCount(kit: Kit): number {
  const nonPlainDocuments = (["letter", "diary", "telegram", "testimony", "cutting", "caseFile"] as const).filter((f) => kit.documents[f] !== "plain").length;
  return [
    kit.paper.texture !== "none",
    kit.paper.vignette >= 0.3,
    kit.openings.initial !== "none",
    kit.openings.headpiece !== "none",
    kit.openings.epigraph !== "none",
    kit.openings.number === "ornamental",
    kit.breaks.scene !== "blank",
    kit.breaks.close !== "base",
    kit.choices.mark !== "base" && kit.choices.mark !== "numbered",
    kit.type.firstLine !== "plain",
    kit.type.headingCase !== "as-set",
    nonPlainDocuments >= 3,
    kit.marks.plateFrame === "ruled",
  ].filter(Boolean).length;
}

export interface KitProxies {
  /** The page's tone: red against blue in the paper and its leaf, from -1 (cold) to 1 (warm). */
  warmth: number;
  /** The paper's relative luminance, 0 (dark) to 1 (light). */
  groundLuminance: number;
  /** How many ornaments the kit uses, 0 (plain) to 13. */
  ornament: number;
  /** Space the page gives the text: line spacing, side margin and line length. */
  leading: number;
  margin: number;
  measure: number;
  /** Ink on the paper, the strongest readable pair; at least the floor. */
  contrast: number;
  /** The longest arrival and the reveal, in ms, at the kit's tempo. */
  arrivalMs: number;
  revealMs: number;
}

export function kitProxies(kit: Kit): KitProxies {
  const tone = (hex: string) => {
    const [r, , b] = channels(hex);
    return r - b;
  };
  const { arrival, reveal } = motionMs(kit.motion);
  return {
    warmth: Number(((tone(kit.colors.ground) + tone(kit.colors.leaf)) / 2).toFixed(3)),
    groundLuminance: Number(luminance(kit.colors.ground).toFixed(3)),
    ornament: ornamentCount(kit),
    leading: kit.body.leading,
    margin: kit.paper.margin,
    measure: kit.body.measure,
    contrast: Number(contrast(kit.colors.ink, kit.colors.ground).toFixed(2)),
    arrivalMs: arrival,
    revealMs: reveal,
  };
}

/** How many of a kit's choices differ from another's: the inks and faces, and every variable. Two kits drafted apart should not be near each other. */
export function differences(a: Kit, b: Kit): number {
  const flat = (kit: Kit): Record<string, string> => {
    const out: Record<string, string> = {};
    const walk = (value: unknown, path: string) => {
      if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
      else out[path] = String(value);
    };
    walk({ ...kit, name: undefined, locks: undefined }, "");
    return out;
  };
  const [x, y] = [flat(a), flat(b)];
  return Object.keys(x).filter((k) => !k.startsWith("plate.direction") && x[k] !== y[k]).length;
}
