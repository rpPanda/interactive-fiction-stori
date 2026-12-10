// The canonical input of a planner's prompt: a request whose every piece of data is a fixed placeholder, so that what a
// prompt renders from it is its template alone, the instruction text that lives in render() and not in the system text.
// A prompt's version derives from that rendering (prompt-version.ts), so rewording an instruction in a template is a new
// version of the prompts that use it. Types only from the engine: nothing here is run with a model, or with a story.
import type { Brief } from "./brief";
import type { CastingCandidate, CastingMaterial } from "./casting";
import type { PlannerInput } from "./planner";
import type { WorldMaterial } from "./world";

/** What stands for a piece of data. */
export const SLOT = "‹data›";

/**
 * A planner's cast sections, as the variants of its prompt: the reader's cast choices ("cast"), the seat the story begins
 * from ("entry") and a casting decided beforehand ("chosen"), each present or not. The name of a variant is the sections it
 * carries, in this order and joined by "+"; the plain prompt is "". Each is an instruction block in render(), so each is part
 * of the prompt's identity.
 */
export const CAST_SECTIONS = ["cast", "entry", "chosen"] as const;
export type CastSection = (typeof CAST_SECTIONS)[number];

/** The sections of a variant. */
export const sectionsOf = (variant: string): Set<CastSection> => new Set(CAST_SECTIONS.filter((s) => variant.split("+").includes(s)));

/** Every variant, the plain one first. */
export const CAST_VARIANTS: string[] = Array.from({ length: 1 << CAST_SECTIONS.length }, (_, bits) => CAST_SECTIONS.filter((_, i) => bits & (1 << i)).join("+"));

const person = (n: number, name: string): CastingCandidate => ({
  id: `canon-${n}`,
  name,
  description: SLOT,
  mentions: 40 - n,
  age: "adult",
  dead: false,
  summary: SLOT,
  traits: SLOT,
  wants: SLOT,
  fears: SLOT,
  speech: SLOT,
  hasSecret: true,
  tensions: [{ nature: "grievance", stake: SLOT, with: ["‹person 2›"] }],
});

const PEOPLE = ["‹person 1›", "‹person 2›", "‹person 3›", "‹person 4›"];

/** The world's material as a request carries it, with a placeholder for everything the world says. */
export const CANON_WORLD: WorldMaterial = {
  id: "canon",
  name: "‹world›",
  rating: "teens",
  profile: [{ field: "period", text: SLOT }],
  voice: [],
  characters: PEOPLE.map((name) => ({ name, description: SLOT })),
  places: [{ name: "‹place›", description: SLOT }],
};

export const CANON_CASTING: CastingMaterial = {
  candidates: PEOPLE.map((name, i) => person(i + 1, name)),
  bonds: [{ from: PEOPLE[0], toward: PEOPLE[1], standings: [{ axis: "trust", word: "trusts" }], moment: SLOT }],
  allNames: PEOPLE,
};

/**
 * A planner's request of a variant, as the canonical one: the reader's cast choices name each presence once and the leading
 * people, the seat names a part and whom the protagonist meets there, the casting decided has a part a cast records, a part
 * it does not, and nobody in the world to fit. `roles` are the genre's role keys, as the casting reads them.
 */
export function canonPlannerInput(variant: string, roles: readonly string[]): PlannerInput {
  const has = sectionsOf(variant);
  return {
    world: CANON_WORLD,
    casting: CANON_CASTING,
    settings: {
      protagonist: { name: "‹protagonist›", about: SLOT },
      tone: "‹tone›",
      person: "third",
      canon: "keep",
      ...(has.has("cast") ? { cast: { default: "leads-central" as const, presence: { "canon-1": "featured" as const, "canon-2": "cameo" as const, "canon-3": "background" as const, "canon-4": "absent" as const } } } : {}),
    },
    mode: "close",
    recent: [{ title: SLOT, question: SLOT, crime: "theft", hiding: "outdoors", mode: "close", invented: ["‹invented person›"] }],
    ...(has.has("entry") ? { entry: { id: "canon-seat", role: "‹role›", at: "book/1", text: SLOT, meets: [PEOPLE[0], PEOPLE[1]] } } : {}),
    ...(has.has("chosen")
      ? {
          chosen: {
            picks: [
              { role: roles[0] ?? null, name: PEOPLE[0], reason: SLOT },
              { role: roles.at(-1) ?? null, name: PEOPLE[1], reason: SLOT },
              { role: null, name: null, reason: SLOT },
            ],
          },
        }
      : {}),
  };
}

/** A brief with a placeholder for everything the plan says. */
export const CANON_BRIEF: Brief = {
  chapter: { number: 1, of: 3 },
  setting: { place: SLOT, time: SLOT },
  present: ["‹person 1›"],
  must: [SLOT],
  should: [SLOT],
  may: [SLOT],
  mustNot: [SLOT],
  hook: SLOT,
  targetWords: 1000,
};
