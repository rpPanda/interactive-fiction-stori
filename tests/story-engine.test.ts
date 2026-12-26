import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { briefFor, EPILOGUE_MARK } from "@/src/story/director";
import { allRoutes, castSheetProblems, hopeProblems, validatePlan } from "@/src/story/headless";
import { planningProblems } from "@/src/story/planner";
import { repeatNames as genericRepeatNames } from "@/src/story/planner-generic";
import { checkPlan, hiddenTexts, namedBy, StoryPlan, tellingLine, type Action } from "@/src/story/plan";
import { PlannedStoryV2 } from "@/src/story/plan-v2";
import { repeatNames, repeatProblems, summarise, surname } from "@/src/story/recent";
import { emptyStory, legalActions, reckoning, replayStory, STORY_OPERATION_SCHEMA_VERSION, StoryClosed, StoryOperationRejected, takeAction, type StoryOperation, type StoryOperationBody, type StoryState } from "@/src/story/state";
import { fallbackPick, offerProblem } from "@/src/story/telling/choices";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { storyGlance, storyView, type ReaderStory } from "@/src/story/view";
import { PROTAGONIST } from "@/src/story/terms";
import { createTestDb } from "./test-db";

const started = () => ({ ...emptyStory(), plan: PLAN, settings: SETTINGS });
const ops = (...bodies: StoryOperationBody[]): StoryOperation[] => bodies.map((body, i) => ({ id: randomUUID(), seq: i + 1, body, actor: "test" }));
const offer = (after: number, actions: string[]): StoryOperationBody => ({
  kind: "choice.offer",
  after,
  choices: actions.map((action) => ({ action, label: action, told: action, title: "A title" })),
});
const thread = PLAN.threads[0];
const TRUTH = thread.answer.text;
const MOTIVE = thread.answer.details[0].text;
const REVEAL = thread.outcomes[1].line;
const withThread = (change: (t: typeof thread) => typeof thread): StoryPlan => ({ ...PLAN, threads: [change(thread)] });
const withActions = (change: (a: Action) => Action | null): StoryPlan => ({ ...PLAN, actions: PLAN.actions.flatMap((a) => change(a) ?? []) });

