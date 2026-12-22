import { describe, expect, it } from "vitest";
import { ACT_SCHEMA_VERSION, acceptedOffer, legalActions, replayStory, schemaVersionOf, StoryOperationRejected, STORY_OPERATION_SCHEMA_VERSION, type StoryOperation, type StoryOperationBody, type StoryState } from "@/src/story/state";
import { remainingProblems, stripSpine, validatePlan } from "@/src/story/headless";
import type { StoryPlan } from "@/src/story/plan";
import { awaitsAct, breakOf, endLedger, openGate, spineActProblems, startLedger, type PlanSpine } from "@/src/story/plan-acts";
import { getPack } from "@/src/packs";
import { checkPlan } from "@/src/story/plan";
import { LENGTH_CHAPTERS, LENGTHS, lengthOfChapters, LEGACY_LENGTH_CHAPTERS } from "@/src/story/terms";
import { actBody, SETTINGS, startPlan, wholePlan } from "./story-acts-fixture";

/** A log built the way the engine builds one: each operation is checked against the state before it. */
function play() {
  const ops: StoryOperation[] = [];
  const add = (body: StoryOperationBody) => {
    const op = { id: String(ops.length), seq: ops.length + 1, body, actor: "test" };
    replayStory([...ops, op]);
    ops.push(op);
    return replayStory(ops);
  };
  return { add, state: () => replayStory(ops), ops };
}

/** Offers the first offer the engine accepts after the chapter the story is at, and makes its first choice (or the one named). */
function choose(p: ReturnType<typeof play>, key?: string): StoryState {
  const state = p.state();
  const offer = acceptedOffer(state)!;
  p.add({ kind: "choice.offer", after: state.chapter, choices: offer.map((a) => ({ action: a.key, label: a.label, told: a.label, title: `Chapter ${state.chapter + 1}` })) });
  const taken = key ?? offer[0].key;
  return p.add({ kind: "choice.make", after: state.chapter, action: taken });
}

/** The story at the last chapter of its first act: begun, and the two choices made that lead into chapter 3. */
function atFirstBreak() {
  const p = play();
  p.add({ kind: "story.start", plan: startPlan(), settings: SETTINGS });
  choose(p);
  choose(p);
  return p;
}

