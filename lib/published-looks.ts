// The published look of each world. Written by hand for the two sample worlds and chosen
// by the owner on 9 December 2026; later a model drafts the first version from the world
// profile and a world builder edits it.

import type { WorldId } from "./catalogue";
import { checkLook, type Look } from "./look";

const looks: Record<WorldId, Look> = {
  // Holmes's London: a two-colour lithograph, lamp-black ink on fog-green stock.
  holmes: {
    name: "Fog proof",
    colors: { ground: "#dde1d6", leaf: "#cdd3c6", ink: "#18212e", ink2: "#3f4a55", hair: "#b4bcaf" },
    heading: { family: "Zilla Slab", weight: 700, tracking: -0.015 },
    body: { family: "Literata", size: 1.1875, leading: 1.62, measure: 32 },
    marks: { choice: "ledger", close: "double-rule", plateFrame: "ruled" },
    plate: {
      direction:
        "A two-colour lithograph print, used as a book illustration. Flat overlapping shapes printed in only two inks, a deep lamp-black blue (#18212e) and a pale grey-green fog tint, on plain fog-green paper (#dde1d6) that shows through as the lightest tone. Coarse lithographic crayon grain, soft stone texture, generous empty fog. No other colours at all, no yellow, no red. Wide landscape format.",
      blend: "multiply",
    },
  },
  // Pride and Prejudice: a silhouette's colours, black ink on rose paper.
  austen: {
    name: "Silhouette",
    colors: { ground: "#e9d3cc", leaf: "#dfc2b9", ink: "#1c1316", ink2: "#5b4247", hair: "#cfaea6" },
    heading: { family: "Gilda Display", weight: 400, tracking: 0 },
    body: { family: "EB Garamond", size: 1.25, leading: 1.62, measure: 26 },
    marks: { choice: "cameo", close: "oval", plateFrame: "bare" },
    plate: {
      direction:
        "A layered cut-paper picture in the tradition of Regency silhouette cutting, used as a book illustration. Flat paper layers only: near-black paper (#1c1316) for silhouettes, a deeper dusty rose paper (#c99a92) and a mid rose (#dfc2b9), all laid on plain pale rose paper (#e9d3cc) which shows as the lightest tone. Crisp knife-cut edges, faint soft shadows between the paper layers. No other colours. Wide landscape format.",
      blend: "multiply",
    },
  },
};

for (const [world, look] of Object.entries(looks)) {
  const { problems } = checkLook(look);
  if (problems.length) throw new Error(`The ${world} look breaks the floor: ${problems.map((p) => p.message).join(" ")}`);
}

export const PUBLISHED = looks;