describe("story plan", () => {
  it("rejects a placeholder as the viewpoint name in newly planned stories", () => {
    const telling = { mode: "close" as const, person: "third" as const, viewpoints: [{ name: PROTAGONIST, about: "A visitor." }], span: null };
    const settings = { ...SETTINGS, protagonist: { ...SETTINGS.protagonist, name: PROTAGONIST } };
    expect(planningProblems({ ...PLAN, telling }, settings)).toContain("the first viewpoint must have a real protagonist name, not the placeholder; keep the placeholder in the other story text");
    expect(planningProblems({ ...PLAN, telling: { ...telling, viewpoints: [{ name: "A visitor", about: "A visitor." }] } }, settings)).not.toContain("the first viewpoint must have a real protagonist name, not the placeholder; keep the placeholder in the other story text");
  });

  it("reads a plan stored without a deadline as none, keeps a weekday its chapter's beats name, and rejects one they do not", () => {
    expect(StoryPlan.parse(PLAN).acts[0].deadline ?? null).toBeNull();
    const dated = (deadline: string) => ({ ...PLAN, acts: PLAN.acts.map((a, i) => (i === 0 ? { ...a, deadline } : a)) });
    expect(StoryPlan.parse(dated("Saturday")).acts[0].deadline).toBe("Saturday");
    expect(StoryPlan.safeParse(dated("Friday")).success).toBe(false);
    expect(StoryPlan.safeParse(dated("Soon")).success).toBe(false);
  });

  it("the fixture is a valid plan whose every route reads all three chapters to a whole ending, of every tone", () => {
    expect(StoryPlan.parse(PLAN)).toBeTruthy();
    expect(validatePlan(PLAN, SETTINGS)).toEqual([]);
    const { routes } = allRoutes(PLAN, SETTINGS);
    for (const r of routes) {
      expect(r.chapters, r.actions.join()).toBe(3);
      expect(r.ending, r.actions.join()).not.toBeNull();
    }
    expect(new Set(routes.map((r) => r.ending))).toEqual(new Set(["hopeful", "bittersweet", "dark"]));
  });

  it("decides the tone by rule: whom the protagonist names, whether they pieced it together, and what it cost", () => {
    const ending = (...actions: string[]) => actions.reduce(takeAction, started()).ending;
    // Named the culprit with enough found, one cost paid: hopeful.
    expect(ending("follow-ned", "accuse-hurd")).toBe("hopeful");
    // Named the culprit without enough found: the truth comes out by other means.
    expect(ending("ask-lisle", "accuse-hurd")).toBe("bittersweet");
    // Named no one, with enough found.
    expect(ending("follow-ned", "wait-holmes")).toBe("bittersweet");
    // Named no one, and paid two costs along the way.
    expect(ending("follow-ned", "search-desk")).toBe("bittersweet");
    // Named an innocent person, without enough found.
    expect(ending("ask-lisle", "accuse-lisle")).toBe("dark");
    // Named someone else with enough found, and paid two costs.
    expect(ending("follow-ned", "accuse-ned")).toBe("dark");
    // No first choice ends the story, however much it costs.
    for (const first of ["search-room", "follow-ned", "ask-lisle"]) expect(takeAction(started(), first).ending).toBeNull();
    const costly = withActions((a) => ({ ...a, effects: { ...a.effects, cost: a.effects.cost ?? "It costs something." } }));
    expect(takeAction({ ...started(), plan: costly }, "search-room").ending).toBeNull();
  });

  it("rejects a plan where a route stops short of an ending, or some tone of ending is out of reach", () => {
    // Nothing after chapter 2 is open to a reader who only asked Lisle: that route would stop in chapter 2.
    const stuck = withActions((a) => (a.after === 2 ? { ...a, requires: { reveals: ["green-ink"], flags: [] } } : a));
    expect(allRoutes(stuck, SETTINGS).deadEnds).toContain("route [ask-lisle] stops in chapter 2 with no ending");
    // Two choices after chapter 2, but they come to the same thing, so no offer of them would pass.
    const same = withActions((a) =>
      a.after === 1 || a.key === "search-desk" ? a : a.key === "wait-holmes" ? { ...a, kind: "deed", effects: { ...a.effects, cost: "Hurd sees her wait." } } : null,
    );
    expect(allRoutes(same, SETTINGS).deadEnds).toContain("after chapter 2 via [ask-lisle]: no offer of the legal actions passes the offer checks");
    const weak = withThread((t) => ({ ...t, proofNeeded: 3 }));
    expect(validatePlan(weak, SETTINGS)).toContain("no route reaches a hopeful ending");
    const kind = withActions((a) => (namedBy(a) !== null && namedBy(a) !== "hurd" ? null : a));
    expect(checkPlan(kind)).toContain("no action makes a wrong accusation");
  });

  it("asks every new plan for hope by several routes from more than one first choice, and for plain naming; replay does not", () => {
    expect(planningProblems(PLAN, SETTINGS)).toEqual([]);
    const hopeful = allRoutes(PLAN, SETTINGS).routes.filter((r) => r.ending === "hopeful").map((r) => r.actions.join(" > "));
    expect(hopeful).toEqual(["search-room > accuse-hurd", "follow-ned > accuse-hurd", "follow-ned > green-ink-to-holmes"]);
    // One way fewer to name the culprit: two hopeful routes are not a few.
    const fewer = withActions((a) => (a.key === "green-ink-to-holmes" ? null : a));
    expect(hopeProblems(fewer, SETTINGS)).toEqual(["only 2 route(s) reach a hopeful ending; at least 3 must"]);
    // Following Ned no longer finds enough: hope is open only to a reader who searched the room first.
    const one = withActions((a) => (a.key === "follow-ned" ? { ...a, effects: { ...a.effects, reveals: ["green-ink"] } } : a));
    expect(hopeProblems(one, SETTINGS)).toEqual([
      "only 1 route(s) reach a hopeful ending; at least 3 must",
      'every route to a hopeful ending starts with "search-room"; at least 2 different choices after chapter 1 must keep one open',
    ]);
    // A story already begun on such a plan still replays.
    expect(validatePlan(one, SETTINGS)).toEqual([]);
    expect(replayStory(ops({ kind: "story.start", plan: one, settings: SETTINGS })).plan).toEqual(one);
    // A choice that names someone says so plainly.
    const soft = withActions((a) => (a.key === "accuse-hurd" ? { ...a, label: "Hester asks Mr. Hurd about what she has found" } : a));
    expect(planningProblems(soft, SETTINGS)).toEqual([expect.stringMatching(/^action "accuse-hurd": it names Mr\. Josiah Hurd as the one behind it/)]);
  });

  it("rejects a plan whose choices are not story moments, not a mix, or come to the same thing", () => {
    const warned = withActions((a) => (a.key === "ask-lisle" ? { ...a, label: "Go to Mr. Lisle, at the risk of warning him" } : a));
    expect(checkPlan(warned)).toContain('action "ask-lisle": its label states a risk or a cost; let the story show it');
    const allCourses = withActions((a) => (a.key === "search-room" ? { ...a, kind: "course" } : a));
    expect(checkPlan(allCourses)).toContain("after chapter 1: at least one deed must be open whatever happened before");
    const twins = withActions((a) => (a.key === "wait-holmes" ? { ...a, kind: "deed", effects: { ...a.effects, cost: "Hurd sees her wait." } } : a));
    expect(checkPlan(twins)).toContain('actions "search-desk" and "wait-holmes" lead to the same thing: a choice between them would not matter');
    // Wording, kind and a clue listed twice do not make a different choice.
    const room = PLAN.actions.find((a) => a.key === "search-room")!;
    const echo: StoryPlan = { ...PLAN, actions: [...PLAN.actions, { ...room, key: "search-again", kind: "course", label: "Search the room again", effects: { ...room.effects, reveals: [...room.effects.reveals, "debt-letter"] } }] };
    expect(checkPlan(echo)).toContain('actions "search-room" and "search-again" lead to the same thing: a choice between them would not matter');
    // A flag set by the last choice can be read by nothing, so it changes nothing either.
    const hurd = PLAN.actions.find((a) => a.key === "accuse-hurd")!;
    const flagged: StoryPlan = { ...PLAN, actions: [...PLAN.actions, { ...hurd, key: "accuse-hurd-again", label: "Hester names Mr. Hurd to his face", effects: { ...hurd.effects, flags: ["told"] } }] };
    expect(checkPlan(flagged)).toContain('actions "accuse-hurd" and "accuse-hurd-again" lead to the same thing: a choice between them would not matter');
    const echoed = withActions((a) => (a.key === "ask-lisle" ? { ...a, label: "Follow Ned Kettle, the junior clerk, when he goes out tonight." } : a));
    expect(checkPlan(echoed)).toContain('after chapter 1: two actions have the label "Follow Ned Kettle, the junior clerk, when he goes out tonight."; each must read differently');
  });

  it("rejects a plan that cannot be solved fairly or whose clues cannot be found", () => {
    const unfair: StoryPlan = { ...PLAN, actions: PLAN.actions.filter((a) => namedBy(a) !== "hurd") };
    expect(checkPlan(unfair)).toContain("no action accuses the culprit");
    const hidden: StoryPlan = { ...PLAN, actions: PLAN.actions.map((a) => ({ ...a, effects: { ...a.effects, reveals: a.effects.reveals.filter((c) => c !== "debt-letter") } })) };
    expect(checkPlan(hidden)).toContain('clue "debt-letter" can never be found');
  });

  it("reads nothing nobody writes: a condition on a flag or a reveal that no earlier action sets is an error", () => {
    const early = withActions((a) => (a.key === "search-room" ? { ...a, requires: { reveals: ["green-ink"], flags: [] } } : a));
    expect(checkPlan(early)).toContain('action "search-room": requires a clue nothing earlier finds');
    const flag = withActions((a) => (a.key === "follow-ned" ? { ...a, requires: { reveals: [], flags: ["met"] } } : a));
    expect(checkPlan(flag)).toContain('action "follow-ned": requires a flag nothing earlier sets');
    // A rule the plan itself writes reads the same way: here an outcome that waits on a flag nothing sets.
    const outcome = withThread((t) => ({ ...t, outcomes: [{ ...t.outcomes[0], when: { kind: "flag", key: "never-set" } }, t.outcomes[1]] }));
    expect(checkPlan(outcome)).toContain('a rule of the plan or its genre reads the flag "never-set", which no action sets');
    expect(checkPlan(PLAN)).toEqual([]);
  });

  it("rejects a plan whose early chapters would hand the writer a fixed secret", () => {
    const leaky: StoryPlan = { ...PLAN, acts: [{ ...PLAN.acts[0], mustNot: [TRUTH] }, PLAN.acts[1], PLAN.acts[2]] };
    expect(validatePlan(leaky, SETTINGS).some((p) => p.startsWith("the brief for chapter 1 repeats a fixed secret"))).toBe(true);
    const short: StoryPlan = { ...withThread((t) => ({ ...t, answer: { ...t.answer, details: [{ key: "motive", text: "Hurd did it to repay debts" }, t.answer.details[1]] } })), acts: [{ ...PLAN.acts[0], mustNot: ["Hurd did it to repay debts."] }, PLAN.acts[1], PLAN.acts[2]] };
    expect(validatePlan(short, SETTINGS)).toContain('the brief for chapter 1 repeats a fixed secret: "hurd did it to repay debts"');
    const broken: StoryPlan = { ...short, acts: [{ ...PLAN.acts[0], mustNot: ["Hurd did it\nto repay debts."] }, PLAN.acts[1], PLAN.acts[2]] };
    expect(validatePlan(broken, SETTINGS)).toContain('the brief for chapter 1 repeats a fixed secret: "hurd did it to repay debts"');
    expect(() => replayStory(ops({ kind: "story.start", plan: leaky, settings: SETTINGS }))).toThrow(/fails its checks/);
  });

  it("rejects a cost the writer would be handed before the last chapter if it repeats a fixed secret", () => {
    const told = withActions((a) => (a.key === "search-room" ? { ...a, effects: { ...a.effects, cost: MOTIVE } } : a));
    expect(validatePlan(told, SETTINGS).some((p) => p.startsWith("the brief for chapter 2 repeats a fixed secret"))).toBe(true);
  });

  it("rejects a cast sheet that copies a secret, and reads a stored plan that has no signature", () => {
    expect(castSheetProblems(PLAN)).toEqual([]);
    const sheet: StoryPlan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 2 ? { ...c, sheet: `${c.sheet} ${TRUTH}` } : c)) };
    expect(castSheetProblems(sheet)[0]).toMatch(/^a cast sheet, an action.s label or the cover repeats a fixed secret/);
    const labelled: StoryPlan = { ...PLAN, actions: PLAN.actions.map((a, i) => (i === 0 ? { ...a, label: `${a.label}. ${TRUTH}` } : a)) };
    expect(castSheetProblems(labelled)[0]).toMatch(/^a cast sheet, an action's label or the cover repeats/);
    const covered: StoryPlan = { ...PLAN, blurb: `${PLAN.blurb} ${TRUTH}` };
    expect(castSheetProblems(covered)[0]).toMatch(/^a cast sheet, an action's label or the cover repeats/);
    const { signature, ...stored } = PLAN;
    expect(signature).not.toBeNull();
    expect(StoryPlan.parse(stored).signature).toBeNull();
  });

  it("says how a story is told as plan data: old plans load without it, and one function words it for readers", () => {
    const { blurb, stakes, telling, ...stored } = PLAN;
    expect([blurb, stakes, telling].every((x) => x)).toBe(true);
    expect(StoryPlan.parse(stored)).toMatchObject({ blurb: null, stakes: null, telling: null });
    expect(tellingLine(PLAN.telling!)).toBe("Through Hester Dunn’s eyes");
    expect(PlannedStoryV2.safeParse({ ...PLAN_V2, telling: null }).success).toBe(false);
    expect(PlannedStoryV2.safeParse(PLAN_V2).success).toBe(true);
    // One viewpoint for "close"; the viewpoint is not in the cast.
    const two = { ...PLAN, telling: { ...PLAN.telling!, viewpoints: [...PLAN.telling!.viewpoints, { name: "Ada Quill", about: "A typist." }] } };
    expect(checkPlan(two)).toContain('a story told "close" has exactly 1 viewpoint');
    const inCast = { ...PLAN, telling: { ...PLAN.telling!, viewpoints: [{ name: "Ned Kettle", about: "A man." }] } };
    expect(checkPlan(inCast).some((p) => p.includes("is in the cast"))).toBe(true);
  });

  it("rejects a plan that reuses an invented surname or the same kind of wrong as a recent plan", () => {
    expect(surname("Mrs. Eliza Pike")).toBe("pike");
    expect(surname("Mr. Hurd's")).toBe("hurd");
    const recent = [summarise({ ...PLAN, title: "The Lost Deed", signature: { crime: "forgery", hiding: "on-a-person" } }), summarise({ ...PLAN, title: "The Old Drawer", signature: null })];
    // Hurd, Lisle and Ned Kettle are invented in the fixture, so every one of them is a repeat; Holmes and Watson are the world's own.
    const problems = repeatProblems(PLAN, recent);
    // The viewpoint character is invented too.
    expect(problems.filter((p) => p.startsWith("the invented character")).length).toBe(PLAN.cast.filter((c) => c.worldName === null).length + 1);
    expect(problems.some((p) => p.includes("Holmes"))).toBe(false);
    const fresh = {
      ...PLAN,
      cast: PLAN.cast.map((c, i) => (c.worldName === null ? { ...c, name: `Mr. Unused${"abcdefgh"[i]}` } : c)),
      telling: { ...PLAN.telling!, viewpoints: [{ name: "Miss Fresh Newcomer", about: "A clerk." }] },
    };
    expect(repeatProblems(fresh, recent)).toEqual([]);
    expect(repeatProblems({ ...fresh, signature: { crime: "forgery", hiding: "on-a-person" } }, recent)[0]).toMatch(/repeats the recent plan "The Lost Deed"/);
    expect(repeatProblems({ ...fresh, signature: { crime: "forgery", hiding: "outdoors" } }, recent)[0]).toMatch(/same kind of wrong \(forgery\) as the latest plan/);
  });

  it("does not count a world character told through as invented, so a recent plan's use of them is no repeat; an invented person may not reuse a recent surname", () => {
    const world = PLAN.cast.filter((c) => c.worldName !== null);
    const told = (viewpoints: { name: string; about: string }[], cast = world): StoryPlan => ({ ...PLAN, cast, signature: null, telling: { mode: "alternating", person: "third", span: null, viewpoints } });
    const recent = [summarise(told([{ name: "Ada Quill", about: "A typist." }, { name: "Dr. Watson", about: "A physician." }]))];
    expect(recent[0].invented).toEqual(["Ada Quill"]);
    expect(repeatNames(told([{ name: "Eve Lark", about: "A clerk." }, { name: "Dr. Watson", about: "A physician." }]), recent)).toEqual([]);
    const quill = told([{ name: "Eve Lark", about: "A clerk." }, { name: "Dr. Watson", about: "A physician." }], [...world, { ...PLAN.cast[2], key: "quill", name: "Mr. Tom Quill", worldName: null }]);
    expect(repeatNames(quill, recent)).toEqual([expect.stringMatching(/^the invented character "Mr\. Tom Quill" has a surname used in the recent plan /)]);
    const blank = told([{ name: "Eve Lark", about: "A clerk." }], [...world, { ...PLAN.cast[2], key: "lark", name: "Eve Lark", worldName: "" }]);
    expect(summarise(blank).invented).toContain("Eve Lark");
  });

  it("does not treat the shelf protagonist placeholder as an invented surname in either genre", () => {
    const plan = { ...PLAN, telling: { ...PLAN.telling!, viewpoints: [{ name: "{{protagonist}}", about: "A clerk." }] } };
    const recent = [{ ...summarise(PLAN), invented: ["{{protagonist}}", "Mrs. Hurd"], crime: null }];
    expect(summarise(plan).invented).not.toContain("{{protagonist}}");
    for (const problems of [repeatProblems(plan, recent), genericRepeatNames(plan, recent)]) {
      expect(problems.some((p) => p.includes("{{protagonist}}"))).toBe(false);
      expect(problems.some((p) => p.includes("Hurd"))).toBe(true);
    }
  });
});