describe("a longer story planned act by act: the spine and the acts' checks", () => {
  it("has the acts the plan's parts are, each holding the threads it opens and closes, and only the first in detail", () => {
    const plan = startPlan();
    expect(spineActProblems(plan)).toEqual([]);
    expect(plan.spine!.acts.map((a) => [a.from, a.to, a.detail?.by ?? null])).toEqual([[1, 3, "planner"], [4, 6, null], [7, 8, null], [9, 10, null]]);
    expect(plan.spine!.acts.map((a) => [a.opens, a.closes])).toEqual([[["whodunit"], []], [[], []], [[], []], [[], ["whodunit"]]]);
    expect(plan.spine!.acts.every((a) => a.chapters.min <= a.to - a.from + 1 && a.to - a.from + 1 <= a.chapters.max)).toBe(true);
    // Only the first act's choices are in the plan, and the chapters of the others are the spine's coarse ones.
    expect(Math.max(...plan.actions.map((a) => a.after))).toBe(3);
    expect(plan.acts).toHaveLength(10);
    // A plan planned in part is checked as far as it goes; the same plan with every act planned is held to every rule of a whole one.
    expect(validatePlan(plan, SETTINGS)).toEqual([]);
    expect(validatePlan(wholePlan(), SETTINGS)).toEqual([]);
  });

  it("refuses a spine whose acts break the ledger's rules: a thread opened in the last act, one left open, or acts that do not cover the chapters", () => {
    const plan = startPlan();
    const acts = plan.spine!.acts;
    const withActs = (changed: PlanSpine["acts"]): StoryPlan => ({ ...plan, spine: { ...plan.spine!, acts: changed } });
    const lastOpens = spineActProblems(withActs(acts.map((a, i) => (i === 3 ? { ...a, opens: ["whodunit"] } : a)))).join("\n");
    expect(lastOpens).toContain("no thread may open in the last act");
    expect(lastOpens).toContain('thread "whodunit" is opened by 2 acts');
    expect(spineActProblems(withActs(acts.map((a, i) => (i === 3 ? { ...a, closes: [] } : a)))).join("\n")).toMatch(/thread "whodunit" is closed by 0 acts[\s\S]*still open after the last act/);
    expect(spineActProblems(withActs(acts.map((a, i) => (i === 1 ? { ...a, to: 7 } : a)))).join("\n")).toContain("does not match part 2");
    expect(spineActProblems(withActs(acts.map((a, i) => (i === 0 ? { ...a, chapters: { min: 5, max: 6 } } : a)))).join("\n")).toContain("act 1 (\"The Missing Copy\") has 3 chapters; it may have 5 to 6");
    // A thread closed by an act its own chapters do not end in.
    const closing = withActs(acts.map((a, i) => (i === 1 ? { ...a, closes: ["whodunit"] } : i === 3 ? { ...a, closes: [] } : a)));
    expect(spineActProblems(closing)).toEqual(['thread "whodunit" resolves in chapter 10, outside act 2 (chapters 4 to 6), which closes it']);
  });

  it("moves the ledger at each gate and, at the last, lets nothing in the last act be open that it does not close", () => {
    const spine = startPlan().spine!;
    const start = startLedger(spine);
    expect(start).toEqual({ open: ["whodunit"], closed: [], gates: [] });
    const first = openGate(spine, start, 1);
    expect(first).toEqual({ ledger: { open: ["whodunit"], closed: [], gates: [1] } });
    expect(openGate(spine, start, 1)).toHaveProperty("ledger");
    expect(openGate(spine, (first as { ledger: typeof start }).ledger, 1)).toEqual({ problem: "the gate after act 1 is already open" });
    // The gate into the last act, with a thread open that the last act does not close, stays shut; and one the act before closes is closed by it.
    const stray: PlanSpine = { ...spine, acts: spine.acts.map((a, i) => (i === 3 ? { ...a, closes: [] } : a)) };
    expect(openGate(stray, { open: ["whodunit"], closed: [], gates: [1, 2] }, 3)).toEqual({ problem: 'the last act would be entered with "whodunit" open, which it does not close' });
    const early: PlanSpine = { ...spine, acts: spine.acts.map((a, i) => (i === 1 ? { ...a, closes: ["whodunit"] } : i === 3 ? { ...a, closes: [] } : a)) };
    expect(openGate(early, { open: ["whodunit"], closed: [], gates: [1] }, 2)).toEqual({ ledger: { open: [], closed: ["whodunit"], gates: [1, 2] } });
    expect(openGate(spine, { open: [], closed: [], gates: [] }, 2)).toEqual({ ledger: { open: [], closed: [], gates: [2] } });
    expect(openGate({ ...spine, acts: spine.acts.map((a, i) => (i === 0 ? { ...a, closes: ["whodunit"] } : a)) }, { open: [], closed: [], gates: [] }, 1)).toEqual({ problem: 'act 1 closes "whodunit", which is not open' });
    expect(endLedger({ open: ["a"], closed: ["b"], gates: [1] })).toEqual({ open: [], closed: ["b", "a"], gates: [1] });
  });
});

