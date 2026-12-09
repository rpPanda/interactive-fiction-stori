import { describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { GENERATED_PACKS } from "@/src/packs/generated";
import { GenrePack, OfferRule, ToneRules } from "@/src/packs/schema";
import type { Rule } from "@/src/story/rules";
import { StageRule } from "@/src/story/stages";
import { briefFor } from "@/src/story/director";
import { checkPlan, type StoryPlan } from "@/src/story/plan";
import { checkOffer, emptyStory, endingsReachable, legalActions, reckoning, StoryOperationRejected, stateSignature, takeAction, type StoryState } from "@/src/story/state";

// The engine reads the genre's rules from the pack a plan names, so a pack with other rules gives other behaviour with no
// code change: here mystery@1 with a stage rule that adds a flag and a note once the protagonist has found a reveal, a
// check that refuses the desk until then, and an offer rule that asks for the choice that sets the flag.
const extra = vi.hoisted(() => ({ rules: null as null | Record<string, unknown> }));
vi.mock("@/src/packs", async (original) => {
  const real = await original<typeof import("@/src/packs")>();
  return {
    ...real,
    getPack: (kind: string, id: string, version?: number) => {
      const pack = real.getPack(kind as "genre", id, version) as unknown as GenrePack | undefined;
      return pack && extra.rules ? { ...pack, ...extra.rules } : pack;
    },
  };
});

/** The mystery pack's one kind of thread, as the pack file has it. */
const PACK_KIND = GenrePack.parse(GENERATED_PACKS.find((p) => p.id === "mystery")!.data).threadKinds[0];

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

/** Every ending some route from here reaches, found by walking them all with no memo. */
const walked = (state: StoryState): string[] => {
  const found = new Set<string>();
  const walk = (s: StoryState) => (s.ending ? found.add(s.ending) : legalActions(s).forEach((a) => walk(takeAction(s, a.key))));
  walk(state);
  return [...found].sort();
};
describe("a genre's rules that read more than the truth-pointing reveals", () => {
  /** The settlement plan with one more first choice: it finds what following Ned finds, and one more reveal that points away from the truth. */
  const withRoute = (): StoryState => {
    const plan = structuredClone(PLAN);
    const ned = plan.actions.find((a) => a.key === "follow-ned")!;
    plan.actions.push({ ...ned, key: "follow-ned-further", label: "Follow Ned Kettle, and then the man who meets him", effects: { ...ned.effects, reveals: [...ned.effects.reveals, "lisle-key"] }, outcome: "Hester follows Ned, and the man who meets him." });
    return { ...start(), plan };
  };

  it("keeps apart two states that differ only by a reveal pointing away from the truth, when a rule counts every reveal", () => {
    extra.rules = {
      toneRules: ToneRules.parse({
        tones: [{ key: "hopeful", upTo: 0 }, { key: "bittersweet", upTo: 2 }, { key: "dark" }],
        darken: [{ key: "little-found", when: { kind: "not", rule: { kind: "revealed", thread: "whodunit", atLeast: 3 } }, shades: 1, why: "Less than three things were found." }],
      }),
    };
    try {
      // Whichever is looked at first, each state gets the endings its own route reaches: three reveals found, or two.
      for (const order of [["follow-ned", "follow-ned-further"], ["follow-ned-further", "follow-ned"]]) {
        const state = withRoute();
        const [a, b] = order.map((key) => takeAction(state, key));
        expect(stateSignature(a)).not.toBe(stateSignature(b));
        for (const s of [a, b]) expect([...endingsReachable(s)].sort()).toEqual(walked(s));
        expect(walked(takeAction(state, "follow-ned"))).toEqual(["bittersweet"]);
        expect(walked(takeAction(state, "follow-ned-further"))).toEqual(["hopeful"]);
      }
    } finally {
      extra.rules = null;
    }
  });

  it("keeps apart two states that hold different reveals pointing away from the truth in equal number, when a later action adds one of them", () => {
    extra.rules = {
      toneRules: ToneRules.parse({
        tones: [{ key: "hopeful", upTo: 0 }, { key: "bittersweet", upTo: 2 }, { key: "dark" }],
        darken: [{ key: "little-found", when: { kind: "not", rule: { kind: "revealed", thread: "whodunit", atLeast: 2 } }, shades: 1, why: "Less than two things were found." }],
      }),
    };
    try {
      // Two more things to find, neither pointing at the truth. One first choice finds the first, another the second, and
      // the choice to wait finds the first again at the end: for a reader who has it already that adds nothing.
      const plan = structuredClone(PLAN);
      const [lead] = plan.threads;
      lead.reveals.push({ key: "note-one", text: "A note on the blotter.", meaning: "It is an old one.", pointsTo: "false-suspect" }, { key: "note-two", text: "A note in the grate.", meaning: "It is nothing.", pointsTo: "false-suspect" });
      const ned = plan.actions.find((a) => a.key === "follow-ned")!;
      plan.actions.push(
        { ...ned, key: "note-one", label: "Hester reads the note on the blotter", effects: { reveals: ["note-one"], flags: [], cost: null }, outcome: "Hester reads the note on the blotter." },
        { ...ned, key: "note-two", label: "Hester reads the note in the grate", effects: { reveals: ["note-two"], flags: [], cost: null }, outcome: "Hester reads the note in the grate." },
      );
      const wait = plan.actions.find((a) => a.key === "wait-holmes")!;
      wait.effects = { ...wait.effects, reveals: ["note-one"] };
      for (const order of [["note-one", "note-two"], ["note-two", "note-one"]]) {
        const state: StoryState = { ...start(), plan: structuredClone(plan) };
        const [a, b] = order.map((key) => takeAction(state, key));
        expect(a.reveals).toHaveLength(b.reveals.length);
        expect(stateSignature(a)).not.toBe(stateSignature(b));
        for (const s of [a, b]) expect([...endingsReachable(s)].sort()).toEqual(walked(s));
      }
      const state: StoryState = { ...start(), plan };
      // Holding the first note already, waiting adds nothing: one thing found, whatever ending. Holding the second, it adds a second.
      expect(walked(takeAction(state, "note-one"))).toEqual(["bittersweet"]);
      expect(walked(takeAction(state, "note-two"))).toEqual(["bittersweet", "hopeful"]);
    } finally {
      extra.rules = null;
    }
  });

  it("keeps apart two states that hold different truth-pointing reveals when a stage rule can add one of them", () => {
    // After the last choice names the culprit, the genre's rule adds the debt letter to what Hester has found.
    extra.rules = rules([{ key: "debt-found", stage: "after", when: { kind: "named", thread: "whodunit", as: "answer" }, does: { kind: "add", effects: { reveals: ["debt-letter"] } } }]);
    try {
      const plan = structuredClone(PLAN);
      const ned = plan.actions.find((a) => a.key === "follow-ned")!;
      plan.actions.push(
        { ...ned, key: "find-door", label: "Hester tries the side door", effects: { reveals: ["unbolted-door"], flags: [], cost: null }, outcome: "Hester tries the side door." },
        { ...ned, key: "find-debt", label: "Hester reads the burnt letter", effects: { reveals: ["debt-letter"], flags: [], cost: null }, outcome: "Hester reads the burnt letter." },
      );
      for (const order of [["find-door", "find-debt"], ["find-debt", "find-door"]]) {
        const state: StoryState = { ...start(), plan: structuredClone(plan) };
        const [a, b] = order.map((key) => takeAction(state, key));
        // One thing that points at the truth each, and nothing later finds either: only the rule can add the second.
        expect(a.reveals).toHaveLength(b.reveals.length);
        expect(stateSignature(a)).not.toBe(stateSignature(b));
        for (const s of [a, b]) expect([...endingsReachable(s)].sort()).toEqual(walked(s));
        expect(reckoning(takeAction(a, "accuse-hurd")).threads.whodunit.outcome).toBe(order[0] === "find-door" ? "pieced-together" : "by-events");
        expect(reckoning(takeAction(b, "accuse-hurd")).threads.whodunit.outcome).toBe(order[1] === "find-door" ? "pieced-together" : "by-events");
      }
      const state: StoryState = { ...start(), plan };
      expect(walked(takeAction(state, "find-door"))).toContain("hopeful");
      expect(walked(takeAction(state, "find-debt"))).not.toContain("hopeful");
    } finally {
      extra.rules = null;
    }
  });

  it("settles a thread's outcome after the outcomes its rules read, whatever order the plan lists them in, and refuses a plan whose threads wait on each other", () => {
    const real = start().plan!;
    const kind = { ...structuredClone(PACK_KIND), key: "side", briefs: { ...PACK_KIND.briefs, outcomes: { followed: "{hero} follows the lead.", alone: "{hero} is on their own." } } };
    extra.rules = { threadKinds: [PACK_KIND, kind] };
    // A second thread, listed first, whose outcome depends on how the first came out.
    const side = (when: Rule): StoryPlan["threads"][number] => ({
      key: "side",
      kind: "side",
      question: "Who else knew?",
      answer: { target: null, text: "No one knew.", details: [] },
      suspects: [],
      reveals: [{ key: "side-clue", text: "A line in a ledger.", meaning: "It was nothing.", pointsTo: "culprit" }],
      proofNeeded: 1,
      opensIn: 1,
      resolvesIn: 3,
      outcomes: [
        { key: "followed", when, line: "" },
        { key: "alone", when: { kind: "not", rule: when }, line: "" },
      ],
    });
    const pieced: Rule = { kind: "outcome", thread: "whodunit", key: "pieced-together" };
    try {
      const plan: StoryPlan = { ...real, threads: [side(pieced), real.threads[0]] };
      const end = (...route: string[]) => route.reduce(takeAction, { ...start(), plan });
      // Following Ned finds enough to piece it together; asking Lisle does not.
      expect(reckoning(end("follow-ned", "accuse-hurd")).threads).toEqual({ side: { outcome: "followed", named: undefined }, whodunit: { outcome: "pieced-together", named: "hurd" } });
      expect(reckoning(end("ask-lisle", "accuse-hurd")).threads.side.outcome).toBe("alone");
      // Two threads that each wait on the other have no order to be settled in.
      const dependent = { ...real.threads[0], outcomes: [{ key: "pieced-together", when: { kind: "outcome", thread: "side", key: "followed" } as Rule, line: "" }, real.threads[0].outcomes[1]] };
      const cyclic: StoryPlan = { ...real, threads: [side(pieced), dependent] };
      expect(checkPlan(cyclic).some((p) => /wait on each other's outcomes/.test(p))).toBe(true);
      expect(checkPlan(plan).some((p) => /wait on each other's outcomes/.test(p))).toBe(false);
    } finally {
      extra.rules = null;
    }
  });
});
