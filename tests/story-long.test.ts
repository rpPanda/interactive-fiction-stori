import { describe, expect, it } from "vitest";
import { syntheticPlan } from "@/fixtures/stories/long";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { briefFor } from "@/src/story/director";
import { allRoutes, describePlan, exploreStates, hopeProblems, MAX_STATES, playthroughs, TOO_BRANCHED, validatePlan } from "@/src/story/headless";
import { ENDING_KINDS, lastChoice, namedBy, type Action, type EndingKind, type StoryPlan } from "@/src/story/plan";
import { acceptedOffers, emptyStory, heavyCosts, hopefulOffer, legalActions, maxChoices, reckoning, takeAction, type StoryState } from "@/src/story/state";

const start = (plan: StoryPlan): StoryState => ({ ...emptyStory(), plan, settings: SETTINGS });
/** Takes the open deed after every chapter, up to and including the choice after `through`. */
const deeds = (plan: StoryPlan, through: number) =>
  Array.from({ length: through }, (_, i) => `c${i + 1}-deed`).reduce((state, key) => takeAction(state, key), start(plan));
const withActions = (plan: StoryPlan, change: (a: Action) => Action): StoryPlan => ({ ...plan, actions: plan.actions.map(change) });

const medium = syntheticPlan("medium");
const novel = syntheticPlan("novel");

/** Every route, one at a time, from a state: the slow way to count what exploreStates counts on the graph. */
function countRoutes(state: StoryState, counts: Record<EndingKind, number>) {
  if (state.ending) counts[state.ending]++;
  else for (const a of legalActions(state)) countRoutes(takeAction(state, a.key), counts);
  return counts;
}

describe("long stories: checking a plan on its state graph", () => {
  it("the synthetic medium and novel plans are valid, reach every tone and keep hope open by several routes from several openings", () => {
    for (const plan of [medium, novel]) {
      expect(validatePlan(plan, SETTINGS), plan.title).toEqual([]);
      expect(hopeProblems(plan, SETTINGS), plan.title).toEqual([]);
      expect(plan.acts.length).toBe(plan.length === "novel" ? 20 : 10);
    }
    const began = performance.now();
    const found = exploreStates(novel, SETTINGS);
    expect(performance.now() - began).toBeLessThan(2000);
    expect(found.tones).toEqual(new Set(ENDING_KINDS));
    expect(found.deadEnds).toEqual([]);
    expect(found.terminalWrongLength).toEqual([]);
    expect(found.states).toBeLessThan(10_000);
    // Millions of routes, counted and not listed.
    expect(found.routesByTone.hopeful).toBeGreaterThan(1_000_000);
    expect(Object.values(found.openings).filter((n) => n > 0).length).toBeGreaterThanOrEqual(2);
    expect(describePlan(novel, SETTINGS)).toMatch(/20 chapters \(novel\)[\s\S]*states visited[\s\S]*routes by tone: hopeful \d+, bittersweet \d+, dark \d+[\s\S]*no dead ends/);
    expect(() => allRoutes(novel, SETTINGS)).toThrow(/use exploreStates/);
  });

  it("counts routes on the graph as listing them does, whatever the signature leaves out", () => {
    const counts = countRoutes(start(medium), { hopeful: 0, bittersweet: 0, dark: 0 });
    expect(exploreStates(medium, SETTINGS).routesByTone).toEqual(counts);
    const short = exploreStates(PLAN, SETTINGS);
    const listed = allRoutes(PLAN, SETTINGS).routes;
    for (const kind of ENDING_KINDS) expect(short.routesByTone[kind]).toBe(listed.filter((r) => r.ending === kind).length);
  });

  it("catches a dead end, an action nothing can unlock, and hope that rests on one first choice, on a long plan", () => {
    // After chapter 7 every action needs a clue some readers never found, so those readers are stranded in chapter 7.
    const stuck = withActions(novel, (a) => (a.after === 7 ? { ...a, requires: { reveals: ["unbolted-door"], flags: [] } } : a));
    expect(exploreStates(stuck, SETTINGS).deadEnds).toContainEqual(expect.stringMatching(/^route \[.*\] stops in chapter 7 with no ending$/));
    const locked = withActions(novel, (a) => (a.key === "c3-gated" ? { ...a, requires: { reveals: ["green-wrapper"], flags: [] } } : a));
    // The read-without-write lint finds it before any walk: nothing earlier than chapter 3 finds that clue.
    expect(validatePlan(locked, SETTINGS)).toEqual(['action "c3-gated": requires a clue nothing earlier finds']);
    // Every clue is needed to piece it together, and only the first deed finds the first one.
    const narrow = withActions({ ...novel, threads: [{ ...novel.threads[0], proofNeeded: 6 }] }, (a) => (a.key === "c2-course" ? { ...a, effects: { ...a.effects, reveals: a.effects.reveals.filter((c) => c !== "unbolted-door") } } : a));
    expect(hopeProblems(narrow, SETTINGS)).toEqual([expect.stringMatching(/^every route to a hopeful ending starts with "c1-deed"/)]);
    // Costs on everything: the heavy threshold is passed on every route.
    const grim = withActions(novel, (a) => ({ ...a, effects: { ...a.effects, cost: a.effects.cost ?? "It weighs on her." } }));
    expect(validatePlan(grim, SETTINGS)).toContain("no route reaches a hopeful ending");
  });

  it("gives up with one problem when a plan has more states than can be checked", () => {
    const found = exploreStates(novel, SETTINGS, 100);
    expect(found.states).toBe(100);
    expect(found.deadEnds).toEqual([TOO_BRANCHED]);
    expect(MAX_STATES).toBe(50_000);
  });
});

