// The planners may tell chapters in sections (plan/book-engine/c-author-and-narrator.md, C2): the variant of each planner
// prompt that asks for tellings and misreadings, the plan they make, and how it is checked and kept. Models are stubbed.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ROMANCE_SETTINGS, ROMANCE_SHORT, romanceCasting, romanceWorld } from "@/fixtures/stories/romance";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { getPack } from "@/src/packs";
import { briefFor } from "@/src/story/director";
import { validatePlan } from "@/src/story/headless";
import { checkPlan, StoryPlan, type StoryPlan as Plan } from "@/src/story/plan";
import { fromV2, StoryPlanV2, toV2 } from "@/src/story/plan-v2";
import { withLegacyBeats } from "@/src/story/plan-parts";
import { forCastChoices, plannerPrompt, plannerTellingsPrompt, PlannerTellingsOutput, planStory, repairPrompt, repairTellingsPrompt, shortPlannersOf, typedTurnProblems } from "@/src/story/planner";
import { genericPrompts, plannedFrom, plannedStorySchema } from "@/src/story/planner-generic";
import { PlannedTellings, plannedTellingsOf, tellingsFrom, withTellings } from "@/src/story/planner-tellings";
import { leakPromptsFor, leakTellingPrompt, leakTellingPromptsFor, modelLeaks } from "@/src/story/leaks";
import { DERIVED_FROM } from "@/src/story/prompt-version";
import { leastUsedMode, SECTIONS_EVERY, summarise, wantsTellings, type RecentPlan } from "@/src/story/recent";
import { emptyStory, replayStory, takeAction } from "@/src/story/state";

const model = vi.hoisted(() => ({ calls: [] as { id: string; version: number }[], answer: null as unknown as (id: string, input: unknown) => unknown }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async (_ctx: unknown, prompt: { id: string; version: number }, input: unknown) => {
    model.calls.push({ id: prompt.id, version: prompt.version });
    const output = model.answer(prompt.id, input);
    return output ? { ok: true, output, callId: "c", costUsd: null, attemptIds: [`${prompt.id}#${model.calls.length}`] } : { ok: false, error: "stubbed", callId: "c", attemptIds: [] };
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));

beforeEach(() => {
  model.calls = [];
});

/** What a planner writes of how chapter 1 is told: Hester's diary, then what Dr. Watson saw from the room, taken down. */
const MYSTERY_TELLINGS: PlannedTellings = {
  chapters: [
    {
      chapter: 1,
      sections: [
        {
          teller: { kind: "protagonist", name: null, howTheyKnow: "witnessed", source: null },
          form: "diary",
          person: "first",
          vantage: "immediate",
          reliability: "reliable",
          author: "hardboiled",
          hand: "plain and hurried, in pencil",
          covers: [{ kind: "beat", index: 0, reveal: null, action: null }, { kind: "beat", index: 1, reveal: null, action: null }],
          mark: { kind: "form", text: null },
          foreshadow: [],
        },
        {
          teller: { kind: "third-party", name: "Dr. Watson", howTheyKnow: "witnessed", source: null },
          form: "testimony",
          person: "first",
          vantage: "immediate",
          reliability: "partial",
          author: null,
          hand: null,
          covers: [{ kind: "beat", index: 2, reveal: null, action: null }, { kind: "beat", index: 3, reveal: null, action: null }, { kind: "beat", index: 4, reveal: null, action: null }],
          mark: { kind: "heading", text: "Dr. Watson" },
          foreshadow: [],
        },
      ],
      closed: [],
    },
  ],
  misreadings: [],
  documents: [],
};

/** The mystery's world has no characters of its own here: its cast is invented, as a plan for a world with none is. */
const INVENTED: Plan = { ...PLAN, cast: PLAN.cast.map((c) => ({ ...c, worldName: null })) };
const INVENTED_V2 = { ...PLAN_V2, cast: PLAN_V2.cast.map((c) => ({ ...c, worldName: null })) };
const MYSTERY_ANSWER_V2 = {
  ...INVENTED_V2,
  acts: INVENTED_V2.acts.map(({ beats, ...act }) => ({
    ...act,
    throughline: {
      want: "The protagonist wants an answer.",
      personalStake: "Their future depends on the answer.",
      opposition: "The truth is difficult to uncover.",
      change: "Each event changes what the protagonist can do.",
    },
    turns: beats.map((event) => ({
      event,
      situationChange: "The event changes the protagonist's situation.",
      viewpointWant: "The protagonist wants to understand what has changed.",
      obstacle: "Another person's guarded account makes that difficult.",
      characterSubtext: [],
    })),
  })),
};
const MYSTERY_INPUT = { world: { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] }, casting: { candidates: [], bonds: [] }, settings: SETTINGS, recent: [], packVersion: 1 } as never;
const leaksAnswer = (given: unknown) => ({
  briefs: (given as { briefs: unknown[] }).briefs.map((_, index) => ({ index, reasoning: "fine", leaks: false, quote: "" })),
  sheets: { reasoning: "fine", leaks: false, quote: "" },
});

