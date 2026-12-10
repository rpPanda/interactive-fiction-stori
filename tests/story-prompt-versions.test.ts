import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ROMANCE_SETTINGS } from "@/fixtures/stories/romance";
import { makeTargets } from "@/eval/runner/targets";
import type { Db } from "@/src/db";
import { listPacks, type LoadedPack } from "@/src/packs";
import { coverPromptFor } from "@/src/story/cover";
import { leakPrompt, leakPromptsFor, leakTellingPromptsFor } from "@/src/story/leaks";
import { namesPeople } from "@/src/story/plan";
import { forCastChoices } from "@/src/story/planner";
import { genericLongForm, genericPrompts } from "@/src/story/planner-generic";
import { derivedVersion, DERIVED_FROM } from "@/src/story/prompt-version";
import { choicesPromptFor, titlePrompt } from "@/src/story/telling/choices";

// A prompt made from a genre pack is the pack's own words, so an edit to the pack is an edit to the prompt. Its version
// derives from its text (prompt-version.ts), so no edit can keep one; these tests hold every such prompt to that.

type Pack = LoadedPack<"genre">;
interface Made {
  id: string;
  version: number;
  system: string;
  schema: z.ZodType;
}

const custom = { settings: { ...ROMANCE_SETTINGS, cast: { default: "leads-central" as const, presence: {} } }, entry: null, chosen: null };
const FORMS = ["letter", "diary", "case-notes", "testimony", "document"] as const;

/** Every prompt made of a genre pack, in every variant a call may send, by a name for the variant. */
function promptsOf(pack: Pack): Record<string, Made> {
  const [plain, asking, long] = [genericPrompts(pack), genericPrompts(pack, true), genericLongForm(pack)];
  const [leaks, leaksTold] = [leakPromptsFor(pack), leakTellingPromptsFor(pack)];
  const naming = namesPeople(pack);
  const made: Record<string, Made> = {
    plan: plain.plan,
    repair: plain.repair,
    "plan+tellings": asking.plan,
    "repair+tellings": asking.repair,
    "plan+cast": forCastChoices(plain.plan, custom),
    "repair+cast": forCastChoices(plain.repair, custom),
    "plan+tellings+cast": forCastChoices(asking.plan, custom),
    "repair+tellings+cast": forCastChoices(asking.repair, custom),
    spine: long.spinePrompt,
    "spine+cast": forCastChoices(long.spinePrompt, custom),
    part: long.partPrompt,
    "part.repair": long.partRepairPrompt,
    leaks: leaks[0],
    "leaks.long": leaks[1],
    "leaks+tellings": leaksTold[0],
    "leaks.long+tellings": leaksTold[1],
    choices: choicesPromptFor(pack.noun, naming),
    ...Object.fromEntries(FORMS.map((f) => [`choices+${f}`, choicesPromptFor(pack.noun, naming, f)])),
    title: titlePrompt(pack.noun),
    cover: coverPromptFor(pack),
  };
  return made;
}

/** What a prompt sends that does not change from call to call: its system text and the shape of its answer. */
const textOf = (p: Made) => `${p.system}\0${JSON.stringify(z.toJSONSchema(p.schema))}`;

const genres = () => listPacks("genre").filter((p) => p.id !== "mystery");

