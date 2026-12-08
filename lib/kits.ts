// World kits for the reading page. The page's layout and behaviour are fixed; a kit
// supplies only type, ground and ink, rules, and how a choice is marked. The title's band
// colour is the one accent, and only ever as a fill with its own ink.

import {
  EB_Garamond,
  Gilda_Display,
  Literata,
  Zilla_Slab,
} from "next/font/google";
import type { CSSProperties } from "react";
import type { WorldId } from "./catalogue";

const zilla = Zilla_Slab({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-zilla" });
const literata = Literata({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-literata" });
const gilda = Gilda_Display({ subsets: ["latin"], weight: "400", variable: "--font-gilda" });
const garamond = EB_Garamond({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-garamond" });

export type KitId = "fog-proof" | "silhouette";

export type Kit = {
  id: KitId;
  world: WorldId;
  name: string;
  fonts: string; // next/font variable classes
  marker: "ledger" | "cameo";
  vars: Record<string, string>;
};

export const KITS: Record<KitId, Kit> = {
  // Holmes's London. A two-colour lithograph: lamp-black ink on fog-green stock.
  "fog-proof": {
    id: "fog-proof",
    world: "holmes",
    name: "Fog proof",
    fonts: `${zilla.variable} ${literata.variable}`,
    marker: "ledger",
    vars: {
      "--ground": "#dde1d6",
      "--leaf": "#cdd3c6",
      "--ink": "#18212e",
      "--ink-2": "#3f4a55",
      "--rule": "#18212e",
      "--hair": "#b4bcaf",
      "--head": "var(--font-zilla), Georgia, serif",
      "--head-weight": "700",
      "--head-tracking": "-0.015em",
      "--body": "var(--font-literata), Georgia, serif",
      "--body-size": "1.1875rem",
      "--leading": "1.62",
      "--plate-blend": "multiply",
    },
  },
  // Pride and Prejudice in a silhouette's colours: black ink on rose paper.
  silhouette: {
    id: "silhouette",
    world: "austen",
    name: "Silhouette",
    fonts: `${gilda.variable} ${garamond.variable}`,
    marker: "cameo",
    vars: {
      "--ground": "#e9d3cc",
      "--leaf": "#dfc2b9",
      "--ink": "#1c1316",
      "--ink-2": "#5b4247",
      "--rule": "#1c1316",
      "--hair": "#cfaea6",
      "--head": "var(--font-gilda), Georgia, serif",
      "--head-weight": "400",
      "--head-tracking": "0",
      "--body": "var(--font-garamond), Georgia, serif",
      "--body-size": "1.25rem",
      "--leading": "1.62",
      "--plate-blend": "multiply",
    },
  },
};

const WORLD_KIT: Record<WorldId, KitId> = { holmes: "fog-proof", austen: "silhouette" };

export function kitFor(world: WorldId): Kit {
  return KITS[WORLD_KIT[world]];
}

export function kitStyle(kit: Kit): CSSProperties {
  return kit.vars as CSSProperties;
}
