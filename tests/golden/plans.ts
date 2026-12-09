// Every plan the golden test replays, as version-2 plan JSON (what is stored), each with the settings it is read under:
// the hand-written settlement plan and variants of it (each way of telling, the book's bonds, costs everywhere), the
// synthetic medium and novel plans the long-story tests use, and the version-2 story plans and pool plans exported
// from the development database (npm run export-golden).
import db from "@/fixtures/golden/db-plans.json";
import { syntheticPlanV2 as syntheticPlan } from "@/fixtures/stories/long";
import { PLAN_V2 as PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Settings } from "@/src/story/state";

export interface GoldenPlan {
  name: string;
  /** Version-2 plan JSON, as a log or the pool stores it. */
  plan: unknown;
  settings: Settings;
}

const PLACEHOLDER = "{{protagonist}}";
const HERO = "Ada Marlowe";
const swap = (v: unknown): unknown =>
  typeof v === "string" ? v.split(PLACEHOLDER).join(HERO) : Array.isArray(v) ? v.map(swap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;

const hero = (plan: { telling?: { viewpoints: { name: string; about: string }[] } | null }): Settings => {
  const first = plan.telling?.viewpoints[0];
  return { protagonist: { name: first?.name ?? HERO, about: first?.about ?? "" }, tone: "tense", person: "third" };
};

type Plan = typeof PLAN;
const base = PLAN.telling!;
const watson = { name: "Dr. Watson", about: "Holmes's friend, a doctor." };
const told = (telling: NonNullable<Plan["telling"]>, over: Partial<Plan> = {}): Plan => ({ ...PLAN, telling, ...over });

const variants: [string, Plan][] = [
  ["settlement, alternating", told({ mode: "alternating", viewpoints: [base.viewpoints[0], watson], person: "third", span: null })],
  ["settlement, narrated", told({ mode: "narrator", viewpoints: [base.viewpoints[0], watson], person: "third", span: null })],
  [
    "settlement, across time",
    told({ mode: "time-jumps", viewpoints: [base.viewpoints[0]], person: "third", span: "Across twenty years" }, { acts: PLAN.acts.map((a, i) => ({ ...a, time: `${1880 + i * 10}, a winter morning` })) }),
  ],
  [
    "settlement, with the book's bonds",
    {
      ...PLAN,
      length: "short",
      canon: "keep",
      book: {
        bonds: [
          { from: "holmes", toward: "watson", standings: [{ axis: "trust", word: "confides" }, { axis: "affection", word: "fond" }], moment: "Watson has stood by Holmes through every case." },
          { from: "watson", toward: "holmes", standings: [{ axis: "respect", word: "admires" }], moment: "" },
          { from: "lisle", toward: "hurd", standings: [{ axis: "trust", word: "doubts" }], moment: "Lisle thinks Hurd keeps his accounts too close." },
          { from: "ned", toward: "hurd", standings: [{ axis: "fear", word: "afraid" }], moment: "Ned dreads Hurd's soft voice." },
        ],
        notes: [{ key: "holmes", note: "The book's Holmes: tall, restless, a violinist." }],
      },
    },
  ],
  ["settlement, a cost on every action", { ...PLAN, actions: PLAN.actions.map((a) => ({ ...a, effects: { ...a.effects, cost: a.effects.cost ?? "It weighs on her." } })) }],
  ["settlement, no cost anywhere", { ...PLAN, actions: PLAN.actions.map((a) => ({ ...a, effects: { ...a.effects, cost: null } })) }],
];

const medium = syntheticPlan("medium");
const novel = syntheticPlan("novel");

export const GOLDEN_PLANS: GoldenPlan[] = [
  { name: "settlement (short)", plan: PLAN, settings: SETTINGS },
  ...variants.map(([name, plan]) => ({ name, plan, settings: SETTINGS })),
  { name: "synthetic medium", plan: medium, settings: SETTINGS },
  { name: "synthetic novel", plan: novel, settings: SETTINGS },
  { name: "synthetic medium, a cost on every action", plan: { ...medium, actions: medium.actions.map((a) => ({ ...a, effects: { ...a.effects, cost: a.effects.cost ?? "It weighs on her." } })) }, settings: SETTINGS },
  ...(db as { source: string; plan: Plan }[]).map(({ source, plan }, i) => {
    const stored = swap(plan) as Plan;
    return { name: `database ${source} plan ${i + 1}: ${stored.title}`, plan: stored, settings: hero(stored) };
  }),
];
