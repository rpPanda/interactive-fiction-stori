// The ornament library (plan/book-engine/g-art-and-vibe.md, G12): public/ornaments/*.svg, geometry only, drawn by hand in the
// manner of the printers' fleurons, rules, manicules and frames of old books (nothing here is anyone's design: each is a few
// curves and circles). Every file is plain SVG of paths and basic shapes in `currentColor`, so an ornament takes the page's ink
// and follows it into the night, and passes the sanitiser (sanitize.ts) at the size the kit's budget gives it. The kit's
// ornament variables (a scene break or chapter close that is a fleuron, an asterism or dots; the headpiece ornament; the
// manicule, seal and tab choice marks) name items of this library through KIT_ORNAMENT, so the kit's asset budget
// (lib/kit-vocab.ts, ASSET_BYTES) is held to the real files. A model-made ornament may join the library only through the
// sanitiser. Textures are not here: they are CSS noise drawn by the page (read.module.css), within the same budget.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { kitAssets, type Kit } from "@/lib/kit";
import { ORNAMENT_MAX_BYTES } from "@/lib/kit-vocab";
import { sanitizeSvg } from "./sanitize";

export const ORNAMENT_FAMILIES = ["fleuron", "rule", "mark", "frame"] as const;
export type OrnamentFamily = (typeof ORNAMENT_FAMILIES)[number];

export interface LibraryItem {
  id: string;
  family: OrnamentFamily;
  label: string;
}

export const ORNAMENT_LIBRARY: readonly LibraryItem[] = [
  { id: "fleuron", family: "fleuron", label: "Fleuron: a lozenge between two leaves" },
  { id: "fleuron-vine", family: "fleuron", label: "Fleuron: a scroll curling out from a lozenge" },
  { id: "fleuron-trefoil", family: "fleuron", label: "Fleuron: a three-lobed bloom on a stem" },
  { id: "asterism", family: "mark", label: "Asterism: three asterisks" },
  { id: "dots", family: "mark", label: "Three dots" },
  { id: "rule", family: "rule", label: "Rule broken by a lozenge" },
  { id: "rule-double", family: "rule", label: "Double rule broken by a lozenge" },
  { id: "manicule", family: "mark", label: "Manicule: a pointing hand" },
  { id: "seal", family: "mark", label: "Seal: a scalloped disc" },
  { id: "tab", family: "mark", label: "Index tab" },
  { id: "frame-corner", family: "frame", label: "Frame corner: two rules and a dot" },
];

/** Where an ornament of the library is served from. */
export const ornamentUrl = (id: string) => `/ornaments/${id}.svg`;

/** The item of the library each of the kit's ornament assets (lib/kit.ts, kitAssets) is drawn from. The numerals are set in type, so they have none. */
export const KIT_ORNAMENT: Readonly<Record<string, string>> = {
  "ornament:fleuron": "fleuron",
  "ornament:asterism": "asterism",
  "ornament:dots": "dots",
  "ornament:headpiece": "rule",
  "ornament:manicule": "manicule",
  "ornament:seal": "seal",
  "ornament:tab": "tab",
};

/** The library items a kit's ornament variables name. */
export function ornamentsOfKit(kit: Kit): { asset: string; item: LibraryItem }[] {
  return kitAssets(kit).flatMap(({ id }) => {
    const item = ORNAMENT_LIBRARY.find((i) => i.id === KIT_ORNAMENT[id]);
    return item ? [{ asset: id, item }] : [];
  });
}

/** An ornament of the library as sanitised SVG, read from the files (Node only: a Worker serves the files as assets instead). Null when the id is not in the library. Throws when a file fails the sanitiser. */
export async function loadOrnament(id: string, root = path.join(process.cwd(), "public", "ornaments")): Promise<string | null> {
  if (!ORNAMENT_LIBRARY.some((i) => i.id === id)) return null;
  const result = sanitizeSvg(await readFile(path.join(root, `${id}.svg`), "utf8"), ORNAMENT_MAX_BYTES);
  if (!result.ok) throw new Error(`The ornament ${id} breaks the sanitiser: ${result.problems.join("; ")}.`);
  return result.svg;
}