describe("the mystery planner that may write sections", () => {
  it("is a variant of its own, version 20, and leaves the planner everyone else is asked as it was", () => {
    expect([plannerPrompt.id, plannerPrompt.version, repairPrompt.id, repairPrompt.version]).toEqual(["story.plan", 9, "story.plan.repair", 9]);
    expect([plannerTellingsPrompt.id, plannerTellingsPrompt.version, repairTellingsPrompt.id, repairTellingsPrompt.version]).toEqual(["story.plan", 20, "story.plan.repair", 20]);
    expect(plannerPrompt.system).not.toContain("tellings and misreadings");
    expect(plannerTellingsPrompt.system).toContain("- tellings and misreadings:");
    expect(plannerTellingsPrompt.system).toContain("two to 4 sections");
    expect(plannerTellingsPrompt.system).toContain("form:diary");
    expect(plannerTellingsPrompt.system).toContain("chronicler, comic, gothic, hardboiled");
    const current = shortPlannersOf(getPack("genre", "mystery")!);
    expect([current.plan.version, current.tellings.version]).toEqual([236, 247]);
    expect(current.tellings.system).toContain("use no more sections than turns");
    expect(current.tellings.system).toContain("assign a distinct turn beat index");
    const released = shortPlannersOf(getPack("genre", "mystery", 2)!);
    expect(released.tellings.schema.safeParse({ reasoning: "ok", plan: MYSTERY_ANSWER_V2, tellings: MYSTERY_TELLINGS }).success).toBe(true);
    expect(current.tellings.schema.safeParse({ reasoning: "ok", plan: MYSTERY_ANSWER_V2, tellings: MYSTERY_TELLINGS }).success).toBe(false);
    // The reader's cast choices make a version of each: 10 for the planner, 21 for the one that asks for tellings; a casting decided beforehand, 15 and 22.
    const custom = { settings: SETTINGS, entry: { id: "seat" }, chosen: null } as never;
    expect([forCastChoices(plannerPrompt, custom).version, forCastChoices(plannerTellingsPrompt, custom).version]).toEqual([10, 21]);
    const decided = { settings: SETTINGS, chosen: { picks: [] } } as never;
    expect([forCastChoices(plannerPrompt, decided).version, forCastChoices(plannerTellingsPrompt, decided).version]).toEqual([15, 22]);
  });

  it("is a strict schema, and its answer makes a plan the engine accepts, kept whole through the plan's own parse", () => {
    const required = (node: unknown, path: string): string[] => {
      if (Array.isArray(node)) return node.flatMap((n, i) => required(n, `${path}[${i}]`));
      if (!node || typeof node !== "object") return [];
      const o = node as { properties?: Record<string, unknown>; required?: string[] };
      const own = o.properties ? Object.keys(o.properties).filter((k) => !(o.required ?? []).includes(k)).map((k) => `${path}.${k}`) : [];
      return [...own, ...Object.entries(o).flatMap(([k, v]) => required(v, `${path}.${k}`))];
    };
    expect(required(z.toJSONSchema(PlannedTellings), "tellings")).toEqual([]);
    expect(required(z.toJSONSchema(PlannerTellingsOutput), "mystery")).toEqual([]);
    expect(PlannerTellingsOutput.safeParse({ reasoning: "ok", plan: INVENTED_V2, tellings: MYSTERY_TELLINGS }).success).toBe(false);
    expect(required(z.toJSONSchema(plannedStorySchema(getPack("genre", "romance")!, true)), "romance")).toEqual([]);
    const { plan, ...rest } = { plan: { ...MYSTERY_ANSWER_V2, book: undefined, length: undefined, canon: undefined }, reasoning: "ok", tellings: MYSTERY_TELLINGS };
    const parsed = PlannerTellingsOutput.parse(JSON.parse(JSON.stringify({ plan, ...rest })));
    const made = withTellings(fromV2({ ...parsed.plan, acts: parsed.plan.acts.map(withLegacyBeats), length: "short", canon: "keep" }), parsed.tellings);
    expect(made.tellings).toHaveLength(1);
    expect(made.acts[0].beats).toEqual(MYSTERY_ANSWER_V2.acts[0].turns.map((turn) => turn.event));
    expect(made.acts[0].turns).toEqual(MYSTERY_ANSWER_V2.acts[0].turns);
    expect(MYSTERY_TELLINGS.chapters[0].sections.every((section) =>
      section.covers.some((cover) => cover.kind === "beat" && cover.index !== null && made.acts[0].beats[cover.index] !== undefined),
    )).toBe(true);
    const sectionBrief = briefFor({ ...emptyStory(), plan: made, settings: { ...SETTINGS, director: 3, scenes: 1 }, chapter: 1 });
    expect(sectionBrief.scenes?.map((scene) => scene.turns?.map((turn) => turn.event))).toEqual([
      made.acts[0].turns!.slice(0, 2).map((turn) => turn.event),
      made.acts[0].turns!.slice(2).map((turn) => turn.event),
    ]);
    expect(made.tellings![0].sections.map((s) => [s.telling.narrator.teller.kind, s.telling.form, s.telling.narrator.person, s.telling.author.pack.id])).toEqual([
      ["protagonist", "diary", 1, "hardboiled"],
      ["third-party", "testimony", 1, "world-voice"],
    ]);
    expect(made.tellings![0].sections[0].telling.author).toEqual({ pack: { id: "hardboiled", version: 1 }, voice: "plain and hurried, in pencil" });
    expect(checkPlan(made)).toEqual([]);
    expect(validatePlan(made, SETTINGS)).toEqual([]);
    // Nothing the planner wrote is lost to the schema that stores the plan, and a plan with none has none.
    expect(StoryPlan.parse(JSON.parse(JSON.stringify(made))).tellings).toEqual(made.tellings);
    expect(StoryPlan.parse(JSON.parse(JSON.stringify(INVENTED))).acts.every((act) => act.throughline === undefined && act.turns === undefined)).toBe(true);
    expect(StoryPlanV2.safeParse(INVENTED_V2).success).toBe(true);
    expect(withTellings(INVENTED, { chapters: [], misreadings: [], documents: [] })).toEqual(INVENTED);
    expect("tellings" in withTellings(INVENTED, { chapters: [], misreadings: [], documents: [] })).toBe(false);
    // And back, for the repair to be shown: what the planner wrote.
    expect(plannedTellingsOf(made)).toEqual(MYSTERY_TELLINGS);
    expect(briefFor({ ...emptyStory(), plan: made, settings: SETTINGS }).sections).toHaveLength(2);
  });

  it("requires enough turns to support a long scene-form chapter", () => {
    const made = fromV2({ ...MYSTERY_ANSWER_V2, acts: MYSTERY_ANSWER_V2.acts.map(withLegacyBeats), length: "short", canon: "keep" });
    const oneTurnPerChapter = {
      ...made,
      acts: made.acts.map((act) => {
        const turn = act.turns![0];
        return { ...act, turns: [turn], beats: [turn.event] };
      }),
    };
    expect(typedTurnProblems(oneTurnPerChapter, { ...SETTINGS, scenes: 1, director: 3 }).join("\n")).toContain(
      "chapter 1 has 1 turns for a 4000-word target; use at least 6 to keep turns within about 700 words",
    );
  });

  it("rejects a craft turn that repeats its event instead of stating the situation change", () => {
    const made = fromV2({ ...MYSTERY_ANSWER_V2, acts: MYSTERY_ANSWER_V2.acts.map(withLegacyBeats), length: "short", canon: "keep" });
    const repeated = {
      ...made,
      genre: { ...made.genre, version: 3 },
      acts: made.acts.map((act, index) => index === 0
        ? {
            ...act,
            turns: act.turns!.map((turn, turnIndex) => turnIndex === 0 ? { ...turn, situationChange: turn.event } : turn),
          }
        : act),
    };

    expect(typedTurnProblems(repeated, SETTINGS)).toContain(
      "chapter 1, turn 1: situationChange must say how the event changes things, not repeat it",
    );
  });

  it("requires each section to cover a distinct turn and refuses more sections than turns", () => {
    const base = fromV2({ ...MYSTERY_ANSWER_V2, acts: MYSTERY_ANSWER_V2.acts.map(withLegacyBeats), length: "short", canon: "keep" });
    const made = withTellings(base, MYSTERY_TELLINGS);
    const sections = made.tellings![0].sections;
    const repeatedTurn = {
      ...made,
      tellings: made.tellings!.map((chapter) => ({
        ...chapter,
        sections: sections.map((section) => ({
          ...section,
          covers: [{ kind: "beat" as const, index: 0 }],
        })),
      })),
    };
    expect(typedTurnProblems(repeatedTurn, SETTINGS).join("\n")).toContain("every section must cover a distinct situation-changing turn");

    const reversedTurns = {
      ...made,
      tellings: made.tellings!.map((chapter) => ({
        ...chapter,
        sections: chapter.sections.map((section, index) => ({
          ...section,
          covers: [{ kind: "beat" as const, index: index === 0 ? 2 : 1 }],
        })),
      })),
    };
    expect(typedTurnProblems(reversedTurns, SETTINGS).join("\n")).toContain("every section must cover a distinct situation-changing turn in plan order");

    const oneTurn = {
      ...repeatedTurn,
      acts: made.acts.map((act, index) => index === 0 ? { ...act, turns: [act.turns![0]], beats: [act.turns![0].event] } : act),
    };
    expect(typedTurnProblems(oneTurn, SETTINGS).join("\n")).toContain("has 2 sections but only 1 turn");
  });

  it("passes typed character subtext to the director-v3 brief checked by modelLeaks", async () => {
    const subtext = {
      character: MYSTERY_ANSWER_V2.cast[0].name,
      wantOrSuspicion: "Wants the inquiry to stay away from the family papers.",
    };
    const answer = {
      ...MYSTERY_ANSWER_V2,
      acts: MYSTERY_ANSWER_V2.acts.map((act, index) => index === 0
        ? { ...act, turns: act.turns.map((turn, turnIndex) => turnIndex === 0 ? { ...turn, characterSubtext: [subtext] } : turn) }
        : act),
    };
    const plan = fromV2({ ...answer, acts: answer.acts.map(withLegacyBeats), length: "short", canon: "keep" });
    const settings = { ...SETTINGS, director: 3 };
    const brief = briefFor({ ...emptyStory(), plan, settings, chapter: 1 });
    type CapturedLeak = { briefs: Array<{ protagonist?: { turns: Array<{ characterSubtext: Array<typeof subtext> }> } }> };
    let checked: CapturedLeak | undefined;
    model.answer = (id, given) => {
      if (id.startsWith("story.plan.leaks")) checked = given as CapturedLeak;
      return id.startsWith("story.plan.leaks") ? leaksAnswer(given) : null;
    };

    const result = await modelLeaks({} as Db, plan, settings, "u", () => [brief]);
    expect(result.problems).toEqual([]);
    expect(checked?.briefs[0].protagonist?.turns[0].characterSubtext).toEqual([subtext]);
  });

  it("may write a document a section reads, which the plan keeps with what it holds and how it comes to hand", () => {
    const planned: PlannedTellings = {
      chapters: [
        {
          chapter: 2,
          sections: [
            { ...MYSTERY_TELLINGS.chapters[0].sections[0], covers: [{ kind: "beat", index: 0, reveal: null, action: null }] },
            { teller: { kind: "frame", name: null, howTheyKnow: "read", source: "draft" }, form: "document", person: "first", vantage: "immediate", reliability: "reliable", author: null, hand: null, covers: [{ kind: "beat", index: 1, reveal: null, action: null }], mark: { kind: "break", text: null }, foreshadow: [] },
          ],
          closed: [],
        },
      ],
      misreadings: [],
      documents: [{ key: "draft", title: "Hester's draft settlement", author: "protagonist", authorSource: null, holds: [{ chapter: 2, item: { kind: "beat", index: 1, reveal: null, action: null } }], obtainedBy: { kind: "chapter", chapter: 1, key: null } }],
    };
    expect(PlannedTellings.parse(planned)).toEqual(planned);
    const made = withTellings(INVENTED, planned);
    expect(made.documents).toEqual([{ key: "draft", title: "Hester's draft settlement", author: "protagonist", authorSource: null, holds: [{ chapter: 2, item: { kind: "beat", index: 1 } }], obtainedBy: { kind: "chapter", chapter: 1, key: null } }]);
    expect(validatePlan(made, SETTINGS)).toEqual([]);
    expect(plannedTellingsOf(made)).toEqual(planned);
    expect(StoryPlan.parse(JSON.parse(JSON.stringify(made))).documents).toEqual(made.documents);
    expect(() => toV2(made)).not.toThrow();
    // A section that reads a document the planner did not write is refused.
    const missing = withTellings(INVENTED, { ...planned, documents: [] });
    expect(validatePlan(missing, SETTINGS).join("\n")).toContain('the document "draft" is not one of the plan\'s documents');
    expect(plannerTellingsPrompt.system).toContain("- documents:");
    expect(plannerPrompt.system).not.toContain("- documents:");
  });

  it("is shown the plan it made, tellings and all, where it is repaired", () => {
    const made = withTellings(INVENTED, MYSTERY_TELLINGS);
    expect(() => toV2(made)).not.toThrow();
    const text = repairTellingsPrompt.render({ ...(MYSTERY_INPUT as object), previous: made, problems: ["p"] } as never);
    expect(text).toContain("<previous_tellings>");
    expect(text).toContain('"third-party"');
    expect(text.indexOf("<previous_plan>")).toBeLessThan(text.indexOf("<previous_tellings>"));
    expect(repairPrompt.render({ ...(MYSTERY_INPUT as object), previous: made, problems: ["p"] } as never)).not.toContain("<previous_tellings>");
  });

  it("is asked for only where the request asks, and the plan it makes is checked and kept with its tellings", async () => {
    model.answer = (id, given) => (id === "story.plan" ? { reasoning: "ok", plan: INVENTED_V2, tellings: MYSTERY_TELLINGS } : id === "story.plan.leaks" ? leaksAnswer(given) : null);
    const asked = await planStory({} as Db, { ...(MYSTERY_INPUT as object), tellings: true } as never, "u");
    expect(asked.ok).toBe(true);
    if (asked.ok) expect(asked.plan.tellings).toEqual(tellingsFrom(MYSTERY_TELLINGS).tellings);
    // The plan's tellings are in the spoiler check's own variant, which allows a misreading and never the answer.
    expect(model.calls).toEqual([{ id: "story.plan", version: 20 }, { id: "story.plan.leaks", version: leakTellingPrompt.version }]);

    model.calls = [];
    model.answer = (id, given) => (id === "story.plan" ? { reasoning: "ok", plan: INVENTED_V2 } : id === "story.plan.leaks" ? leaksAnswer(given) : null);
    const plain = await planStory({} as Db, MYSTERY_INPUT, "u");
    expect(plain.ok && plain.plan.tellings).toBeFalsy();
    expect(model.calls[0]).toEqual({ id: "story.plan", version: 9 });
  });

  it("refuses an answer whose sections break the plan's rules, repairs it once with the problem listed, and keeps the repair", async () => {
    const bad = structuredClone(MYSTERY_TELLINGS);
    bad.chapters[0].sections[1].teller.name = "Mr. Josiah Hurd";
    let problems: string[] = [];
    model.answer = (id, given) => {
      if (id === "story.plan") return { reasoning: "ok", plan: INVENTED_V2, tellings: bad };
      if (id === "story.plan.repair") {
        problems = (given as { problems: string[] }).problems;
        return { reasoning: "ok", plan: INVENTED_V2, tellings: MYSTERY_TELLINGS };
      }
      return id === "story.plan.leaks" ? leaksAnswer(given) : null;
    };
    const result = await planStory({} as Db, { ...(MYSTERY_INPUT as object), tellings: true } as never, "u");
    expect(problems.join("\n")).toMatch(/Mr\. Josiah Hurd.*answer to the story's question/);
    expect(result.ok).toBe(true);
    expect(model.calls.filter((c) => c.id === "story.plan.repair")).toEqual([{ id: "story.plan.repair", version: 20 }]);
  });
});

describe("the generic planner that may write sections", () => {
  const pack = getPack("genre", "romance")!;
  const world = romanceWorld();
  const input = { world, settings: ROMANCE_SETTINGS, casting: romanceCasting(), recent: [], genre: "romance", tellings: true };
  /** Chapter 1 of the romance: Harriet's own account, then Mrs. Fenwick's letter of what she saw across the library. */
  const tellings: PlannedTellings = {
    chapters: [
      {
        chapter: 1,
        sections: [
          { teller: { kind: "protagonist", name: null, howTheyKnow: "witnessed", source: null }, form: "prose", person: "third", vantage: "immediate", reliability: "reliable", author: null, hand: null, covers: [{ kind: "beat", index: 0, reveal: null, action: null }], mark: { kind: "form", text: null }, foreshadow: [] },
          { teller: { kind: "cast", name: "Mrs. Agnes Fenwick", howTheyKnow: "witnessed", source: null }, form: "letter", person: "first", vantage: "immediate", reliability: "partial", author: null, hand: null, covers: [{ kind: "beat", index: 1, reveal: null, action: null }], mark: { kind: "form", text: null }, foreshadow: [] },
        ],
        closed: [],
      },
    ],
    misreadings: [],
    documents: [],
  };
  const answer = (withTellings = true) => {
    const plan = plannedFrom(pack, ROMANCE_SHORT);
    const dense = {
      ...plan,
      hero: {
        pronouns: "she/her",
        standing: "Harriet is the eldest daughter at Purvis Lodge, learning to make a life of her own.",
        externalWant: "To learn whether Elizabeth means to become a closer friend.",
        personalWant: "To be understood without having to explain every feeling.",
        fear: "Being left with a life chosen by her family.",
        thingAtRisk: "Her chance to make a life beyond Purvis Lodge.",
        whyItMatters: "She wants to be valued for who she is, not only for her place in the family.",
        contradiction: "She wants to be understood but decides what others mean before hearing them out.",
        vulnerability: "She has little freedom to make a choice without her family's approval.",
        speech: "She turns a question she dislikes into a joke, and breaks off when she is moved.",
      },
      acts: plan.acts.map((act) => {
        const target = briefFor({ ...emptyStory(), plan: ROMANCE_SHORT, settings: ROMANCE_SETTINGS, chapter: act.number }).targetWords;
        const needed = Math.ceil(target / 700);
        const turns = act.turns.map((turn) => ({
          ...turn,
          attempt: "Harriet asks what the changed account means for the next visit.",
          problemCreated: "The question makes the clerk warn Mrs. Fenwick.",
        }));
        while (turns.length < needed) {
          const index = turns.length + 1;
          turns.push({
            event: `Harriet sees another ordinary encounter change her options in chapter ${act.number}, turn ${index}.`,
            situationChange: `Her available choices narrow in chapter ${act.number}, turn ${index}.`,
            viewpointWant: "She wants a clear answer before the next visit.",
            obstacle: "Those present offer no direct explanation.",
            attempt: "She asks what the changed account means for the next visit.",
            problemCreated: "The question makes the clerk warn Mrs. Fenwick.",
            characterSubtext: [],
          });
        }
        return { ...act, turns };
      }),
    };
    return JSON.parse(JSON.stringify({ reasoning: "ok", plan: dense, ...(withTellings ? { tellings } : {}) })) as { plan: ReturnType<typeof plannedFrom> };
  };

  it("has its own prompts, with the pack's limits and switches, each at the version its text derives, the asking one apart from the default", () => {
    const [plain, asking] = [genericPrompts(pack), genericPrompts(pack, true)];
    // The repair's framing is in the identity: it is not the plan's, though the system text and the answer are the same.
    expect(plain.plan.version).not.toBe(plain.repair.version);
    expect(asking.plan.version).not.toBe(asking.repair.version);
    expect(asking.plan.version).not.toBe(plain.plan.version);
    expect([plain.plan.version, asking.plan.version].every((v) => v >= DERIVED_FROM)).toBe(true);
    expect([asking.plan.id, asking.repair.id]).toEqual(["story.plan.romance", "story.plan.romance.repair"]);
    expect(plain.plan.system).not.toContain("tellings and misreadings");
    expect(asking.plan.system).toContain("- tellings and misreadings:");
    expect(asking.plan.system).toContain("two to 3 sections");
    expect(asking.plan.system).toContain("form:letter");
    expect(asking.plan.system).not.toMatch(/culprit|mystery|whodunit|detective/i);
    expect(genericPrompts(pack, true)).toBe(asking);
  });

  it("makes a plan with its tellings, checked as the plan's own rules check it, and kept whole", async () => {
    model.answer = (id, given) => (id === "story.plan.romance" ? answer() : id.startsWith("story.plan.leaks.romance") ? leaksAnswer(given) : null);
    const result = await planStory({} as Db, input as never, "u");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.tellings?.[0].sections.map((s) => [s.telling.narrator.teller.name, s.telling.form])).toEqual([[null, "prose"], ["Mrs. Agnes Fenwick", "letter"]]);
    expect(result.plan.acts[0].throughline).toEqual(answer().plan.acts[0].throughline);
    expect(result.plan.acts[0].beats).toEqual(result.plan.acts[0].turns?.map((turn) => turn.event));
    expect(model.calls[0]).toEqual({ id: "story.plan.romance", version: genericPrompts(pack, true).plan.version });
    // A genre's spoiler check for a plan told in sections is a version of its own, with the note that a misreading is not a leak; the romance plan has four chapters, so it is the check for a story longer than three.
    expect(model.calls[1]).toEqual({ id: "story.plan.leaks.romance.long", version: leakTellingPromptsFor(pack)[1].version });
    expect(leakTellingPromptsFor(pack)[1].version).not.toBe(leakPromptsFor(pack)[1].version);
    expect(StoryPlan.parse(JSON.parse(JSON.stringify(result.plan))).tellings).toEqual(result.plan.tellings);
    expect(() => plannedFrom(pack, result.plan)).not.toThrow();
    // A plan that is asked of for none, and writes none, is the plan without them.
    model.answer = (id, given) => (id === "story.plan.romance" ? answer(false) : id.startsWith("story.plan.leaks.romance") ? leaksAnswer(given) : null);
    const none = await planStory({} as Db, { ...input, tellings: false } as never, "u");
    expect(none.ok && "tellings" in none.plan).toBe(false);
    expect(model.calls.findLast((call) => call.id === "story.plan.romance")).toEqual({ id: "story.plan.romance", version: genericPrompts(pack).plan.version });
  });

  it("refuses a genre's sections that the genre does not favour", async () => {
    const tooMany = structuredClone(answer());
    const twice = structuredClone(tellings.chapters[0].sections[1]);
    (tooMany as unknown as { tellings: PlannedTellings }).tellings.chapters[0].sections.push(twice, twice);
    model.answer = (id, given) => (id.startsWith("story.plan.romance") ? tooMany : id.startsWith("story.plan.leaks.romance") ? leaksAnswer(given) : null);
    const result = await planStory({} as Db, input as never, "u");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join("\n")).toMatch(/at most 3 a chapter/);
  });
});

