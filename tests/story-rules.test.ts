import { describe, expect, it } from "vitest";
import { syntheticPlanV2 as syntheticPlan } from "@/fixtures/stories/long";
import { PLAN_V2 as PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { getPack } from "@/src/packs";
import { toneOf } from "@/src/packs/tone";
import { evaluate, Rule, type RuleContext } from "@/src/story/rules";
import { applyEffects, resolve, StageRule, type Effects } from "@/src/story/stages";
// The frozen engine's own reckoning: the tone rules must give the endings it gave.
import { allRoutes } from "@/tests/golden/old/headless";
import { lastChoice, type Action, type StoryPlan } from "@/tests/golden/old/plan";
import { heavyCosts, reckoning } from "@/tests/golden/old/state";

const ctx = (changes: Partial<RuleContext> = {}): RuleContext => ({
  threads: {
    who: {
      reveals: [
        { key: "glove", proof: true },
        { key: "ledger", proof: true },
        { key: "alibi", proof: false },
      ],
      found: [],
      proofNeeded: 2,
      answer: "hurd",
    },
  },
  flags: [],
  costs: 0,
  standings: [],
  ...changes,
});
const who = (changes: Partial<RuleContext["threads"][string]>): RuleContext => {
  const base = ctx();
  return ctx({ threads: { who: { ...base.threads.who, ...changes } } });
};

describe("the rule language", () => {
  it("reads a thread's naming, reveals and outcome", () => {
    const named = (as: "answer" | "other" | "none") => ({ kind: "named", thread: "who", as }) as const;
    expect([named("answer"), named("other"), named("none")].map((r) => evaluate(r, ctx()))).toEqual([false, false, false]);
    expect([named("answer"), named("other"), named("none")].map((r) => evaluate(r, who({ named: "hurd" })))).toEqual([true, false, false]);
    expect([named("answer"), named("other"), named("none")].map((r) => evaluate(r, who({ named: "tench" })))).toEqual([false, true, false]);
    expect([named("answer"), named("other"), named("none")].map((r) => evaluate(r, who({ named: null })))).toEqual([false, false, true]);

    const proof = { kind: "revealed", thread: "who", atLeast: "proof" } as const;
    expect(evaluate(proof, who({ found: ["glove", "alibi"] }))).toBe(false);
    expect(evaluate(proof, who({ found: ["glove", "ledger"] }))).toBe(true);
    expect(evaluate({ kind: "revealed", thread: "who", atLeast: 3 }, who({ found: ["glove", "alibi"] }))).toBe(false);
    expect(evaluate({ kind: "revealed", thread: "who", atLeast: 2 }, who({ found: ["glove", "alibi", "unknown"] }))).toBe(true);
    expect(evaluate({ kind: "outcome", thread: "who", key: "justice" }, who({ outcome: "justice" }))).toBe(true);
    expect(evaluate({ kind: "outcome", thread: "who", key: "justice" }, ctx())).toBe(false);
    // What the context does not have never holds.
    expect(evaluate({ kind: "named", thread: "elsewhere", as: "none" }, ctx())).toBe(false);
  });

  it("reads flags, costs and standings on their ladders, the latest word winning", () => {
    expect(evaluate({ kind: "flag", key: "locked" }, ctx({ flags: ["locked"] }))).toBe(true);
    expect(evaluate({ kind: "flag", key: "locked" }, ctx())).toBe(false);
    expect([1, 2, 3].map((n) => evaluate({ kind: "costs", atLeast: 2 }, ctx({ costs: n })))).toEqual([false, true, true]);
    const trust = (word: string) => evaluate({ kind: "standing", a: "agnes", b: "lisle", axis: "trust", atLeast: "trusts" }, ctx({ standings: [{ from: "agnes", toward: "lisle", axis: "trust", word }] }));
    expect(["distrusts", "unsure", "trusts", "confides"].map(trust)).toEqual([false, false, true, true]);
    const moved = ctx({
      standings: [
        { from: "agnes", toward: "lisle", axis: "trust", word: "confides" },
        { from: "agnes", toward: "lisle", axis: "trust", word: "doubts" },
        { from: "lisle", toward: "agnes", axis: "trust", word: "confides" },
      ],
    });
    expect(evaluate({ kind: "standing", a: "agnes", b: "lisle", axis: "trust", atLeast: "trusts" }, moved)).toBe(false);
    expect(evaluate({ kind: "standing", a: "agnes", b: "lisle", axis: "fear", atLeast: "uneasy" }, moved)).toBe(false);
  });

  it("combines rules with all, any and not", () => {
    const flag = (key: string) => ({ kind: "flag", key }) as const;
    const c = ctx({ flags: ["a"] });
    expect(evaluate({ kind: "all", rules: [flag("a"), flag("b")] }, c)).toBe(false);
    expect(evaluate({ kind: "any", rules: [flag("a"), flag("b")] }, c)).toBe(true);
    expect(evaluate({ kind: "not", rule: { kind: "all", rules: [flag("a"), flag("b")] } }, c)).toBe(true);
  });

  it("is closed: an unknown kind, an extra field, an empty list or a word off the axis is refused", () => {
    expect(Rule.safeParse({ kind: "all", rules: [{ kind: "not", rule: { kind: "costs", atLeast: 3 } }] }).success).toBe(true);
    expect(Rule.safeParse({ kind: "eval", code: "1" }).success).toBe(false);
    expect(Rule.safeParse({ kind: "flag", key: "locked", extra: true }).success).toBe(false);
    expect(Rule.safeParse({ kind: "any", rules: [] }).success).toBe(false);
    expect(Rule.safeParse({ kind: "standing", a: "a", b: "b", axis: "trust", atLeast: "loves" }).success).toBe(false);
    expect(Rule.safeParse({ kind: "revealed", thread: "who", atLeast: "most" }).success).toBe(false);
  });
});

describe("resolving a choice in six stages", () => {
  const take = (effects: Partial<Effects> = {}) => ({ key: "take", effects: { reveals: [], flags: [], cost: null, ...effects } });
  const rules = (...r: unknown[]) => r.map((x) => StageRule.parse(x));

  it("runs the stages in order, each rule reading the story as it stood, or as it stands once the action took place", () => {
    const stageRules = rules(
      { key: "mark", stage: "before", does: { kind: "add", effects: { flags: ["noticed"] } } },
      { key: "scene", stage: "report", when: { kind: "flag", key: "enough" }, does: { kind: "note", text: "Hester has what she needs." } },
      { key: "enough", stage: "after", when: { kind: "revealed", thread: "who", atLeast: "proof" }, does: { kind: "add", effects: { flags: ["enough"] } } },
      { key: "early", stage: "after", when: { kind: "flag", key: "enough" }, does: { kind: "add", effects: { flags: ["too-early"] } } },
    );
    const done = resolve({ action: take({ reveals: ["glove", "ledger"], cost: "Lisle no longer trusts her." }), ctx: ctx() }, stageRules);
    expect(done.refused).toBeUndefined();
    expect(done.effects).toEqual({ reveals: ["glove", "ledger"], flags: ["noticed", "enough"], cost: "Lisle no longer trusts her." });
    expect(done.notes).toEqual(["Hester has what she needs."]);
    // The after rules read the story once the action had taken place, but not each other's additions.
    expect(done.fired).toEqual([
      { stage: "before", rule: "mark" },
      { stage: "after", rule: "enough" },
      { stage: "report", rule: "scene" },
    ]);
    const short = resolve({ action: take({ reveals: ["glove"] }), ctx: ctx() }, stageRules);
    expect(short.effects.flags).toEqual(["noticed"]);
    expect(short.notes).toEqual([]);
  });

  it("stops at the first refusal, in before, instead or check, and then nothing changes", () => {
    const stageRules = rules(
      { key: "no-sealed", stage: "before", when: { kind: "flag", key: "sealed" }, does: { kind: "refuse", reason: "The door is sealed." } },
      { key: "no-stranger", stage: "check", when: { kind: "not", rule: { kind: "standing", a: "agnes", b: "lisle", axis: "trust", atLeast: "trusts" } }, does: { kind: "refuse", reason: "She does not trust him yet." } },
      { key: "note", stage: "report", does: { kind: "note", text: "never reached" } },
    );
    const trusting = ctx({ standings: [{ from: "agnes", toward: "lisle", axis: "trust", word: "trusts" }] });
    const sealed = resolve({ action: take({ flags: ["x"] }), ctx: { ...trusting, flags: ["sealed"] } }, stageRules);
    expect(sealed).toEqual({ refused: "The door is sealed.", effects: { reveals: [], flags: [], cost: null }, notes: [], fired: [{ stage: "before", rule: "no-sealed" }] });
    expect(resolve({ action: take(), ctx: ctx() }, stageRules).refused).toBe("She does not trust him yet.");
    expect(resolve({ action: take(), ctx: trusting }, stageRules).notes).toEqual(["never reached"]);
  });

  it("lets the first instead rule put its effects in place of the action's, and the core's carry out settle them", () => {
    const stageRules = rules(
      { key: "sealed", stage: "instead", when: { kind: "flag", key: "sealed" }, does: { kind: "replace", effects: { flags: ["knocked"] } } },
      { key: "other", stage: "instead", does: { kind: "replace", effects: { flags: ["never"] } } },
    );
    const carryOut = (e: Effects): Effects => ({ ...e, flags: e.flags.filter((f) => f !== "dropped") });
    const replaced = resolve({ action: take({ reveals: ["glove"], flags: ["dropped"] }), ctx: ctx({ flags: ["sealed"] }) }, stageRules, carryOut);
    expect(replaced.effects).toEqual({ reveals: [], flags: ["knocked"], cost: null });
    expect(resolve({ action: take({ flags: ["kept", "dropped"] }), ctx: ctx() }, [], carryOut).effects.flags).toEqual(["kept"]);
  });

  it("applies effects to a context: reveals to their thread, a naming, a cost and a standing", () => {
    const after = applyEffects(ctx({ costs: 1 }), {
      reveals: ["glove", "nowhere"],
      flags: ["quiet"],
      cost: "Ned is turned out.",
      names: { thread: "who", target: null },
      standings: [{ from: "agnes", toward: "lisle", axis: "trust", word: "doubts" }],
    });
    expect(after.threads.who.found).toEqual(["glove"]);
    expect(after.threads.who.named).toBeNull();
    expect([after.flags, after.costs, after.standings.length]).toEqual([["quiet"], 2, 1]);
    expect(StageRule.safeParse({ key: "a", stage: "check", does: { kind: "add", effects: {} } }).success).toBe(false);
    expect(StageRule.safeParse({ key: "a", stage: "carry-out", does: { kind: "note", text: "x" } }).success).toBe(false);
  });
});

describe("mystery@1's tone rules agree with the reckoning of the engine before the port", () => {
  const rules = getPack("genre", "mystery", 1)!.toneRules;
  const byKey = (plan: StoryPlan, keys: string[]) => keys.map((k) => plan.actions.find((a) => a.key === k)!);

  /** What the rules read, from the same route reckoning reads: the clues found, the actions taken (the last names someone or no one) and the costs they paid. */
  function contextOf(plan: StoryPlan, taken: Action[], clues: string[]): RuleContext {
    return {
      threads: {
        whodunit: {
          reveals: plan.clues.map((c) => ({ key: c.key, proof: c.pointsTo !== "false-suspect" })),
          found: clues,
          proofNeeded: plan.proofNeeded,
          answer: plan.secrets.culprit,
          named: taken.at(-1)!.accuses,
        },
      },
      flags: [],
      costs: taken.filter((a) => a.effects.cost).length,
      standings: [],
    };
  }
  const toneByRules = (plan: StoryPlan, taken: Action[], clues: string[]) => toneOf(rules, contextOf(plan, taken, clues), plan.length ?? "short");

  it("gives every route of the short plan the ending the engine gives it", () => {
    const { routes } = allRoutes(PLAN, SETTINGS);
    expect(routes.length).toBeGreaterThan(10);
    const seen = new Set<string>();
    for (const route of routes) {
      const taken = byKey(PLAN, route.actions);
      const clues = [...new Set(taken.flatMap((a) => a.effects.clues))];
      expect(toneByRules(PLAN, taken, clues), route.actions.join(", ")).toBe(route.ending);
      seen.add(route.ending!);
    }
    expect(seen).toEqual(new Set(["hopeful", "bittersweet", "dark"]));
  });

  it("agrees at the heavy-cost threshold of each length (2, 4 and 7), for each way of naming, with and without proof", () => {
    const plans = [PLAN, syntheticPlan("medium"), syntheticPlan("novel")];
    expect(plans.map(heavyCosts)).toEqual([2, 4, 7]);
    const tones = new Set<string>();
    for (const plan of plans) {
      const threshold = heavyCosts(plan);
      const last = lastChoice(plan);
      const costly = plan.actions.filter((a) => a.effects.cost && a.accuses === null && a.after < last);
      const closing = {
        culprit: plan.actions.find((a) => a.after === last && a.accuses === plan.secrets.culprit)!,
        other: plan.actions.find((a) => a.after === last && a.accuses !== null && a.accuses !== plan.secrets.culprit)!,
        nobody: plan.actions.find((a) => a.after === last && a.accuses === null)!,
      };
      const truth = plan.clues.filter((c) => c.pointsTo !== "false-suspect").map((c) => c.key);
      const away = plan.clues.filter((c) => c.pointsTo === "false-suspect").map((c) => c.key);
      const found = {
        everything: plan.clues.map((c) => c.key),
        enough: truth.slice(0, plan.proofNeeded),
        one_short: truth.slice(0, plan.proofNeeded - 1),
        only_the_wrong_trail: away,
        nothing: [],
      };
      for (const costs of [0, threshold - 1, threshold, threshold + 1]) {
        expect(costly.length).toBeGreaterThanOrEqual(Math.min(costs, threshold));
        for (const [naming, closer] of Object.entries(closing)) {
          for (const [what, clues] of Object.entries(found)) {
            const taken = [...costly.slice(0, costs), closer];
            const want = reckoning(plan, taken, clues).tone;
            expect(toneByRules(plan, taken, clues), `${plan.length ?? "short"}: ${costs} costs, named ${naming}, found ${what}`).toBe(want);
            tones.add(want);
          }
        }
      }
    }
    expect(tones).toEqual(new Set(["hopeful", "bittersweet", "dark"]));
  });

  it("agrees when the context is built by resolving each choice with the stage framework", () => {
    for (const route of allRoutes(PLAN, SETTINGS).routes) {
      const taken = byKey(PLAN, route.actions);
      let state = contextOf(PLAN, [taken.at(-1)!], []);
      state = { ...state, threads: { whodunit: { ...state.threads.whodunit, found: [], named: undefined } }, costs: 0 };
      for (const a of taken) {
        const effects: Effects = { reveals: a.effects.clues, flags: a.effects.flags, cost: a.effects.cost, ...(a.after === lastChoice(PLAN) ? { names: { thread: "whodunit", target: a.accuses } } : {}) };
        state = applyEffects(state, resolve({ action: { key: a.key, effects }, ctx: state }, []).effects);
      }
      expect(toneOf(rules, state, "short"), route.actions.join(", ")).toBe(route.ending);
    }
  });
});