describe("the log of a longer story planned act by act", () => {
  it("begins with its first act, offers nothing at the end of it until the next is planned, and plans the next when the reader has come to it", () => {
    const p = atFirstBreak();
    const state = p.state();
    expect(state.chapter).toBe(3);
    expect(state.ledger).toEqual({ open: ["whodunit"], closed: [], gates: [] });
    expect(breakOf(state.plan!, 3)).toBe(0);
    expect(awaitsAct(state.plan!, 3)).toBe(1);
    // The choices after chapter 3 are not offered: they lead into an act that is not planned.
    expect(acceptedOffer(state)).toBeNull();
    const legal = legalActions(state).slice(0, 2);
    expect(legal).toHaveLength(2);
    expect(() => p.add({ kind: "choice.offer", after: 3, choices: legal.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "x" })) })).toThrow(/act 2 is not planned yet/);

    const body = actBody(state.plan!, 2);
    const planned = p.add({ kind: "act.plan", act: 2, chapters: body.chapters, actions: body.actions, openings: body.openings, run: { by: "showrunner", role: "strong", effort: "high", model: "gpt-6.1-terra", outcome: "submitted", steps: 5, costUsd: 0.1, seconds: 90, attempt: 1 } });
    expect(planned.plan!.spine!.acts[1].detail).toEqual({ by: "showrunner", actions: body.actions.map((a) => a.key) });
    expect(awaitsAct(planned.plan!, 3)).toBeNull();
    expect(Math.max(...planned.plan!.actions.map((a) => a.after))).toBe(6);
    // Each choice at the break has the opening it was given.
    for (const o of body.openings) expect(planned.plan!.actions.find((a) => a.key === o.action)).toMatchObject({ outcome: o.outcome });
  });

  it("uses the opening of the choice the reader makes at the break, and opens the gate with the choice", () => {
    const p = atFirstBreak();
    const body = actBody(p.state().plan!, 2);
    p.add({ kind: "act.plan", act: 2, chapters: body.chapters, actions: body.actions, openings: body.openings, run: { by: "planner", role: null, effort: null, model: null, outcome: "planner", steps: 0, costUsd: null, seconds: 5, attempt: 1 } });
    const state = p.state();
    const offer = acceptedOffer(state)!;
    expect(offer.length).toBeGreaterThanOrEqual(2);
    const picked = offer.at(-1)!.key;
    choose(p, picked);
    const after = p.add({ kind: "gate.open", act: 1 });
    expect(after.chapter).toBe(4);
    expect(after.ledger).toEqual({ open: ["whodunit"], closed: [], gates: [1] });
    const opening = body.openings.find((o) => o.action === picked)!;
    expect(after.plan!.actions.find((a) => a.key === picked)!.outcome).toBe(opening.outcome);
    // The gate cannot open twice, nor elsewhere than at the first chapter of the act after it.
    expect(() => p.add({ kind: "gate.open", act: 1 })).toThrow(StoryOperationRejected);
    expect(() => p.add({ kind: "gate.open", act: 2 })).toThrow(/opens as the reader enters chapter 7/);
  });

  it("refuses an act's plan that comes too early, repeats a key, finds what the ledger does not allow, or leaves a choice at the break without its opening", () => {
    const early = play();
    early.add({ kind: "story.start", plan: startPlan(), settings: SETTINGS });
    const first = actBody(early.state().plan!, 2);
    const run = { by: "planner" as const, role: null, effort: null, model: null, outcome: "x", steps: 0, costUsd: null, seconds: 1, attempt: 1 };
    expect(() => early.add({ kind: "act.plan", act: 2, chapters: first.chapters, actions: first.actions, openings: first.openings, run })).toThrow(/is planned once the reader comes to the last chapter of act 1/);

    const p = atFirstBreak();
    const body = actBody(p.state().plan!, 2);
    const attempt = (over: Partial<typeof body>) => () => p.add({ kind: "act.plan", act: 2, chapters: over.chapters ?? body.chapters, actions: over.actions ?? body.actions, openings: over.openings ?? body.openings, run });
    expect(attempt({ openings: body.openings.slice(1) })).toThrow(/no opening for the choice/);
    expect(attempt({ openings: [...body.openings, body.openings[0]] })).toThrow(/two openings for/);
    expect(attempt({ actions: body.actions.map((a, i) => (i === 0 ? { ...a, key: "wrong-key" } : a)) })).toThrow(/begin with "p2-"/);
    expect(attempt({ chapters: body.chapters.slice(1) })).toThrow(/has chapters 4 to 6/);
    // An act that finds what no open thread holds.
    const strange = body.actions.map((a, i) => (i === 0 ? { ...a, effects: { ...a.effects, reveals: ["no-such-reveal"] } } : a));
    expect(attempt({ actions: strange })).toThrow(/unknown reveal/);
    // And planned, it cannot be planned again.
    p.add({ kind: "act.plan", act: 2, chapters: body.chapters, actions: body.actions, openings: body.openings, run });
    expect(attempt({})).toThrow(/already planned/);
  });

  it("holds every route through a planned act to its own exit condition", () => {
    const plan = startPlan();
    // An exit that no route through the first act meets: the act cannot end.
    const strict: StoryPlan = { ...plan, spine: { ...plan.spine!, acts: plan.spine!.acts.map((a, i) => (i === 0 ? { ...a, exit: { kind: "revealed", thread: "whodunit", atLeast: 9 } } : a)) } };
    expect(validatePlan(strict, SETTINGS).join("\n")).toContain("exit condition not holding");
    // One that every route meets (no costs are asked of it): the act ends as it did.
    const open: StoryPlan = { ...plan, spine: { ...plan.spine!, acts: plan.spine!.acts.map((a, i) => (i === 0 ? { ...a, exit: { kind: "not", rule: { kind: "costs", atLeast: 40 } } } : a)) } };
    expect(validatePlan(open, SETTINGS)).toEqual([]);
  });

  it("runs random playthroughs over the acts to come, and refuses an act that leaves them too little of the truth to find", () => {
    const bare = stripSpine(startPlan());
    const spine = startPlan().spine!.form as { parts: { findsClues: string[] }[] };
    const later = spine.parts.slice(1).flatMap((p) => p.findsClues);
    expect(later.length).toBeGreaterThan(0);
    expect(remainingProblems(bare, SETTINGS, later)).toEqual([]);
    // A thread that needs more proof than the first act and the acts to come hold between them cannot be pieced together by any route.
    const demanding = { ...bare, threads: bare.threads.map((t) => ({ ...t, proofNeeded: 6 })) };
    expect(remainingProblems(demanding, SETTINGS, [])).toEqual(["no route through the acts planned so far can still piece the truth together: the acts to come are left with too few of the clues that point at it"]);
  });

  it("keeps every stored story as it was: no ledger, operations at their own versions, plans with no spine replayed as they always were", () => {
    const plan = wholePlan();
    const p = play();
    p.add({ kind: "story.start", plan, settings: SETTINGS });
    choose(p);
    choose(p);
    const state = p.state();
    expect(state.plan!.spine).toBeUndefined();
    expect(state.ledger).toBeUndefined();
    expect(awaitsAct(state.plan!, state.chapter)).toBeNull();
    expect(p.ops.map((o) => schemaVersionOf(o.body))).toEqual(p.ops.map(() => STORY_OPERATION_SCHEMA_VERSION));
    // Only what a story with a spine alone has is stored as version 4.
    const spined = [{ kind: "story.start", plan: startPlan(), settings: SETTINGS }, { kind: "gate.open", act: 1 }, { kind: "choice.make", after: 1, action: "x" }] as StoryOperationBody[];
    expect(spined.map(schemaVersionOf)).toEqual([ACT_SCHEMA_VERSION, ACT_SCHEMA_VERSION, STORY_OPERATION_SCHEMA_VERSION]);
    // The plan with its spine stripped is the plan every other check reads, whatever its acts.
    expect(stripSpine(startPlan()).spine).toBeUndefined();
  });
});