describe("story state", () => {
  const log = ops({ kind: "story.start", plan: PLAN, settings: SETTINGS }, offer(1, ["search-room", "follow-ned"]), { kind: "choice.make", after: 1, action: "follow-ned" });

  it("only offered, legal choices can be made, and replay gives the same state", () => {
    const state = replayStory(log);
    expect(state).toEqual(replayStory(log));
    expect(state.chapter).toBe(2);
    expect(state.reveals.sort()).toEqual(["green-ink", "unbolted-door"]);
    expect(() => replayStory(ops(...log.map((o) => o.body), offer(2, ["accuse-hurd", "search-room"])))).toThrow(StoryOperationRejected);
    expect(() => replayStory(ops(log[0].body, offer(1, ["search-room", "follow-ned"]), { kind: "choice.make", after: 1, action: "ask-lisle" }))).toThrow(/not offered/);
    expect(() => replayStory(ops(log[0].body, offer(1, ["search-room", "follow-ned"]), offer(1, ["search-room", "ask-lisle"])))).toThrow(/already offered/);
    expect(() => replayStory(ops(log[0].body, offer(1, ["green-ink-to-holmes", "ask-lisle"])))).toThrow(/not a legal action/);
  });

  it("offers a mix of story moments that each matter and lead on, and never gives the answer away", () => {
    const toTwo = log.map((o) => o.body);
    const at = (plan: StoryPlan, made: string[]) => made.reduce(takeAction, { ...started(), plan });
    // Deeds and courses together, while both are open.
    expect(() => replayStory(ops(log[0].body, offer(1, ["follow-ned", "ask-lisle"])))).toThrow(/the offer has no deed/);
    expect(() => replayStory(ops(...toTwo, offer(2, ["accuse-hurd", "accuse-lisle", "search-desk"])))).toThrow(/the offer has no course/);
    // The reader may always name whom they suspect, and the culprit is never the only one to name.
    const viaLisle = [log[0].body, offer(1, ["search-room", "ask-lisle"]), { kind: "choice.make", after: 1, action: "ask-lisle" } as StoryOperationBody];
    expect(() => replayStory(ops(...viaLisle, offer(2, ["accuse-lisle", "wait-holmes", "search-desk"])))).toThrow(/no way to name the culprit/);
    const noHarm = withActions((a) => (namedBy(a) && namedBy(a) !== "hurd" ? { ...a, effects: { ...a.effects, cost: null } } : a));
    expect(offerProblem(at(noHarm, ["follow-ned"]), ["accuse-hurd", "wait-holmes"])).toBe("the offer leaves the culprit as the only one to accuse");
    expect(replayStory(ops(...toTwo, offer(2, ["accuse-hurd", "green-ink-to-holmes", "accuse-ned", "wait-holmes"]))).offered[2]).toHaveLength(4);
    // Two choices that come to the same thing are one choice.
    const twins = withActions((a) => (a.key === "wait-holmes" ? { ...a, kind: "deed", effects: { ...a.effects, cost: "Hurd sees her wait." } } : a));
    expect(offerProblem(at(twins, ["follow-ned"]), ["accuse-hurd", "accuse-lisle", "search-desk", "wait-holmes"])).toBe("two offered choices come to the same thing");
    // An offer may not take away the last way to an ending the reader could still reach.
    const moved = withActions((a) =>
      a.key === "search-room" ? { ...a, effects: { ...a.effects, reveals: ["unbolted-door"] } } : a.key === "follow-ned" ? { ...a, effects: { ...a.effects, reveals: [...a.effects.reveals, "debt-letter"] } } : a,
    );
    expect(offerProblem(at(moved, []), ["search-room", "ask-lisle"])).toBe("the offer takes away every way to a hopeful ending");
    expect(offerProblem(at(moved, []), ["search-room", "follow-ned", "ask-lisle"])).toBeNull();
    // A choice that would leave the next chapter without a real choice is not offered.
    const narrow = withActions((a) => (a.after === 2 && a.key !== "accuse-hurd" ? { ...a, requires: { reveals: ["debt-letter"], flags: [] } } : a));
    expect(offerProblem(at(narrow, []), ["search-room", "follow-ned"])).toBe('"follow-ned" leads to a chapter with no real choice after it');
  });

  it("code's own offer passes the same checks at every chapter of every route", () => {
    const walk = (state: StoryState) => {
      if (state.ending) return;
      const picked = fallbackPick(state).map((a) => a.key);
      expect(offerProblem(state, picked), `after chapter ${state.chapter}`).toBeNull();
      for (const a of picked) walk(takeAction(state, a));
    };
    walk(started());
  });
});

