// Three stress kits for the reading page (roadmap A2). Each passes the save check (checkKitForSave), so a browser pass can
// save it to a real world's log as a kit.set. Dense takes the card's variables to their bounds, with its own colours, faces,
// marks, plate and night page; the groups it does not name are defaults. Edge puts every ink pair at the floor's edge, by day and
// at night, on wove paper. Plain is every default: the control.
import { kitFromLook, type Kit } from "@/lib/kit";
import { defaultGroups } from "@/lib/kit-vocab";
import { NEUTRAL_LOOK } from "@/src/looks/current";

export const DENSE: Kit = {
  kit: 1,
  name: "Dense",
  colors: { ground: "#efe6d2", leaf: "#e4d9c2", ink: "#1f1a14", ink2: "#4a4136", hair: "#8f8270" },
  heading: { family: "Cinzel", weight: 700, tracking: 0.02 },
  body: { family: "Libre Caslon Text", size: 1.375, leading: 1.4, measure: 36 },
  marks: { choice: "ledger", close: "double-rule", plateFrame: "ruled" },
  plate: { direction: "Pen and ink cross-hatching on laid paper, in grey and black only, with the grain of a lithograph.", blend: "multiply" },
  ...defaultGroups(),
  paper: { texture: "foxing", vignette: 1, margin: 1 },
  type: { justify: "justified", paragraph: "indented", firstLine: "plain", headingCase: "capitals", headingAlign: "left", figures: "oldstyle" },
  openings: { number: "ornamental", initial: "dropped", initialLines: 4, epigraph: "none", headpiece: "none" },
  motion: { arrival: "flood", reveal: "bleed", tempo: "slow" },
  night: { colors: { ground: "#14120e", leaf: "#1d1a15", ink: "#ece4d2", ink2: "#b9b09c", hair: "#4a4439" }, blend: "normal" },
  locks: {},
};

// Each ink pair sits between 4.5:1 and 4.7:1, on the ground and on the leaf: by day, the inks and the leaf are a few steps
// from the ground; at night, the same. Computed by lib/look.ts's contrast.
export const EDGE: Kit = {
  kit: 1,
  name: "Edge",
  colors: { ground: "#f2eee4", leaf: "#f0ece2", ink: "#726960", ink2: "#6f6969", hair: "#c9c1b2" },
  heading: { family: "Zilla Slab", weight: 700, tracking: 0 },
  body: { family: "Literata", size: 1.125, leading: 1.6, measure: 30 },
  marks: { choice: "rule", close: "rule", plateFrame: "bare" },
  plate: { direction: "A one-ink wash drawing on wove paper, in grey only, for a book illustration.", blend: "multiply" },
  ...defaultGroups(),
  paper: { texture: "wove", vignette: 0, margin: 1 },
  night: { colors: { ground: "#15130f", leaf: "#171511", ink: "#8d7b7b", ink2: "#80806e", hair: "#3b362d" }, blend: "normal" },
  locks: {},
};

export const PLAIN: Kit = { ...kitFromLook(NEUTRAL_LOOK), name: "Plain" };

export const STRESS_KITS = { dense: DENSE, edge: EDGE, plain: PLAIN } as const;
