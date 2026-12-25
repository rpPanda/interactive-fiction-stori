// The planners' and checkers' prompts are what they were before the port: the same id, version and text for the mystery
// genre, now built from packs/genre/mystery@1. Each hash is of a prompt as the old engine (a08986a) wrote it: the system
// text, and a render over the sample input below. A change to any of them is a prompt change, which bumps its version.
// The spoiler check's four mystery prompts were reworded on 24 December 2026 to allow last-choice labels that do not give away the
// culprit (versions 12 and 6, and 13 and 7 with tellings). So are the spine (version 90, from 6) and the part and its repair (version
// 4, from 3), reworded on 19 December 2026 so that the cover, the cast's parts and the early beats keep the answer out.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getPack } from "@/src/packs";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { plannerPrompt, repairPrompt } from "@/src/story/planner";
import { spinePrompt, partPrompt, partRepairPrompt } from "@/src/story/planner-long";
import { leakPrompt, leakLongPrompt, leakTellingPrompt, leakTellingLongPrompt } from "@/src/story/leaks";
import { choicesPromptFor, titlePrompt } from "@/src/story/telling/choices";
import { coverPromptFor } from "@/src/story/cover";
import { gradePrompt } from "@/src/story/grade";
import { StoryPlan, type StoryPlan as Plan } from "@/src/story/plan";
import { briefFor } from "@/src/story/director";
import { emptyStory, takeAction, type StoryState } from "@/src/story/state";
import { chapterContext } from "@/src/story/telling/context";
import { plannerPrompt as chapterPlannerPrompt, polishPrompt, rewritePrompt, writerPrompt } from "@/src/story/telling/prompt";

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
  leaksTelling: [leakTellingPrompt.id, leakTellingPrompt.version, leakTellingPrompt.system, (leakTellingPrompt.render as (i: never) => string)(leakInput({ solution }))],
  leaksLongTelling: [leakTellingLongPrompt.id, leakTellingLongPrompt.version, leakTellingLongPrompt.system],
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
    90,
    "9ad5b584edc725f4",
    "606a2821b365065a"
  ],
  "part": [
    "b084332ada1924e2",
    4,
    "08efeb7e818b772d"
  ],
  "partRepair": [
    "e160b309218c53a1",
    4,
    "08efeb7e818b772d"
  ],
  "leaks": [
    "9977cd7833396279",
    12,
    "4359cf557f61bf6a",
    "1d19016505d76629"
  ],
  "leaksLong": [
    "8299a637bb48bd7e",
    6,
    "c50ae35e110ccf45"
  ],
  "leaksTelling": [
    "9977cd7833396279",
    13,
    "7174cefb54cc75ce",
    "1d19016505d76629"
  ],
  "leaksLongTelling": [
    "8299a637bb48bd7e",
    7,
    "1b1f6e576d669597"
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

// A chapter of a story begun before the telling profile gets the current shared craft rules: version 12, word for
// word, and the same plan, polish and rewrite prompts beside it. Each entry is, for one way of telling and one chapter:
// the writer prompt's id, version, system hash, and the hashes of the writer prompt (resumed, with a plan and the story's
// record), the writer prompt as it first goes, the chapter planner, the polish prompt and the rewrite prompt. The hashes
// are of what the code wrote before the telling profile was added (0a11cca).
const WRITER_BEFORE: Record<string, unknown[]> = {
  "close/first/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "8ae57f1bfc6797e7",
    "be1c96724032bafc",
    "5666db02b36258d4",
    "fd2789fad9dd8adc",
    "5039610abff1231a"
  ],
  "close/first/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "03f13695748a4919",
    "7be33a6f83758d8d",
    "b3e24e8b47a6026c",
    "9d63d6867d11209f",
    "bab2f23e13feb200"
  ],
  "close/second/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "6a80e948f6ed7c84",
    "2fbf26a8b29d17f9",
    "249305568cf94220",
    "be0b3cf159457d5c",
    "9591feffc88780b0"
  ],
  "close/second/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "0d96fc32d97562b2",
    "f93e59c486d53381",
    "25d76e08e9588a2c",
    "700d1e9c4bf8fb6b",
    "978863ed694abd14"
  ],
  "alternating/first/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "8ae57f1bfc6797e7",
    "be1c96724032bafc",
    "5666db02b36258d4",
    "fd2789fad9dd8adc",
    "5039610abff1231a"
  ],
  "alternating/first/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "03f13695748a4919",
    "7be33a6f83758d8d",
    "b3e24e8b47a6026c",
    "9d63d6867d11209f",
    "bab2f23e13feb200"
  ],
  "alternating/second/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "2ac94e7df4f6b86f",
    "d588214240350424",
    "96bae0495fba65ef",
    "02ba3933b4b3055f",
    "705be4a6083b4252"
  ],
  "alternating/second/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "f96fb71cfb41c4bf",
    "d5cd7493860850da",
    "096537b86c64bf5d",
    "ef616d3cec09101d",
    "a6338edacc9e23de"
  ],
  "narrator/first/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "cab952f50893d16b",
    "dc69b51a2d1bd95e",
    "1a58bda7a57c9e8e",
    "47e3bb8f6f63d153",
    "5c5de4a4a137b73a"
  ],
  "narrator/first/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "cab952f50893d16b",
    "dc69b51a2d1bd95e",
    "1a58bda7a57c9e8e",
    "47e3bb8f6f63d153",
    "5c5de4a4a137b73a"
  ],
  "narrator/second/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "272ada0f0d9f9292",
    "cc66e845a8b007ed",
    "522e7f477776dc80",
    "af425ce3605be4fd",
    "6955185f86543ac6"
  ],
  "narrator/second/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "272ada0f0d9f9292",
    "cc66e845a8b007ed",
    "522e7f477776dc80",
    "af425ce3605be4fd",
    "6955185f86543ac6"
  ],
  "jumping/first/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "caebc64d1c599d05",
    "87c33fa3b4ad265f",
    "9bff6edd2a166d32",
    "e0144cc01ca85a00",
    "a2ba5345c2e65e0f"
  ],
  "jumping/first/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "f062bbeeab81a497",
    "01480d4fafbbd11f",
    "cb71c637b93e81a9",
    "d93f0b6f8685d3a2",
    "16bff86fcb89c5ab"
  ],
  "jumping/second/third": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "5d9e81a6325cf1b4",
    "0aa0a8294042bbdf",
    "cc1bba153bbcf40b",
    "e8748fca2a15441e",
    "dcdf870fa0cf7ef4"
  ],
  "jumping/second/second": [
    "telling.chapter",
    90,
    "81c775461489d1f3",
    "2d2ef60337d7edab",
    "1d419acb72703b63",
    "7b171ef8bb4b85ad",
    "689990b247754398",
    "1c097c488d41fd38"
  ]
};

