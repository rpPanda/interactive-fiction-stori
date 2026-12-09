// The planners' and checkers' prompts are what they were before the port: the same id, version and text for the mystery
// genre, now built from packs/genre/mystery@1. Each hash is of a prompt as the old engine (a08986a) wrote it: the system
// text, and a render over the sample input below. A change to any of them is a prompt change, which bumps its version.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getPack } from "@/src/packs";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { plannerPrompt, repairPrompt } from "@/src/story/planner";
import { spinePrompt, partPrompt, partRepairPrompt } from "@/src/story/planner-long";
import { leakPrompt, leakLongPrompt } from "@/src/story/leaks";
import { choicesPromptFor, titlePrompt } from "@/src/story/telling/choices";
import { coverPromptFor } from "@/src/story/cover";
import { gradePrompt } from "@/src/story/grade";
import { StoryPlan } from "@/src/story/plan";

const world = { id: "w", name: "Holmes", rating: null, profile: [{ field: "period", text: "Victorian" }], voice: [], characters: [{ name: "Holmes", description: "d" }], places: [] } as never;
const input = { world, settings: SETTINGS, mode: "close", recent: [] } as never;
const brief = { chapter: { number: 1, of: 3 }, setting: { place: "p", time: "t" }, present: ["a"], must: ["m"], should: [], may: [], mustNot: [], hook: "h", targetWords: 5 };
const leakInput = (extra: object) => ({ briefs: [brief], sheets: [{ name: "A", part: "p", sheet: "s" }], actions: [{ label: "L" }], cover: { title: "T", hook: "H", question: "Q", stakes: null, blurb: null, viewpoints: ["V"] }, ...extra }) as never;
const solution = [{ label: "Culprit", text: "Mr. Hurd" }, { label: "Motive", text: "debts" }, { label: "Means", text: "a key" }, { label: "Truth", text: "he did it" }];
const choices = choicesPromptFor("mystery");
const title = titlePrompt("mystery");
const cover = coverPromptFor(getPack("genre", "mystery", 1)!);
const prompts: Record<string, unknown[]> = {
  plan: [plannerPrompt.id, plannerPrompt.version, plannerPrompt.system, plannerPrompt.render(input)],
  repair: [repairPrompt.id, repairPrompt.version, repairPrompt.system, repairPrompt.render({ ...(input as object), previous: StoryPlan.parse(PLAN), problems: ["p"] } as never)],
  spine: [spinePrompt.id, spinePrompt.version, spinePrompt.system, spinePrompt.render({ ...(input as object), length: "medium" } as never)],
  part: [partPrompt.id, partPrompt.version, partPrompt.system],
  partRepair: [partRepairPrompt.id, partRepairPrompt.version, partRepairPrompt.system],
  leaks: [leakPrompt.id, leakPrompt.version, leakPrompt.system, (leakPrompt.render as (i: never) => string)(leakInput({ solution }))],
  leaksLong: [leakLongPrompt.id, leakLongPrompt.version, leakLongPrompt.system],
  choices: [choices.id, choices.version, choices.system, choices.render({ hero: "H", tone: "t", count: 2, actions: [], chapter: "c" } as never)],
  title: [title.id, title.version, title.system, title.render({ brief } as never)],
  cover: [cover.id, cover.version, cover.system],
  grade: [gradePrompt("strict").system],
};


const hash = (x: unknown) => (typeof x === "string" ? createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16) : x);
const expected: Record<string, unknown[]> = {
  "plan": [
    "a89f356a5965d85e",
    9,
    "f36f302d290c233c",
    "3c7117903fac8cc2"
  ],
  "repair": [
    "26020e8fdbb9874e",
    9,
    "f36f302d290c233c",
    "a33324aaac3d5b72"
  ],
  "spine": [
    "8d16b37cbb06afe3",
    3,
    "fcf4839d385495fc",
    "e47e442f15918cee"
  ],
  "part": [
    "b084332ada1924e2",
    3,
    "154f1409e4b30955"
  ],
  "partRepair": [
    "e160b309218c53a1",
    3,
    "154f1409e4b30955"
  ],
  "leaks": [
    "9977cd7833396279",
    7,
    "52b2cababc2adda1",
    "1d19016505d76629"
  ],
  "leaksLong": [
    "8299a637bb48bd7e",
    1,
    "57c8c9b60cf2f754"
  ],
  "choices": [
    "f0ee4bca9378c6c4",
    7,
    "6c0cb894a38773f4",
    "1d3f8359132b3995"
  ],
  "title": [
    "1dbd524f1621e200",
    1,
    "847b765c2b74ee28",
    "ea420ff3eea508be"
  ],
  "cover": [
    "7e29f2b7c9758a93",
    1,
    "351ee4c7776fd6f4"
  ],
  "grade": [
    "254294249361d427"
  ]
};

describe("the prompts of the mystery genre", () => {
  it("read as they did before the port: the same text and version, whatever pack they are built from", () => {
    expect(Object.fromEntries(Object.entries(prompts).map(([k, v]) => [k, v.map(hash)]))).toEqual(expected);
  });
});