describe("long stories: the rules scale with the length", () => {
  it("ends the story with the choice after the second to last chapter, and not before", () => {
    for (const plan of [medium, novel]) {
      const last = lastChoice(plan);
      expect(last).toBe(plan.acts.length - 1);
      for (let n = 1; n < last; n++) expect(deeds(plan, n).ending, `after chapter ${n}`).toBeNull();
      const done = takeAction(deeds(plan, last - 1), "name-hurd");
      expect(done.ending).not.toBeNull();
      expect(done.chapter).toBe(plan.acts.length);
      expect(legalActions(done)).toEqual([]);
    }
  });

  it("darkens the ending at 2 costs in a short story, 4 in a medium one and 7 in a novel; and offers 4 choices, then 3", () => {
    expect([PLAN, medium, novel].map(heavyCosts)).toEqual([2, 4, 7]);
    expect([PLAN, medium, novel].map(maxChoices)).toEqual([4, 3, 3]);
    for (const plan of [PLAN, medium, novel]) {
      const threshold = heavyCosts(plan);
      const costly = plan.actions.filter((a) => a.effects.cost && namedBy(a) === null);
      const name = plan.actions.find((a) => namedBy(a) === plan.threads[0].answer.target)!;
      const reveals = plan.threads[0].reveals.map((r) => r.key);
      const toneAfter = (costs: number) => reckoning({ plan, chosen: [...costly.slice(0, costs), name].map((a) => ({ after: a.after, action: a.key })), reveals, flags: [], standings: [] }).tone;
      expect(toneAfter(threshold - 1)).toBe("hopeful");
      expect(toneAfter(threshold)).toBe("bittersweet");
    }
    const mid = deeds(novel, 10);
    const offers = [...acceptedOffers(mid)];
    expect(offers.length).toBeGreaterThan(0);
    expect(Math.max(...offers.map((o) => o.length))).toBe(3);
    expect(hopefulOffer(mid)?.length).toBe(3);
  });
});

