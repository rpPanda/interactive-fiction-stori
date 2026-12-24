import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN_V2 as PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { tokenBound } from "@/src/llm/call";
import type { Brief } from "@/src/story/brief";
import type { CastingMaterial } from "@/src/story/casting";
import { batchBriefs, LEAK_INPUT_CAP, LEAK_OUTPUT_CAP, leakLongPrompt, modelLeaks } from "@/src/story/leaks";
import { checkPlan, lastChoice, type StoryPlan } from "@/src/story/plan";
import type { ActionV2 as Action } from "@/src/story/plan-v2";
import { PACK, PLAN_INPUT_CAP, PLAN_OUTPUT_CAP } from "@/src/story/planner";
import {
  assembleLong,
  attributeProblems,
  partOutputProblems,
  partPrompt,
  PartOutput,
  partOutputCap,
  planCost,
  planLongStory,
  raisedOutputCap,
  spinePrompt,
  Spine,
  spineOutputCap,
  spineProblems,
  SpineOutput,
} from "@/src/story/planner-long";
import { z } from "zod";

// The model answers by prompt id, from what a test sets; every call is counted.
const model = vi.hoisted(() => ({ calls: [] as string[], answer: null as unknown as (id: string, input: unknown) => unknown }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async (_ctx: unknown, prompt: { id: string }, input: unknown) => {
    model.calls.push(prompt.id);
    const output = model.answer(prompt.id, input);
    return output ? { ok: true, output, callId: "c", costUsd: null, attemptIds: [`${prompt.id}#${model.calls.length}`] } : { ok: false, error: "stubbed", callId: "c", attemptIds: [] };
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));

const casting: CastingMaterial = { candidates: [], bonds: [] };
const medium = [
  [1, 3],
  [4, 5],
  [6, 8],
  [9, 10],
] as const;
const finds = [["unbolted-door", "debt-letter"], ["green-ink"], ["lisle-key"], []];

/** A ten-chapter spine in four parts, in the settlement story's cast and clues, with the cast taken from no book. */
function makeSpine(parts: readonly (readonly [number, number])[] = medium, fat = false): Spine {
  const text = (n: number) => "word ".repeat(n).trim();
  const rest = Spine.omit({ parts: true }).parse(PLAN);
  return {
    ...rest,
    cast: rest.cast.map((c) => ({ ...c, worldName: null, sheet: fat ? text(200) : c.sheet })),
    parts: parts.map(([from, to], i) => ({
      title: `Part ${i + 1}`,
      from,
      to,
      purpose: fat ? text(50) : `What turns in part ${i + 1}.`,
      findsClues: finds[i] ?? [],
      chapters: Array.from({ length: to - from + 1 }, (_, j) => ({
        number: from + j,
        place: `Place ${from + j}`,
        time: `Day ${from + j}`,
        present: ["holmes"],
        beats: fat ? [text(60), text(60), text(60), text(60)] : [`Something happens in chapter ${from + j}.`],
        mustNot: fat ? [text(40), text(40)] : ["Say nothing of the truth."],
        hook: from + j === parts.at(-1)![1] ? null : `Chapter ${from + j} ends.`,
      })),
    })),
  };
}

const last = (spine: Spine) => spine.parts.at(-1)!.to - 1;

/** What a part returns for a spine: its chapters with a beat more, and two open actions after each, three at the last choice. */
function makeOutput(spine: Spine, i: number, change: (actions: Action[]) => Action[] = (a) => a): PartOutput {
  const part = spine.parts[i];
  const action = (c: number, suffix: string, over: Partial<Action>): Action => ({
    key: `p${i + 1}-c${c}-${suffix}`,
    after: c,
    kind: "deed",
    label: `Hester looks into matter ${c}${suffix}`,
    accuses: null,
    requires: { clues: [], flags: [] },
    effects: { clues: [], flags: [], cost: null },
    outcome: `Chapter ${c + 1} opens differently${suffix}.`,
    place: null,
    present: [],
    ...over,
  });
  const actions = Array.from({ length: Math.min(part.to, last(spine)) - part.from + 1 }, (_, j) => part.from + j).flatMap((c) =>
    c === last(spine)
      ? [
          action(c, "a", { label: "Hester names Mr. Hurd to Mr. Farrant", accuses: "hurd" }),
          action(c, "b", { label: "Hester names Mr. Lisle to Mr. Farrant", accuses: "lisle", effects: { clues: [], flags: [], cost: "Lisle is shamed." } }),
          action(c, "c", { kind: "course", label: "Go home and say nothing" }),
        ]
      : [
          action(c, "a", {}),
          action(c, "b", { kind: "course", label: `Go to the lane at chapter ${c}`, place: `Elsewhere ${c}`, effects: { clues: [], flags: [], cost: "Something is lost." } }),
        ],
  );
  // Each clue the part finds is found by the first action after the chapter its place in the list gives it.
  part.findsClues.forEach((clue, k) => {
    const found = actions.find((a) => a.after === part.from + Math.floor(k / 2) && a.key.endsWith(k % 2 ? "b" : "a"))!;
    found.effects.clues.push(clue);
  });
  return { reasoning: "ok", chapters: part.chapters.map((c) => ({ ...c, beats: [...c.beats, "A little more."] })), actions: change(actions) };
}

const outputs = (spine: Spine) => spine.parts.map((_, i) => makeOutput(spine, i));
const settings = SETTINGS;

describe("the spine and the parts", () => {
  it("parse a hand-made ten-chapter example, and the example is a spine code accepts", () => {
    const spine = makeSpine();
    expect(SpineOutput.safeParse({ reasoning: "ok", spine }).success).toBe(true);
    for (const o of outputs(spine)) expect(PartOutput.safeParse(o).success).toBe(true);
    expect(spineProblems(spine, "medium", PACK)).toEqual([]);
    const shut = makeSpine(medium);
    shut.parts[1].findsClues = ["lisle-key", "debt-letter"];
    expect(spineProblems(shut, "medium", PACK).join("\n")).toMatch(/assigned to 2 parts|assigned to 0 parts/);
  });

  it("refuses a part of three or more chapters that finds no clue, so the reader is never long without something new", () => {
    const spine = makeSpine();
    const bare = spine.parts.findIndex((p) => p.to - p.from + 1 >= 3 && p.to <= spine.parts.at(-1)!.to - 2);
    expect(bare).toBeGreaterThanOrEqual(0);
    const moved = spine.parts[bare].findsClues;
    const other = (bare + 1) % spine.parts.length;
    spine.parts[bare].findsClues = [];
    spine.parts[other].findsClues = [...spine.parts[other].findsClues, ...moved];
    expect(spineProblems(spine, "medium", PACK).join("\n")).toMatch(/finds no clue/);
  });

  it("are joined into a plan: chapters renumbered, parts from their ranges, and checkPlan has nothing to say", () => {
    const spine = makeSpine();
    const plan = assembleLong(spine, outputs(spine), casting, settings, "medium");
    expect(plan.acts.map((a) => a.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(plan.parts).toEqual(spine.parts.map(({ title, from, to, purpose }) => ({ title, from, to, purpose })));
    expect(plan.length).toBe("medium");
    expect(checkPlan(plan)).toEqual([]);
    // A part that returns the wrong number of chapters keeps the spine's, so the rest still lines up.
    const short = outputs(spine);
    short[2] = { ...short[2], chapters: short[2].chapters.slice(1) };
    expect(assembleLong(spine, short, casting, settings, "medium").acts.map((a) => a.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(partOutputProblems(spine, 2, short[2]).join("\n")).toContain("part 3 has 3 chapters");
  });

  it("find what a part got wrong by itself: another part's prefix, a clue outside its list, a flag nothing sets", () => {
    const spine = makeSpine();
    expect(partOutputProblems(spine, 1, outputs(spine)[1])).toEqual([]);
    const bad = makeOutput(spine, 1, (actions) => actions.map((a, i) => (i === 0 ? { ...a, key: "p3-x", effects: { ...a.effects, clues: ["lisle-key"] }, requires: { clues: [], flags: ["f"] } } : a)));
    const problems = partOutputProblems(spine, 1, bad).join("\n");
    expect(problems).toContain('keys in part 2 begin with "p2-"');
    expect(problems).toContain('"lisle-key", which is not one of part 2');
    expect(problems).toContain('requires flag "f"');
  });

  it("fit the input cap for a novel at the most the schemas allow", () => {
    const novel = [[1, 3], [4, 7], [8, 11], [12, 15], [16, 19], [20, 22]] as const;
    const spine = makeSpine(novel, true);
    const size = (p: { system: string; schema: z.ZodType }, prompt: string) => tokenBound(p.system, prompt, JSON.stringify(z.toJSONSchema(p.schema)));
    const request = partPrompt.render({ spine, index: 2, settings, world: { rating: null } });
    expect(size(partPrompt, request)).toBeLessThan(PLAN_INPUT_CAP);
    expect(request).toContain('Begin every action key with "p3-"');
    const world = { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] };
    expect(spinePrompt.render({ world, settings, length: "novel" })).toContain("about 12 chapters (11 to 14) in 4 parts (4 to 5)");
  });
});

describe("who a problem belongs to", () => {
  const spine = makeSpine();
  const plan = assembleLong(spine, outputs(spine), casting, settings, "medium");
  const spans = spine.parts.map(({ from, to, findsClues }) => ({ from, to, findsClues }));
  const owners = (problem: string) => {
    const r = attributeProblems([problem], plan, spans);
    return r.spine.length ? "spine" : [...r.byPart].filter(([, ps]) => ps.length).map(([i]) => i + 1);
  };

  it("gives a problem to the part its action key or its chapter number names", () => {
    expect(owners('action "p2-c4-a": unknown clue "x"')).toEqual([2]);
    expect(owners("after chapter 7: at least two actions must be open whatever happened before")).toEqual([3]);
    expect(owners("the brief for chapter 9 gives the solution away (\"he did it\"): said so")).toEqual([4]);
    expect(owners('action "p1-c1-a" can never be offered: its requirements are never met')).toEqual([1]);
    expect(owners('clue "green-ink" can never be found')).toEqual([2]);
  });

  it("gives what the whole plan breaks to every part, and what only the spine can change to the spine", () => {
    expect(owners("no route reaches a dark ending")).toEqual([1, 2, 3, 4]);
    expect(owners("only 1 route(s) reach a hopeful ending; at least 3 must")).toEqual([1, 2, 3, 4]);
    expect(owners("no action accuses the culprit")).toEqual([4]);
    expect(owners('cast member "Zed" has worldName "Zed", which is not one of the world\'s characters')).toBe("spine");
    expect(owners("the plan repeats the recent plan")).toBe("spine");
    expect(owners("the spoiler check failed: stubbed")).toBe("spine");
    expect(owners("proofNeeded is 5 but only 3 clues point at the truth")).toBe("spine");
  });

  it("follows quoted words to the part that holds them: an action's label, else the spine", () => {
    const named = plan.actions.find((a) => a.key === "p3-c7-b")!;
    expect(owners(`the cast sheets, action wording or cover give the solution away ("${named.label}"): reasons`)).toEqual([3]);
    expect(owners('the cast sheets, action wording or cover give the solution away ("tall thin hawk-nosed"): reasons')).toBe("spine");
  });
});

const brief = (n: number, words: number): Brief => ({
  chapter: { number: n, of: 10 },
  setting: { place: "a place", time: "a time" },
  present: ["Hester"],
  must: ["word ".repeat(words).trim()],
  should: [],
  may: [],
  mustNot: [],
  hook: "",
  targetWords: 100,
});
const largeBriefs = (count: number) => Array.from({ length: count }, (_, i) => brief(i + 1, 6_000));
const leakAnswer = (input: { briefs: Brief[] }, sheetsLeak: boolean, leakingChapter?: number) => ({
  briefs: input.briefs.map((b, index) => ({ index, reasoning: "reason", leaks: b.chapter.number === leakingChapter, quote: "q" })),
  sheets: { reasoning: "reason", leaks: sheetsLeak, quote: "q" },
});

describe("batching briefs for the spoiler check", () => {
  it("splits by size in order, puts a brief too big for any batch alone, and keeps every brief once", () => {
    const briefs = [100, 100, 100, 100, 100, 1000, 100].map((w, i) => brief(i + 1, w));
    const sizes = briefs.map((b) => Buffer.byteLength(JSON.stringify(b)) + 40);
    const batches = batchBriefs(briefs, sizes[0] * 2 + 10);
    expect(batches.flat()).toEqual(briefs);
    expect(batches.map((b) => b.length)).toEqual([2, 2, 1, 1, 1]);
    expect(batchBriefs([], 1000)).toEqual([]);
    for (const batch of batches.filter((b) => b.length > 1)) expect(batch.reduce((n, b) => n + Buffer.byteLength(JSON.stringify(b)) + 40, 0)).toBeLessThanOrEqual(sizes[0] * 2 + 10);
  });
});

describe("the spoiler check over batches", () => {
  it("uses the majority of successful batches for the shared sheets", async () => {
    const plan = assembleLong(makeSpine(), outputs(makeSpine()), casting, settings, "medium");
    model.calls = [];
    model.answer = (_id, given) => {
      const input = given as { briefs: Brief[] };
      const chapter = input.briefs[0].chapter.number;
      return leakAnswer(input, chapter < 3, chapter === 2 ? 2 : undefined);
    };

    const result = await modelLeaks({} as Db, plan, settings, "u", () => largeBriefs(3));

    expect(model.calls).toHaveLength(3);
    expect(result.problems.filter((p) => p.startsWith("the cast sheets"))).toHaveLength(1);
    expect(result.problems.filter((p) => p.startsWith("the brief for chapter 2"))).toHaveLength(1);
  });

  it("lets one batch's flag on the shared sheets fall to two that clear them, but not when a batch failed", async () => {
    const plan = assembleLong(makeSpine(), outputs(makeSpine()), casting, settings, "medium");
    const flagged = async (failing: number | null) => {
      model.calls = [];
      model.answer = (_id, given) => {
        const input = given as { briefs: Brief[] };
        const chapter = input.briefs[0].chapter.number;
        return chapter === failing ? null : leakAnswer(input, chapter === 1);
      };
      const result = await modelLeaks({} as Db, plan, settings, "u", () => largeBriefs(3));
      expect(model.calls).toHaveLength(3);
      return result.problems.filter((p) => p.startsWith("the cast sheets")).length;
    };
    expect(await flagged(null)).toBe(0);
    expect(await flagged(3)).toBe(1);
  });

  it("marks the labels of the last choice, which may name a suspect", async () => {
    const plan = assembleLong(makeSpine(), outputs(makeSpine()), casting, settings, "medium");
    const twice = plan.actions.find((a) => a.label === "Hester looks into matter 1a")!;
    plan.actions.push({ ...twice, key: "again-last", after: lastChoice(plan) });
    let text = "";
    model.answer = (_id, given) => {
      text = leakLongPrompt.render(given as never);
      return leakAnswer(given as { briefs: Brief[] }, false);
    };
    await modelLeaks({} as Db, plan, settings, "u", () => largeBriefs(1));
    expect(text).toContain("- Hester names Mr. Hurd to Mr. Farrant (last choice)");
    // One also offered earlier is not marked.
    expect(text.match(/- Hester looks into matter 1a.*/g)).toEqual(["- Hester looks into matter 1a"]);
  });

  it.each([false, true])("uses the public-text check to decide a tie (leaks: %s)", async (tieLeaks) => {
    const plan = assembleLong(makeSpine(), outputs(makeSpine()), casting, settings, "medium");
    const sent: { briefs: Brief[] }[] = [];
    model.calls = [];
    model.answer = (_id, given) => {
      const input = given as { briefs: Brief[] };
      sent.push(input);
      if (!input.briefs.length) return leakAnswer(input, tieLeaks);
      return leakAnswer(input, input.briefs[0].chapter.number === 1);
    };

    const result = await modelLeaks({} as Db, plan, settings, "u", () => largeBriefs(2));

    expect(sent.map((input) => input.briefs.length)).toEqual([1, 1, 0]);
    expect(result.problems.some((p) => p.startsWith("the cast sheets"))).toBe(tieLeaks);
  });

  it("fails closed when the public-text tie-break cannot be made", async () => {
    const plan = assembleLong(makeSpine(), outputs(makeSpine()), casting, settings, "medium");
    model.calls = [];
    model.answer = (_id, given) => {
      const input = given as { briefs: Brief[] };
      if (!input.briefs.length) return null;
      return leakAnswer(input, input.briefs[0].chapter.number === 1);
    };

    const result = await modelLeaks({} as Db, plan, settings, "u", () => largeBriefs(2));

    expect(result.problems).toContain("the spoiler check failed: stubbed");
    expect(model.calls).toHaveLength(3);
  });

  it("sends each batch the same sheets, runs them together, reports a sheet leak once and fails closed on a batch that fails", async () => {
    const spine = makeSpine();
    const plan = assembleLong(spine, outputs(spine), casting, settings, "medium");
    const briefs = Array.from({ length: 6 }, (_, i) => brief(i + 1, 3_000));
    const sent: { briefs: Brief[]; actions: unknown[] }[] = [];
    model.calls = [];
    model.answer = (_id, given) => {
      const input = given as { briefs: Brief[]; actions: unknown[] };
      sent.push(input);
      if (input.briefs.some((b) => b.chapter.number === 3)) return null;
      return {
        briefs: input.briefs.map((b, index) => ({ index, reasoning: "it names him", leaks: b.chapter.number === 5, quote: "q" })),
        sheets: { reasoning: "sheet", leaks: true, quote: "s" },
      };
    };
    const result = await modelLeaks({} as Db, plan, settings, "u", () => briefs);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.flatMap((s) => s.briefs.map((b) => b.chapter.number)).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(sent.map((s) => JSON.stringify(s.actions))).size).toBe(1);
    expect(result.problems.filter((p) => p.startsWith("the spoiler check failed"))).toHaveLength(1);
    expect(result.problems.filter((p) => p.startsWith("the brief for chapter 5"))).toHaveLength(1);
    expect(result.problems.filter((p) => p.startsWith("the cast sheets"))).toHaveLength(1);
  });
});

describe("planning a long story", () => {
  const spine = makeSpine();
  const world = { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] };
  // These plans are made in the first version of the mystery pack (ten chapters in four parts); new stories are planned in the second (tests/packs.test.ts).
  const input = { world, settings, casting, recent: [], length: "medium" as const, packVersion: 1 };
  const briefs = Array.from({ length: 10 }, (_, i) => brief(i + 1, 10));
  const leaksAnswer = (given: unknown) => ({
    briefs: (given as { briefs: Brief[] }).briefs.map((_, index) => ({ index, reasoning: "fine", leaks: false, quote: "" })),
    sheets: { reasoning: "fine", leaks: false, quote: "" },
  });
  /** The spine and good parts, but the third part's first answer offers two actions under one label after chapter 7. */
  const answers = (calls: Record<string, number>) => (id: string, given: unknown) => {
    calls[id] = (calls[id] ?? 0) + 1;
    if (id === "story.plan.spine") return { reasoning: "ok", spine };
    if (id === "story.plan.leaks.long") return leaksAnswer(given);
    const i = (given as { index: number }).index;
    const output = makeOutput(spine, i);
    if (id === "story.plan.part" && i === 2) output.actions.find((a) => a.key === "p3-c7-b")!.label = output.actions.find((a) => a.key === "p3-c7-a")!.label;
    return output;
  };
  const deps = (route: (plan: StoryPlan) => string[] = checkPlan) => ({ briefsOf: () => briefs, routeProblems: route });
  const counts = () => model.calls.reduce<Record<string, number>>((n, id) => ({ ...n, [id]: (n[id] ?? 0) + 1 }), {});

  beforeEach(() => {
    model.calls = [];
  });

  it("runs again only the parts a problem names, and accepts the plan once they are fixed", async () => {
    model.answer = answers({});
    const result = await planLongStory({} as Db, input, "u", deps());
    expect(result.ok).toBe(true);
    // The spine's public text is checked before any part is planned, and the plan's spoiler check after the parts: two checks.
    expect(counts()).toEqual({ "story.plan.spine": 1, "story.plan.part": 4, "story.plan.part.repair": 1, "story.plan.leaks.long": 2 });
    if (result.ok) expect(checkPlan(result.plan)).toEqual([]);
  });

  it("gives a part the spoiler check flags after the repair round one more, and only one", async () => {
    // The first round has a label problem, so the briefs are first read for spoilers after the repair.
    const flagging = (times: number, chapters: number[]) => {
      const calls: Record<string, number> = {};
      const answer = answers(calls);
      let flagged = 0;
      model.answer = (id: string, given: unknown) => {
        const read = (given as { briefs?: Brief[] }).briefs ?? [];
        if (id !== "story.plan.leaks.long" || !read.length || flagged >= times) return answer(id, given);
        flagged++;
        return { ...leaksAnswer(given), briefs: read.map((b, index) => ({ index, reasoning: "it clears him", leaks: chapters.includes(b.chapter.number), quote: "q" })) };
      };
      model.calls = [];
    };

    flagging(1, [5]);
    expect((await planLongStory({} as Db, input, "u", deps())).ok).toBe(true);
    expect(counts()).toMatchObject({ "story.plan.part": 4, "story.plan.part.repair": 2 });

    flagging(2, [5]);
    const twice = await planLongStory({} as Db, input, "u", deps());
    expect(twice.ok).toBe(false);
    expect(counts()).toMatchObject({ "story.plan.part.repair": 2 });
    if (!twice.ok) expect(twice.problems.join("\n")).toContain("the brief for chapter 5 gives the solution away");

    // A check that could not be made is not a spoiler: no part is planned again for it.
    flagging(0, []);
    const whole = model.answer;
    model.answer = (id: string, given: unknown) => (id === "story.plan.leaks.long" && (given as { briefs: Brief[] }).briefs.length ? null : whole(id, given));
    expect((await planLongStory({} as Db, input, "u", deps())).ok).toBe(false);
    expect(counts()).toMatchObject({ "story.plan.part.repair": 1 });

    // A plan that leaks in more parts than the reservation covers is refused.
    flagging(1, [2, 5, 7]);
    expect((await planLongStory({} as Db, input, "u", deps())).ok).toBe(false);
    expect(counts()).toMatchObject({ "story.plan.part.repair": 1 });
  });

  it("rejects an unnamed protagonist before planning parts even with custom route checks", async () => {
    model.answer = (id) => id === "story.plan.spine"
      ? { reasoning: "ok", spine: { ...spine, telling: { ...spine.telling, viewpoints: [{ name: "{{protagonist}}", about: "A visitor." }] } } }
      : null;
    const result = await planLongStory({} as Db, input, "u", deps(() => []));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(" ")).toContain("first viewpoint must have a real protagonist name");
    // The spine is asked once more with the problem stated; it is refused again, and no part is planned.
    expect(model.calls).toEqual(["story.plan.spine", "story.plan.spine.repair"]);
  });

  it("asks a refused spine once more with the problem stated, and plans from the spine it gives back", async () => {
    const unnamed = { ...spine, telling: { ...spine.telling, viewpoints: [{ name: "{{protagonist}}", about: "A visitor." }] } };
    const base = answers({});
    let repairOf: { problems: string[] } | undefined;
    model.answer = (id, given) => {
      if (id === "story.plan.spine") return { reasoning: "ok", spine: unnamed };
      if (id === "story.plan.spine.repair") {
        repairOf = given as { problems: string[] };
        return { reasoning: "ok", spine };
      }
      return base(id, given);
    };
    const result = await planLongStory({} as Db, input, "u", deps());
    expect(result.ok).toBe(true);
    expect(repairOf?.problems.join(" ")).toContain("first viewpoint must have a real protagonist name");
    expect(counts()).toMatchObject({ "story.plan.spine": 1, "story.plan.spine.repair": 1, "story.plan.part": 4 });
  });

  it("does not ask the spine again when the check of its cover could not be made", async () => {
    model.answer = (id) => (id === "story.plan.spine" ? { reasoning: "ok", spine } : null);
    const result = await planLongStory({} as Db, input, "u", deps());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(" ")).toContain("the spoiler check failed");
    expect(model.calls).not.toContain("story.plan.spine.repair");
    expect(model.calls).not.toContain("story.plan.part");
  });

  it("holds the assembled plan to the reader's cast: a part that names someone kept absent is the part that is asked again", async () => {
    const hudson = { ...casting.candidates[0], id: "hudson", name: "Mrs. Hudson", description: "", mentions: 5, age: "adult" as const, dead: false, summary: "", traits: "", wants: "", fears: "", speech: "", hasSecret: false, tensions: [] };
    const kept = { world, settings: { ...settings, cast: { default: "leads-present" as const, presence: { hudson: "absent" as const } } }, casting: { candidates: [hudson], bonds: [] }, recent: [], length: "medium" as const, packVersion: 1 };
    model.answer = (id, given) => {
      if (id === "story.plan.spine") return { reasoning: "ok", spine };
      if (id === "story.plan.leaks.long") return leaksAnswer(given);
      const i = (given as { index: number }).index;
      const output = makeOutput(spine, i);
      if (id === "story.plan.part" && i === 1) output.chapters[0].beats.push("Mrs. Hudson brings up the tea.");
      return output;
    };
    const result = await planLongStory({} as Db, kept, "u", deps());
    expect(result.ok).toBe(true);
    // Part 2 named her in chapter 4; only part 2 is planned again, and its repair came with the problem. Two spoiler checks, as above.
    expect(counts()).toEqual({ "story.plan.spine": 1, "story.plan.part": 4, "story.plan.part.repair": 1, "story.plan.leaks.long": 2 });
  });

  it("runs every part again for a problem of the whole plan, and gives up after the one round", async () => {
    model.answer = answers({});
    const result = await planLongStory({} as Db, input, "u", deps(() => ["no route reaches a dark ending"]));
    expect(result.ok).toBe(false);
    expect(counts()).toEqual({ "story.plan.spine": 1, "story.plan.part": 4, "story.plan.part.repair": 4, "story.plan.leaks.long": 1 });
    if (!result.ok) expect(result.problems).toEqual(["no route reaches a dark ending"]);
  });

  it("ends the attempt, with no part paid for twice, on a problem only the spine could fix", async () => {
    model.answer = answers({});
    const result = await planLongStory({} as Db, input, "u", deps(() => ['a story told "close" has exactly 1 viewpoint']));
    expect(result.ok).toBe(false);
    expect(model.calls).toEqual(["story.plan.spine", "story.plan.leaks.long", "story.plan.part", "story.plan.part", "story.plan.part", "story.plan.part"]);
  });

  it("states the most a plan can cost at its caps", () => {
    const call = (PLAN_INPUT_CAP * 1 + PLAN_OUTPUT_CAP * 5) / 1e6;
    const leak = (LEAK_INPUT_CAP * 0.1 + LEAK_OUTPUT_CAP * 0.5) / 1e6;
    expect(planCost("short")).toBeCloseTo(2 * call + 8 * leak, 6);
    // The spine and every part (three acts of a medium story, five of a novel), twice (the repair round), each at the cap of its
    // length (a part of the most chapters over the fewest parts); a call cut off in each round asked again at the raised cap; the
    // spoiler batches, two attempts in each round: the medium's 19 briefs take 2 batches, the novel's 37 take 4; and the two parts and
    // the batches of the round a spoiler found after the repair is given. Every round of batches may need a tie-break, two attempts.
    const asked = (cap: number) => (PLAN_INPUT_CAP * 1 + cap * 5) / 1e6;
    const medium = { spine: spineOutputCap("medium"), part: partOutputCap(Math.ceil(8 / 2)) };
    const novel = { spine: spineOutputCap("novel"), part: partOutputCap(Math.ceil(14 / 4)) };
    expect(planCost("medium")).toBeCloseTo(2 * asked(medium.spine) + 6 * asked(medium.part) + 2 * asked(raisedOutputCap(Math.max(medium.spine, medium.part))) + 2 * asked(medium.part) + 3 * 2 * 3 * leak + 2 * 2 * leak, 6);
    expect(planCost("novel")).toBeCloseTo(2 * asked(novel.spine) + 10 * asked(novel.part) + 2 * asked(raisedOutputCap(Math.max(novel.spine, novel.part))) + 2 * asked(novel.part) + 3 * 2 * 5 * leak + 2 * 2 * leak, 6);
    // Within what the site's default daily limit ($5) can admit, as a plan always was.
    expect(planCost("novel")).toBeLessThan(5);
  });

  it("gives the spine and each part the room their length asks for, and asks a call that was cut off once more at a higher cap", async () => {
    const caps: { id: string; cap: number }[] = [];
    const real = vi.mocked((await import("@/src/llm/call")).callStructured);
    const answer = answers({});
    let cut = 2;
    real.mockImplementation((async (ctx: { maxOutputTokens: number }, prompt: { id: string }, given: unknown) => {
      caps.push({ id: prompt.id, cap: ctx.maxOutputTokens });
      model.calls.push(prompt.id);
      // The spine's first answer, and the first of part 2, are cut off; the answers to the calls again are whole.
      if ((prompt.id === "story.plan.spine" && cut === 2) || (prompt.id === "story.plan.part" && (given as { index: number }).index === 1 && cut === 1)) {
        cut -= 1;
        return { ok: false, error: "truncated: finish reason length", callId: "c", attemptIds: [`${prompt.id}#cut`] };
      }
      return { ok: true, output: answer(prompt.id, given), callId: "c", costUsd: null, attemptIds: [`${prompt.id}#ok`] };
    }) as never);
    const result = await planLongStory({} as Db, input, "u", deps());
    expect(result.ok).toBe(true);
    const spineCaps = caps.filter((c) => c.id === "story.plan.spine").map((c) => c.cap);
    expect(spineCaps).toEqual([spineOutputCap("medium"), raisedOutputCap(spineOutputCap("medium"))]);
    expect(spineOutputCap("medium")).toBeGreaterThan(PLAN_OUTPUT_CAP);
    expect(spineOutputCap("novel")).toBeGreaterThan(spineOutputCap("medium"));
    // Each part's cap is for its own chapters (parts of 3, 2, 3 and 2 chapters), and a part cut off is asked again at the raised cap.
    const partCaps = caps.filter((c) => c.id === "story.plan.part").map((c) => c.cap);
    expect(partCaps.slice(0, 4)).toEqual([partOutputCap(3), partOutputCap(2), partOutputCap(3), partOutputCap(2)]);
    expect(partCaps).toContain(raisedOutputCap(partOutputCap(2)));
    // A call cut off a second time is a failed call, not a third.
    real.mockImplementation((async () => ({ ok: false, error: "truncated: finish reason length", callId: "c", attemptIds: ["x"] })) as never);
    const failed = await planLongStory({} as Db, input, "u", deps());
    expect(failed).toMatchObject({ ok: false, problems: ["truncated: finish reason length"], callIds: ["x", "x"] });
  });
});
