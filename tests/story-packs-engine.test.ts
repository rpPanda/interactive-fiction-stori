import { describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { OfferRule, type GenrePack } from "@/src/packs/schema";
import { StageRule } from "@/src/story/stages";
import { briefFor } from "@/src/story/director";
import { checkPlan } from "@/src/story/plan";
import { checkOffer, emptyStory, legalActions, StoryOperationRejected, takeAction, type StoryState } from "@/src/story/state";

// The engine reads the genre's rules from the pack a plan names, so a pack with other rules gives other behaviour with no
// code change: here mystery@1 with a stage rule that adds a flag and a note once the protagonist has found a reveal, a
// check that refuses the desk until then, and an offer rule that asks for the choice that sets the flag.
const extra = vi.hoisted(() => ({ rules: null as null | Record<string, unknown> }));
vi.mock("@/src/packs", async (original) => {
  const real = await original<typeof import("@/src/packs")>();
  return {
    ...real,
    getPack: (kind: string, id: string, version?: number) => {
      const pack = real.getPack(kind as "genre", id, version) as GenrePack | undefined;
      return pack && extra.rules ? { ...pack, ...extra.rules } : pack;
    },
  };
});

const start = (): StoryState => ({ ...emptyStory(), plan: structuredClone(PLAN), settings: SETTINGS });
/** A pack's rules as the pack build reads them, defaults and all. */
const rules = (stageRules: unknown[], offerRules: unknown[] = []) => ({ stageRules: stageRules.map((r) => StageRule.parse(r)), offerRules: offerRules.map((r) => OfferRule.parse(r)) });
const found = { kind: "revealed", thread: "whodunit", atLeast: 1 } as const;

describe("a genre's stage rules and offer rules", () => {
  it("add effects after an action, carry a note to the next brief, and hold an offer to what its rule reads once an action is taken", () => {
    extra.rules = rules(
      [
        { key: "noticed", stage: "after", when: found, does: { kind: "add", effects: { flags: ["noticed"] } } },
        { key: "rumour", stage: "report", when: { kind: "flag", key: "noticed" }, does: { kind: "note", text: "Let it show that Hester has noticed something." } },
      ],
      [{ kind: "includes", key: "notice", rule: { kind: "flag", key: "noticed" }, message: "the offer leaves no way to notice anything" }],
    );
    try {
      const state = start();
      // The reveals "search-room" and "follow-ned" find set the flag; "ask-lisle" finds one too, so every offer here holds one that does.
      expect(() => checkOffer(state, ["search-room", "follow-ned"])).not.toThrow();
      const after = takeAction(state, "search-room");
      expect(after.flags).toContain("noticed");
      expect(after.notes).toEqual(["Let it show that Hester has noticed something."]);
      expect(briefFor(after).should).toContain("Let it show that Hester has noticed something.");
      // Hold the flag back for the one action that finds nothing: an offer that leaves it out must hold another that sets it.
      const plan = state.plan!;
      const bare = { ...plan, actions: plan.actions.map((a) => (a.key === "ask-lisle" ? { ...a, effects: { ...a.effects, reveals: [] } } : a)) };
      expect(() => checkOffer({ ...state, plan: bare }, ["ask-lisle", "search-room"])).not.toThrow();
      expect(() => checkOffer({ ...state, plan: bare }, ["ask-lisle", "wait-holmes"])).toThrow(StoryOperationRejected);
    } finally {
      extra.rules = null;
    }
  });

  it("refuse a choice a rule stops, so it is not legal and nothing changes", () => {
    extra.rules = rules([{ key: "worn-out", stage: "check", when: { kind: "costs", atLeast: 1 }, does: { kind: "refuse", reason: "She has no strength left to ask anything more." } }]);
    try {
      const state = start();
      expect(legalActions(state).length).toBeGreaterThan(2);
      // "search-room" costs something, so after it every action is refused.
      expect(legalActions(takeAction(state, "search-room"))).toEqual([]);
      expect(legalActions(takeAction(state, "ask-lisle")).length).toBeGreaterThan(0);
      expect(checkPlan(state.plan!)).toEqual([]);
    } finally {
      extra.rules = null;
    }
  });
});