describe("director", () => {
  const secretTexts = hiddenTexts(PLAN);

  it("keeps the fixed secrets out of every brief before the last chapter", () => {
    const one = started();
    const two = takeAction(one, "follow-ned");
    for (const state of [one, two]) {
      const brief = JSON.stringify(briefFor(state));
      for (const secret of secretTexts) expect(brief).not.toContain(secret);
    }
    expect(briefFor(two).must[0]).toBe(PLAN.actions.find((a) => a.key === "follow-ned")!.outcome);
    expect(briefFor(two).present).toEqual(["Hester Dunn", "Mr. Edmund Lisle", "Ned Kettle"]);
  });

  it("carries what a choice cost into the chapters after it, to be felt and never stated as a cost", () => {
    const cost = PLAN.actions.find((a) => a.key === "search-room")!.effects.cost!;
    const two = takeAction(started(), "search-room");
    expect(briefFor(two).chapter).toEqual({ number: 2, of: 3 });
    expect(briefFor(two).must.some((m) => m.includes(cost) && m.includes("rather than stated"))).toBe(true);
    const three = takeAction(two, "wait-holmes");
    expect(briefFor(three).should.some((m) => m.includes(cost))).toBe(true);
    expect(briefFor(three).must.some((m) => m.includes(cost))).toBe(true);
  });

  it("gives every last chapter the truth, its tone's ending, a closing passage and no hook", () => {
    for (const route of allRoutes(PLAN, SETTINGS).routes) {
      const end = route.actions.reduce(takeAction, started());
      const brief = briefFor(end);
      const must = brief.must.join(" ");
      expect(brief.chapter).toEqual({ number: 3, of: 3 });
      expect(must, route.actions.join()).toContain(TRUTH);
      expect(must).toContain(PLAN.endings[end.ending!]);
      expect(must).toContain(EPILOGUE_MARK);
      expect(brief.hook).toMatch(/No hook/);
    }
    const unpieced = briefFor(takeAction(takeAction(started(), "ask-lisle"), "accuse-hurd")).must.join(" ");
    expect(unpieced).toContain(REVEAL);
    const pieced = briefFor(takeAction(takeAction(started(), "follow-ned"), "accuse-hurd")).must.join(" ");
    expect(pieced).not.toContain(REVEAL);
    const wronged = briefFor(takeAction(takeAction(started(), "ask-lisle"), "accuse-lisle")).must.join(" ");
    expect(wronged).toContain("Mr. Edmund Lisle, whom Hester Dunn named, is shown not to be the one behind it");
  });

  it("closes only on the people this route brought into the story, and those its own brief names", () => {
    const pike = { key: "pike", name: "Mr. Alfred Pike", part: "a stationer in Holborn", sheet: "A stout man who sells ink.", worldName: null, age: "adult" as const, role: null };
    const plan: StoryPlan = { ...PLAN, cast: [...PLAN.cast, pike] };
    const closing = (...actions: string[]) => briefFor(actions.reduce(takeAction, { ...started(), plan })).must.find((m) => m.startsWith("Close with"))!;
    // Nobody in the story brings Mr. Pike onto the page, so he gets no closing line.
    for (const route of allRoutes(plan, SETTINGS).routes) expect(closing(...route.actions), route.actions.join()).not.toMatch(/Pike/);
    // Whom the last chapter must tell of (the truth names Ned Kettle and Dr. Roylott) is on its page, so is closed on.
    expect(closing("ask-lisle", "accuse-lisle")).toMatch(/Kettle/);
    expect(closing("follow-ned", "accuse-hurd")).toMatch(/Kettle/);
    // Sharing the protagonist's surname is no mention.
    const dunn: StoryPlan = { ...plan, cast: [...plan.cast, { ...pike, key: "dunn", name: "Mr. Alfred Dunn" }] };
    expect(briefFor(["ask-lisle", "accuse-lisle"].reduce(takeAction, { ...started(), plan: dunn })).must.find((m) => m.startsWith("Close with"))).not.toMatch(/Alfred/);
    // Someone the plan puts in the cast and the brief names is closed on.
    const named = { ...plan, acts: [plan.acts[0], plan.acts[1], { ...plan.acts[2], beats: [...plan.acts[2].beats, "Mr. Pike delivers a bill."] }] } as StoryPlan;
    expect(briefFor(["ask-lisle", "accuse-lisle"].reduce(takeAction, { ...started(), plan: named })).must.find((m) => m.startsWith("Close with"))).toMatch(/Pike/);
  });
});