describe("the chapters a story of each length has", () => {
  it("asks new stories for 4, 7 and 12 chapters (the latest genre packs), keeps stored ones at theirs (version 1), and reads a plan against the version it recorded", () => {
    expect(LENGTH_CHAPTERS).toMatchObject({ short: { min: 4, max: 4, target: 4 }, medium: { min: 6, max: 8, target: 7 }, novel: { min: 11, max: 14, target: 12 } });
    expect(LEGACY_LENGTH_CHAPTERS).toMatchObject({ short: { min: 3, max: 3 }, medium: { min: 9, max: 11 }, novel: { min: 18, max: 22 } });
    for (const id of ["mystery", "romance"]) {
      for (const length of LENGTHS) {
        expect(getPack("genre", id)!.version).toBe(id === "mystery" ? 3 : 2);
        expect(getPack("genre", id)!.lengths[length].chapters, `${id} ${length}`).toEqual(LENGTH_CHAPTERS[length]);
        if (id === "mystery") expect(getPack("genre", id, 1)!.lengths[length].chapters, `${id}@1 ${length}`).toEqual(LEGACY_LENGTH_CHAPTERS[length]);
      }
    }
    // A plan is held to the pack it records: the whole fixture plan of ten chapters was planned in version 1 and is a medium story there, and in version 2 it is too long.
    const stored = wholePlan();
    expect(stored.genre).toEqual({ id: "mystery", version: 1 });
    expect(checkPlan(stored)).toEqual([]);
    expect(checkPlan({ ...stored, genre: { id: "mystery", version: 2 } })).toEqual(["a medium story has 6 to 8 chapters, not 10"]);
    // A count of chapters names a length by the counts stories had first (11 is a medium story stored, though the fewest of a new novel); a plan that records its length is read by that.
    for (const [chapters, length] of [[3, "short"], [4, "short"], [6, "medium"], [7, "medium"], [8, "medium"], [9, "medium"], [10, "medium"], [11, "medium"], [12, "novel"], [14, "novel"], [18, "novel"], [22, "novel"]] as const) {
      expect(lengthOfChapters(chapters), `${chapters} chapters`).toBe(length);
    }
  });
});