describe("the writer's prompts for stories begun before the telling profile", () => {
  const base = PLAN.telling!;
  const second = { ...base, viewpoints: [base.viewpoints[0], { name: "Dr. Watson", about: "Holmes's friend, a doctor." }] };
  const told = (telling: Plan["telling"], over: Partial<Plan> = {}): Plan => ({ ...PLAN, telling, ...over });
  const plans: Record<string, Plan> = {
    close: PLAN,
    alternating: told({ ...second, mode: "alternating", person: "third", span: null }),
    narrator: told({ ...second, mode: "narrator", person: "third", span: null }),
    jumping: told({ mode: "time-jumps", viewpoints: [base.viewpoints[0]], person: "third", span: "Across twenty years" }, { acts: PLAN.acts.map((a, i) => ({ ...a, time: `${1880 + i * 10}, winter` })) }),
  };
  const at = (plan: Plan, keys: string[], settings = SETTINGS): StoryState => keys.reduce<StoryState>((s, k) => takeAction(s, k), { ...emptyStory(), plan, settings });
  const material = { id: "w", name: "Holmes", rating: null, profile: [{ field: "period", text: "Victorian" }], voice: [{ field: "diction", text: "plain", passages: [] }], characters: [], places: [], anchor: null } as never;

  it("are the same text, version 11, whatever the way of telling or the person", () => {
    const got: Record<string, unknown[]> = {};
    for (const [name, plan] of Object.entries(plans)) {
      for (const [label, keys] of [["first", []], ["second", ["follow-ned"]]] as const) {
        for (const person of ["third", "second"] as const) {
          const state = at(plan, [...keys], { ...SETTINGS, person });
          const ctx = chapterContext(state, briefFor(state), material, ["voice passage"], "so far", false, ["anchor"]);
          const full = { ...ctx, memory: ["Chapter 1: a fact"], knowledge: ["Lisle believes: x"] };
          const w = writerPrompt(full, "a plan", ["written one"]);
          const flagged = [{ index: 0, paragraph: "p", before: null, after: null, hits: [] }];
          got[`${name}/${label}/${person}`] = [w.id, w.version, hash(w.system), hash(w.prompt), hash(writerPrompt(ctx).prompt), hash(chapterPlannerPrompt(ctx).prompt), hash(polishPrompt(ctx, "draft", []).prompt), hash(rewritePrompt.render({ context: ctx, flagged }))];
        }
      }
    }
    expect(got).toEqual(WRITER_BEFORE);
  });

  it("pins the writer prompt variant with checked speech samples", () => {
    const state = at(plans.close, []);
    const member = state.plan!.cast.find((candidate) => candidate.name !== state.plan!.telling!.viewpoints[0]!.name)!;
    const bookName = "Agnes Pell";
    const sampledState = {
      ...state,
      plan: {
        ...state.plan!,
        cast: state.plan!.cast.map((candidate) => (candidate.key === member.key ? { ...candidate, worldName: bookName } : candidate)),
      },
    };
    const brief = { ...briefFor(sampledState), present: [member.name] };
    const ctx = chapterContext(sampledState, brief, material, ["voice passage"], "so far", false, ["anchor"], new Map([[bookName, ["“A checked line that shows her speech.”"]]]));
    const prompt = writerPrompt(ctx);

    expect([prompt.id, prompt.version, hash(prompt.system), hash(prompt.prompt)]).toEqual([
      "telling.chapter",
      91,
      "81c775461489d1f3",
      "adeba93eec162aab",
    ]);
  });
});
