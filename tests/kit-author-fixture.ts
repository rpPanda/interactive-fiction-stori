// What the kit-author tests share: a kit that passes checkKit, the candidate the drafting prompt would answer with for it,
// and edits that break one rule at a time.
import { PUBLISHED_KITS } from "@/lib/published-looks";
import type { Kit } from "@/lib/kit";
import type { Candidate } from "@/src/looks/prompt";
import { GROUP_ORDER } from "@/src/looks/variables";

export const holmesKit = (): Kit => structuredClone(PUBLISHED_KITS.holmes);

const NIGHT: NonNullable<Kit["night"]> = {
  colors: { ground: "#15171a", leaf: "#1e2125", ink: "#e8e4da", ink2: "#b3ada0", hair: "#3a3d42" },
  blend: "normal",
};

/** The candidate that makes this kit: its fields as the model writes them, with a reason for every group. */
export function candidateOf(kit: Kit, name: string = kit.name): Candidate {
  const k = structuredClone(kit);
  return {
    rationale: "It answers the world's period and the voice of its book.",
    reasons: Object.fromEntries(GROUP_ORDER.map((g) => [g, `The ${g} group suits the book.`])) as Candidate["reasons"],
    name,
    colors: k.colors,
    heading: k.heading,
    body: k.body,
    marks: k.marks,
    plate: k.plate,
    paper: k.paper,
    type: k.type,
    openings: k.openings,
    breaks: k.breaks,
    choices: k.choices,
    documents: k.documents,
    motion: k.motion,
    pictures: { frequency: k.pictures.frequency, cover: k.pictures.cover },
    words: k.words,
    marginalia: k.marginalia,
    night: k.night ?? NIGHT,
  };
}

/** A kit with the value at one dotted path replaced, copied. */
export function withPath(kit: Kit, path: string, value: unknown): Kit {
  const next = structuredClone(kit) as unknown as Record<string, unknown>;
  const keys = path.split(".");
  let at = next;
  for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>;
  at[keys[keys.length - 1]] = value;
  return next as unknown as Kit;
}

/** Secondary ink as pale as the page: breaks the contrast floor for both the page and the journal. */
export const faintKit = (kit: Kit): Kit => withPath(kit, "colors.ink2", "#b0a590");

/** What the model answers when asked for a world's binding: two stamps, loosely drawn. */
export const bindingAnswer = () => ({
  why: "A harbour town.",
  emblem: { of: "A lantern", mirror: true, shapes: [{ kind: "line", points: [[50, 6], [80.4, 40], [50, 940]], paint: "solid" }, { kind: "circle", points: [[50, 50], [50, 60]], paint: "cut" }] },
  companion: { of: "A wave", mirror: false, shapes: [{ kind: "curve", points: [[6, 50], [50, 30], [94, 50]], paint: "stroke" }] },
  repeats: ["lattice", "brick"],
  boards: ["framed", "side"],
  colours: Array.from({ length: 3 }, () => ({ cloth: "#225566", foil: "#2a5d6e" })),
  invitation: "Salt dries on the sill and the bell buoy never quite stops.",
});