describe("story store", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
  });
  afterAll(async () => drop());

  it("appends a batch whole or not at all, and keeps the log append-only", async () => {
    const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await expect(appendStoryOperations(db, id, [offer(1, ["search-room", "ask-lisle"]), offer(1, ["search-room", "follow-ned"])], "test")).rejects.toThrow(
      /already offered/,
    );
    expect((await loadStory(db, id)).seq).toBe(1);
    const state = await appendStoryOperations(db, id, [offer(1, ["search-room", "ask-lisle"]), { kind: "choice.make", after: 1, action: "ask-lisle" }], "test");
    expect(state.chapter).toBe(2);
    expect(await loadStory(db, id)).toEqual(state);
    await expect(sql`delete from story_operation where story_id = ${id}`.execute(db)).rejects.toThrow(/append-only/);
  });

  it("reads a stored version-2 log through fromV2, continues it under version 3, and never rewrites what was stored", async () => {
    const stored = [
      { kind: "story.start", plan: PLAN_V2, settings: SETTINGS },
      { kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map((action) => ({ action, label: action, told: action, title: "A title" })) },
      { kind: "choice.make", after: 1, action: "follow-ned" },
    ];
    const id = randomUUID();
    await db.insertInto("story").values({ id, world_id: worldId }).execute();
    await db
      .insertInto("story_operation")
      .values(stored.map((body, i) => ({ story_id: id, seq: i + 1, id: randomUUID(), kind: body.kind, schema_version: 2, payload: JSON.stringify(body), actor: "test" })))
      .execute();
    const state = await loadStory(db, id);
    expect(state.plan!.genre).toEqual({ id: "mystery", version: 1 });
    expect(state.plan!.threads.map((t) => [t.key, t.answer.target])).toEqual([["whodunit", "hurd"]]);
    expect([state.chapter, state.reveals.sort()]).toEqual([2, ["green-ink", "unbolted-door"]]);
    const next = await appendStoryOperations(db, id, [offer(2, ["accuse-hurd", "wait-holmes", "accuse-lisle"])], "test");
    expect(next.offered[2]).toHaveLength(3);
    const rows = await db.selectFrom("story_operation").select(["seq", "schema_version", "payload"]).where("story_id", "=", id).orderBy("seq").execute();
    expect(rows.map((r) => Number(r.schema_version))).toEqual([2, 2, 2, STORY_OPERATION_SCHEMA_VERSION]);
    expect(STORY_OPERATION_SCHEMA_VERSION).toBe(3);
    // The stored plan is still the version-2 plan, secrets and clues as it was written.
    expect(rows[0].payload).toEqual(JSON.parse(JSON.stringify(stored[0])));
    expect((await storyView(db, id))!.closed).toBe(false);
    // A new story is stored as version 3, with threads and no culprit.
    const fresh = await createStory(db, worldId, { kind: "story.start", plan: PLAN_V2 as unknown as StoryPlan, settings: SETTINGS }, "test");
    const first = await db.selectFrom("story_operation").select(["schema_version", "payload"]).where("story_id", "=", fresh).executeTakeFirstOrThrow();
    expect(Number(first.schema_version)).toBe(3);
    expect(Object.keys((first.payload as { plan: object }).plan)).toContain("genre");
  });

  it("reads a story begun under the old rules as far as it was written, and never continues it", async () => {
    // The old rules' plan, as it was stored: risks, a danger limit, five endings.
    const old = {
      ...PLAN_V2,
      actions: PLAN_V2.actions.map((a) => ({ ...a, kind: undefined, risk: "A risk.", effects: { clues: a.effects.clues, flags: a.effects.flags, danger: a.key === "search-room" ? 2 : 0 } })),
      dangerLimit: 2,
      endings: { solved: "Solved.", unproven: "Unproven.", wrong: "Wrong.", escaped: "Escaped.", caught: "Hester is caught. Holmes is too late." },
    };
    const id = randomUUID();
    await db.insertInto("story").values({ id, world_id: worldId }).execute();
    const bodies = [
      { kind: "story.start", plan: old, settings: SETTINGS },
      { kind: "choice.offer", after: 1, choices: ["search-room", "ask-lisle"].map((action) => ({ action, label: action, risk: "A risk.", told: `Hester did ${action}.` })) },
      { kind: "choice.make", after: 1, action: "search-room" },
    ];
    await db
      .insertInto("story_operation")
      .values(bodies.map((body, i) => ({ story_id: id, seq: i + 1, id: randomUUID(), kind: body.kind, schema_version: 1, payload: JSON.stringify(body), actor: "test" })))
      .execute();
    await db
      .insertInto("story_chapter")
      .values([
        { story_id: id, number: 1, branch: "", brief: "{}", title: "One", paragraphs: JSON.stringify(["The first."]), complete: true },
        { story_id: id, number: 2, branch: "search-room", brief: "{}", title: "Two", paragraphs: JSON.stringify(["The second.", "* * *", "After."]), complete: true },
      ])
      .execute();
    await expect(loadStory(db, id)).rejects.toThrow(StoryClosed);
    await expect(appendStoryOperations(db, id, [{ kind: "choice.make", after: 2, action: "accuse-hurd" }], "test")).rejects.toThrow(StoryClosed);
    const view = (await storyView(db, id))!;
    expect(view.closed).toBe(true);
    expect(view.chapters.map((c) => [c.title, c.paragraphs.map((p) => p.text), c.choices])).toEqual([
      ["One", ["The first."], []],
      ["Two", ["The second."], []],
    ]);
    expect(view.chapters[0].chosen).toEqual({ id: "search-room", told: "Hester did search-room." });
    // It reached the old rules' early ending: shown as it was written, as the tone it amounts to.
    expect(view.ending).toEqual({ tone: "dark", line: "Hester is caught.", epilogue: [{ id: "2.e1", text: "After." }] });
    // Your books reads the same progress as the reading view, and none of the text: the target, each chapter's completeness and choice, and the ending line.
    const shown = (story: ReaderStory) => ({ target: story.target, chapters: story.chapters.map((c) => ({ number: c.number, complete: c.complete, chosen: c.chosen && { id: c.chosen.id } })), ending: story.ending && { line: story.ending.line } });
    expect(await storyGlance(db, id)).toEqual(shown(view));
    // Had its last chapter been left unfinished, everything stored is still there to read, and no ending is claimed.
    await db.updateTable("story_chapter").set({ complete: false }).where("story_id", "=", id).where("number", "=", 2).execute();
    const unfinished = (await storyView(db, id))!;
    expect(unfinished.chapters[1].paragraphs.map((p) => p.text)).toEqual(["The second.", "* * *", "After."]);
    expect(unfinished.ending).toBeNull();
    expect(await storyGlance(db, id)).toEqual(shown(unfinished));
  });
});