describe("which plans are asked to try sections", () => {
  const mystery = getPack("genre", "mystery", 1)!;
  const romance = getPack("genre", "romance")!;
  const recent = (...sections: boolean[]): RecentPlan[] => sections.map((s) => ({ title: "", question: "", crime: null, hiding: null, mode: null, invented: [], ...(s ? { sections: true } : {}) }));

  it("is one in a few: when the genre favours sections and none of the latest plans has them", () => {
    expect(wantsTellings(mystery, [])).toBe(true);
    expect(wantsTellings(mystery, recent(false, false, false, false))).toBe(true);
    expect(wantsTellings(mystery, recent(false, true))).toBe(false);
    expect(wantsTellings(mystery, [...recent(...Array(SECTIONS_EVERY).fill(false)), ...recent(true)])).toBe(true);
    expect(wantsTellings(romance, [])).toBe(true);
    expect(wantsTellings({ telling: { maxSections: 1, switches: [] } }, [])).toBe(false);
    expect(summarise({ ...INVENTED, tellings: withTellings(INVENTED, MYSTERY_TELLINGS).tellings }).sections).toBe(true);
    expect("sections" in summarise(INVENTED)).toBe(false);
    expect(leastUsedMode(["close", "narrator"], recent(false))).toBe("close");
  });

  it("starts a story on its own sections: a plan kept with them begins, and its first chapter's brief has them", () => {
    const made = withTellings(INVENTED, MYSTERY_TELLINGS);
    // As the pool keeps it (JSON) and a reader's begin reads it back, then the log's first operation checks it again.
    const state = replayStory([{ id: "1", seq: 1, actor: "t", body: { kind: "story.start", plan: StoryPlan.parse(JSON.parse(JSON.stringify(made))), settings: SETTINGS } }]);
    expect(state.settings!.narration).toBeUndefined();
    expect(state.plan!.tellings).toHaveLength(1);
    expect(briefFor(state).sections).toHaveLength(2);
    // The second chapter has no sections of its own.
    expect(briefFor(takeAction(state, "search-room")).sections).toBeUndefined();
  });
});