describe("long stories: the director's brief", () => {
  it("calls back the last four choices and up to two older ones whose cost is still felt, and says where the story turns", () => {
    // The deeds after chapters 3, 6 and 9 carry a cost. Chapter 12 has ten earlier choices; the last four are called back, and the costs of 3 and 6.
    const brief = briefFor(deeds(novel, 11));
    const callbacks = brief.should.filter((s) => /^(Chosen earlier|A callback)/.test(s));
    const label = (n: number) => novel.actions.find((a) => a.key === `c${n}-deed`)!.label;
    expect(callbacks).toHaveLength(6);
    [3, 6, 7, 8, 9, 10].forEach((n, i) => expect(callbacks[i]).toContain(label(n)));
    expect(callbacks[0]).toMatch(/Its cost is still felt/);
    expect(callbacks[1]).toMatch(/Its cost is still felt/);
    expect(brief.part).toEqual({ title: "Upper Swandam Lane", number: 4, of: 6, purpose: expect.stringContaining("The trail leaves the shop") });
    expect(brief.should.some((s) => /^This chapter (opens|closes)/.test(s))).toBe(false);
    // Chapter 11 opens the fourth part of six, and chapter 14 closes it.
    expect(briefFor(deeds(novel, 10)).should.filter((s) => s.startsWith('This chapter opens a new part of the story ("Upper Swandam Lane")'))).toHaveLength(1);
    expect(briefFor(deeds(novel, 13)).should).toContainEqual(expect.stringMatching(/^This chapter closes a part: land what it was for: /));
    // The first chapter has no earlier choices, and the first part is not a turn.
    const first = briefFor(start(novel));
    expect(first.part?.number).toBe(1);
    expect(first.should).toEqual([]);
    expect(briefFor(takeAction(deeds(novel, 18), "name-hurd")).chapter).toEqual({ number: 20, of: 20 });
  });

  it("is what it was for a three-chapter story: no part, and every earlier choice called back", () => {
    const first = briefFor(start(PLAN));
    expect(first).toMatchObject({ chapter: { number: 1, of: 3 }, must: PLAN.acts[0].beats, should: [], hook: PLAN.acts[0].hook });
    expect(first.part).toBeUndefined();
    const second = briefFor(takeAction(start(PLAN), "follow-ned"));
    const ned = PLAN.actions.find((a) => a.key === "follow-ned")!;
    expect(second.must[0]).toBe(ned.outcome);
    expect(second.should).toEqual([]);
    expect(second.part).toBeUndefined();
    const third = briefFor(takeAction(takeAction(start(PLAN), "follow-ned"), "wait-holmes"));
    expect(third.chapter).toEqual({ number: 3, of: 3 });
    expect(third.should).toEqual([`Chosen earlier: ${ned.label}. Its cost is still felt, in what people do or say: ${ned.effects.cost}`]);
  });
});

describe("long stories: paired routes on a bounded state graph", () => {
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

  it("walks the medium plan to a cap and reports the cut with its frontier, and separates cosmetic, wording and consequential twins of its first deed", () => {
    const deed = medium.actions.find((a) => a.key === "c1-deed")!;
    const twinOf = (change: Partial<Action>) => ({ ...start(medium), plan: { ...medium, actions: [...medium.actions, { ...deed, key: "c1-deed-again", ...change }] } });
    expect(verdict(twinOf({ effects: { ...deed.effects, reveals: [...deed.effects.reveals, ...deed.effects.reveals] } }), "c1-deed", "c1-deed-again")).toBe("cosmetic");
    expect(verdict(twinOf({ label: "Hester searches the shop once more", outcome: "Hester goes over the shop again." }), "c1-deed", "c1-deed-again")).toBe("wording");
    expect(verdict(twinOf({ effects: { ...deed.effects, cost: "Ned has stopped looking her in the eye." } }), "c1-deed", "c1-deed-again")).toBe("consequential");
    // Holmes is not on stage in chapter 2 (its own cast is Ned), so bringing him on is a change of cast: consequential.
    expect(verdict(twinOf({ present: ["holmes"] }), "c1-deed", "c1-deed-again")).toBe("consequential");
    // Cap behaviour: a cut walk stops at its cap, and reports each state it did not walk with the path to it and the choices it offers.
    const cut = rubric(medium, 25);
    expect(cut.visited).toBe(25);
    expect(cut.exhausted).toBe(true);
    expect(cut.frontier.length).toBeGreaterThan(0);
    expect(cut.frontier.every((f) => f.path.length > 0)).toBe(true);
    const walked = rubric(medium);
    expect(walked.exhausted).toBe(false);
    expect(walked.exercised.size).toBe(medium.actions.length);
    expect(walked.unavailable.every((u) => u.unmet.length > 0)).toBe(true);
    // Seeded playthroughs: every tone is reached, every run is accounted for, and the same seed gives the same runs.
    const sim = playthroughs(medium, SETTINGS, { runs: 500, seed: 7 });
    expect(Object.values(sim.tones).every((n) => n > 0)).toBe(true);
    expect(Object.values(sim.tones).reduce((n, x) => n + x, 0) + sim.stranded).toBe(sim.runs);
    expect(playthroughs(medium, SETTINGS, { runs: 500, seed: 7 })).toEqual(sim);
  });
});