describe("paired routes: a changed choice, with everything else held", () => {
  // What the reader perceives, from structure only: what is known and paid, whom the protagonist named, which choices stay open, how it ends.
  const perceived = (s: StoryState) =>
    JSON.stringify({
      chapter: s.chapter,
      reveals: [...s.reveals].sort(),
      flags: [...s.flags].sort(),
      standings: s.standings,
      costs: reckoning(s).costs,
      threads: reckoning(s).threads,
      next: legalActions(s).map((a) => a.key),
      ending: s.ending,
    });
  // The same continuation on both sides of a change: the first legal action in plan order, one state at a time, to the ending.
  const continuation = (s: StoryState): StoryState[] => {
    const states = [s];
    let t = s;
    while (!t.ending && legalActions(t).length) {
      t = takeAction(t, legalActions(t)[0].key);
      states.push(t);
    }
    return states;
  };
  // Where a choice leads: its own place, or the next chapter's when it has none.
  const sceneOf = (s: StoryState, key: string) => {
    const act = legalActions(s).find((x) => x.key === key)!;
    return act.place ?? s.plan!.acts[act.after]?.place ?? null;
  };
  // A brief in two parts. Wording: the acknowledgment (`must[0]`) and the callbacks (`should`, `may`); `should` also holds the bond lines. Structure: every other field: the setting, who is on stage, the chapter, the rest of the beats.
  const briefParts = (s: StoryState) => {
    const { must, should, may, ...structure } = briefFor(s);
    return { wording: JSON.stringify([must[0], should, may]), structure: JSON.stringify([structure, must.slice(1)]) };
  };
  // Cosmetic: the same scene, reader-visible record and briefs all the way to the ending. Wording: only the acknowledgment or a callback differs. Consequential: the scene, the record or any other part of a brief differs, including who is on stage.
  const verdict = (s: StoryState, a: string, b: string): "cosmetic" | "wording" | "consequential" => {
    if (sceneOf(s, a) !== sceneOf(s, b)) return "consequential";
    const [x, y] = [continuation(takeAction(s, a)), continuation(takeAction(s, b))];
    if (x.length !== y.length || x.some((t, i) => perceived(t) !== perceived(y[i]))) return "consequential";
    const [px, py] = [x.map(briefParts), y.map(briefParts)];
    if (px.some((p, i) => p.structure !== py[i].structure)) return "consequential";
    return px.some((p, i) => p.wording !== py[i].wording) ? "wording" : "cosmetic";
  };
  // Checks from P3-03a that the offline rubric does not inspect: a verdict is conditional on them, so they are unknown, not clean.
  const NOT_INSPECTED = ["prose of the acknowledgment and callbacks: is the consequence observable to a reader", "whether the people are known to the reader; names, amounts and viewpoint in prose", "the ending resolves the central question once; no later-chapter text before its choice", "leaks, rating breaches and safety (Q1 blocker); dead ends are not counted"];
  // At most `cap` distinct states are walked. A state met past the cap is uncovered: reported with the path that first reached it, its ending, and the choices it would offer.
  const rubric = (plan: StoryPlan, cap = Infinity) => {
    const seen = new Set<string>();
    const exercised = new Set<string>();
    const frontier = new Map<string, { path: string[]; ending: StoryState["ending"]; unvisited: string[] }>();
    const unavailable = new Map<string, { chapter: number; action: string; unmet: string[] }>();
    const pairs = { cosmetic: 0, wording: 0, consequential: 0 };
    const walk = (s: StoryState, path: string[]) => {
      const key = perceived(s);
      if (seen.has(key)) return;
      const keys = legalActions(s).map((a) => a.key);
      if (seen.size >= cap) {
        if (!frontier.has(key)) frontier.set(key, { path, ending: s.ending, unvisited: keys });
        return;
      }
      seen.add(key);
      for (const c of plan.actions) {
        if (c.after !== s.chapter || keys.includes(c.key)) continue;
        const unmet = [...c.requires.reveals.filter((r) => !s.reveals.includes(r)).map((r) => `reveal ${r}`), ...c.requires.flags.filter((f) => !s.flags.includes(f)).map((f) => `flag ${f}`)];
        const entry = { chapter: s.chapter, action: c.key, unmet: unmet.length ? unmet : ["refused by a genre rule"] };
        unavailable.set(JSON.stringify(entry), entry);
      }
      keys.forEach((a, i) => keys.slice(i + 1).forEach((b) => pairs[verdict(s, a, b)]++));
      for (const a of keys) {
        exercised.add(a);
        walk(takeAction(s, a), [...path, a]);
      }
    };
    walk({ ...emptyStory(), plan, settings: SETTINGS }, []);
    return { visited: seen.size, exhausted: frontier.size > 0, frontier: [...frontier.values()], exercised, unavailable: [...unavailable.values()], pairs, unknown: NOT_INSPECTED };
  };

  it("holds the opening, changes one legal choice, and separates cosmetic, wording, consequential and unavailable choices", () => {
    const opening = { ...emptyStory(), plan: PLAN, settings: SETTINGS };
    expect(verdict(opening, "search-room", "follow-ned")).toBe("consequential");
    expect(verdict(opening, "search-room", "ask-lisle")).toBe("consequential");
    // Mechanically distinct, writer-identical: another key and a clue listed twice; label, outcome, scene, cost and ending are the same.
    const room = PLAN.actions.find((a) => a.key === "search-room")!;
    const twinOf = (change: Partial<Action>) => ({ ...opening, plan: { ...PLAN, actions: [...PLAN.actions, { ...room, key: "search-again", ...change }] } });
    expect(verdict(twinOf({ effects: { ...room.effects, reveals: [...room.effects.reveals, ...room.effects.reveals] } }), "search-room", "search-again")).toBe("cosmetic");
    // The same choice in other words: the acknowledgment reaches the writer, so it is wording.
    expect(verdict(twinOf({ label: "Hester searches the room once more", outcome: "Hester searches the copying-room again, slowly." }), "search-room", "search-again")).toBe("wording");
    // The same choice with another cost: the cost is carried into the later chapters, so it is consequential.
    expect(verdict(twinOf({ effects: { ...room.effects, cost: "Mr. Hurd sees her at the copying-room door." } }), "search-room", "search-again")).toBe("consequential");
    // Who is on stage is structure, not wording: the same choice with another cast member present is consequential.
    expect(verdict(twinOf({ present: ["roylott", "ned"] }), "search-room", "search-again")).toBe("consequential");
    const base = rubric(PLAN);
    expect(base.exhausted).toBe(false);
    expect(base.pairs.cosmetic).toBe(0);
    expect([...base.exercised].sort()).toEqual(PLAN.actions.map((a) => a.key).sort());
    expect(base.unavailable).toContainEqual({ chapter: 2, action: "green-ink-to-holmes", unmet: ["reveal green-ink"] });
  });
});