describe("the version of a prompt made of a genre pack", () => {
  it("is the version its text derives, never one written by hand, and no two prompts share one", () => {
    const seen = new Map<string, string>();
    for (const pack of genres()) {
      for (const [name, p] of Object.entries(promptsOf(pack))) {
        expect(p.version, `${pack.id} ${name}`).toBeGreaterThanOrEqual(DERIVED_FROM);
        // The reader's cast choices are the next version of a prompt, which no other prompt's derived version meets.
        const own = name.endsWith("+cast") ? p.version - 1 : p.version;
        if (!/^(?:choices|title|cover)/.test(name)) expect(own, `${pack.id} ${name}`).toBe(derivedVersion(p.system, p.schema));
        const key = `${p.id}@${p.version}`;
        // The same text under the same id is one prompt; two texts under one id and version would be two runs compared as one.
        expect(seen.get(key) ?? textOf(p), key).toBe(textOf(p));
        seen.set(key, textOf(p));
      }
    }
    expect(genres().length).toBeGreaterThan(0);
  });

  it("changes with any edit to the pack's words that changes the prompt, and with no other", () => {
    const mutations: Record<string, (pack: Pack) => Pack> = {
      "the planner's role text": (p) => ({ ...p, planner: { ...p.planner, roles: `${p.planner.roles}\n- a newcomer: someone new.` } }),
      "a borderline case": (p) => ({ ...p, borderline: [...p.borderline, "A case no one has seen."] }),
      "an example of a choice": (p) => ({ ...p, choiceExamples: { ...p.choiceExamples, deed: ["Someone does something else", ...p.choiceExamples.deed] } }),
      "the genre's noun": (p) => ({ ...p, noun: "love story" }),
      "what the genre withholds": (p) => ({ ...p, withheld: `${p.withheld}, or the name of the one who knows` }),
      "an example for the spoiler check": (p) => ({ ...p, planner: { ...p.planner, leakExamples: [...(p.planner.leakExamples ?? []), "Chapter 1: a new example: no leak."] } }),
      "a reason a tone darkens": (p) => ({ ...p, toneRules: { ...p.toneRules, darken: p.toneRules.darken.map((d, i) => (i ? d : { ...d, why: `${d.why} Always.` })) } }),
      "the sections the genre allows": (p) => ({ ...p, telling: { ...p.telling, maxSections: p.telling.maxSections + 1 } }),
      "a rule of the genre's own for the plan": (p) => ({ ...p, planner: { ...p.planner, rules: [...(p.planner.rules ?? []), "- a new rule: something more."] } }),
    };
    for (const pack of genres()) {
      const before = promptsOf(pack);
      for (const [what, mutate] of Object.entries(mutations)) {
        const after = promptsOf(mutate(pack));
        let changed = 0;
        for (const [name, p] of Object.entries(before)) {
          const same = textOf(p) === textOf(after[name]);
          // The text of a prompt is the version's whole meaning: it changed exactly when its version did.
          expect(p.version === after[name].version, `${pack.id}: ${what} → ${name}`).toBe(same);
          if (!same) changed++;
        }
        expect(changed, `${pack.id}: ${what} reaches some prompt`).toBeGreaterThan(0);
      }
    }
  });

  it("leaves the mystery's prompts at the numbers they were frozen at, and the other genres' away from them", () => {
    const mystery = listPacks("genre").find((p) => p.id === "mystery")!;
    expect(choicesPromptFor("mystery").version).toBe(7);
    expect(titlePrompt("mystery").version).toBe(1);
    expect(coverPromptFor(mystery).version).toBe(1);
    expect(leakPrompt.version).toBe(7);
    for (const pack of genres()) for (const p of [choicesPromptFor(pack.noun, namesPeople(pack)), titlePrompt(pack.noun), coverPromptFor(pack)]) expect(p.version).toBeGreaterThanOrEqual(DERIVED_FROM);
  });
});

describe("the eval targets", () => {
  it("name the prompts they call, as the prompt modules have them", () => {
    const targets = makeTargets({} as Db);
    const romance = listPacks("genre").find((p) => p.id === "romance")!;
    const long = genericLongForm(romance);
    const named = (...ps: { id: string; version: number }[]) => ps.map(({ id, version }) => ({ id, version }));
    expect(targets["story.plan.romance"].prompts()).toEqual(named(genericPrompts(romance).plan, long.spinePrompt, long.partPrompt, long.partRepairPrompt, ...leakPromptsFor(romance)));
    expect(targets["story.plan.leaks"].prompts()).toEqual(named(leakPrompt));
    expect(targets["story.choices"].prompts()).toEqual(named(choicesPromptFor("mystery")));
  });
});
