import { describe, expect, it } from "vitest";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import { bookFor, castProblems } from "@/src/story/book";
import type { CastingCandidate, CastingMaterial } from "@/src/story/casting";
import { briefFor } from "@/src/story/director";
import { actorOf, checkPlan, tellerOf, tellingLine, type StoryPlan, type Telling } from "@/src/story/plan";
import { leastUsedMode, type RecentPlan } from "@/src/story/recent";
import { emptyStory, takeAction, type StoryState } from "@/src/story/state";
import { canonToBegin } from "@/src/story/terms";
import { chapterContext } from "@/src/story/telling/context";
import { writerPrompt } from "@/src/story/telling/prompt";

const hero = SETTINGS.protagonist;
const base = PLAN.telling!;
const told = (telling: Telling, over: Partial<StoryPlan> = {}): StoryPlan => ({ ...PLAN, telling, ...over });
const alternating = told({ mode: "alternating", viewpoints: [base.viewpoints[0], { name: "Dr. Watson", about: "Holmes's friend, a doctor." }], person: "third", span: null });
const narrated = told({ mode: "narrator", viewpoints: [base.viewpoints[0], { name: "Dr. Watson", about: "Holmes's friend, a doctor." }], person: "third", span: null });
const jumping = told(
  { mode: "time-jumps", viewpoints: [base.viewpoints[0]], person: "third", span: "Across twenty years" },
  { acts: PLAN.acts.map((a, i) => ({ ...a, time: `${1880 + i * 10}, a winter morning` })) },
);
const at = (plan: StoryPlan, keys: string[] = []): StoryState => keys.reduce<StoryState>((s, k) => takeAction(s, k), { ...emptyStory(), plan, settings: SETTINGS });

describe("ways of telling", () => {
  it("words each as the cover says it and says who acts in each chapter", () => {
    expect(tellingLine(alternating.telling!)).toBe("By turns, through Hester Dunn and Dr. Watson");
    expect(tellingLine(narrated.telling!)).toBe("Told by Dr. Watson");
    expect(tellingLine(jumping.telling!)).toBe("Across twenty years, through Hester Dunn’s eyes");
    expect([1, 2, 3].map((n) => actorOf(alternating.telling, hero.name, n))).toEqual([hero.name, "Dr. Watson", hero.name]);
    expect([1, 2, 3].map((n) => actorOf(narrated.telling, hero.name, n))).toEqual([hero.name, hero.name, hero.name]);
    expect(tellerOf(narrated.telling)).toBe("Dr. Watson");
    expect(tellerOf(alternating.telling)).toBeNull();
  });

  it("accepts a plan told each way, and refuses one that breaks the way it says", () => {
    for (const plan of [alternating, narrated, jumping]) expect(checkPlan(plan)).toEqual([]);
    const outsider = told({ ...alternating.telling!, viewpoints: [base.viewpoints[0], { name: "Mr. Nobody", about: "Not in the cast." }] });
    expect(checkPlan(outsider).some((p) => p.includes("must be a cast member"))).toBe(true);
    const suspect = told({ ...narrated.telling!, viewpoints: [base.viewpoints[0], { name: "Ned Kettle", about: "The junior clerk." }] });
    expect(checkPlan(suspect).some((p) => p.includes("may not be a suspect"))).toBe(true);
    expect(checkPlan(told({ ...jumping.telling!, span: null }, { acts: jumping.acts })).some((p) => p.includes("names its span"))).toBe(true);
    expect(checkPlan(told(jumping.telling!)).some((p) => p.includes("its own time"))).toBe(false);
    expect(checkPlan(told({ ...base, mode: "close", span: "Across years" })).some((p) => p.includes("span"))).toBe(true);
  });

  it("briefs each chapter through whoever it is seen through, and puts the narrator in every scene", () => {
    const first = briefFor(at(alternating));
    const second = briefFor(at(alternating, ["follow-ned"]));
    expect(first.present[0]).toBe(hero.name);
    expect(second.present[0]).toBe("Dr. Watson");
    expect(second.present).toContain(hero.name);
    expect(briefFor(at(narrated)).present).toContain("Dr. Watson");
    expect(briefFor(at(narrated, ["follow-ned"])).present).toContain("Dr. Watson");
  });

  it("tells the writer who narrates, and marks the years between chapters", () => {
    const state = at(narrated, ["follow-ned"]);
    const ctx = chapterContext(state, briefFor(state), { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] }, [], "", false);
    expect(ctx.voice.narration.teller).toBe("Dr. Watson");
    expect(writerPrompt(ctx).prompt).toContain("told by Dr. Watson");
    expect(briefFor(at(jumping, ["follow-ned"])).should.join(" ")).toContain("1890, a winter morning");
    expect(briefFor(at(jumping)).should.join(" ")).not.toContain("1890, a winter morning");
  });
});

const person = (name: string, over: Partial<CastingCandidate> = {}): CastingCandidate => ({
  name,
  description: "",
  mentions: 10,
  age: "adult",
  dead: false,
  summary: `${name} in the book.`,
  traits: "",
  wants: "",
  fears: "",
  speech: "",
  hasSecret: false,
  tensions: [],
  ...over,
});

describe("what the book says of the cast", () => {
  const material: CastingMaterial = {
    candidates: [person("Sherlock Holmes", { traits: "precise" }), person("Dr. Watson"), person("Dead Man", { dead: true })],
    bonds: [
      { from: "Dr. Watson", toward: "Sherlock Holmes", standings: [{ axis: "trust", word: "trusts" }], moment: "Watson follows Holmes" },
      { from: "Dr. Watson", toward: "Someone Else", standings: [{ axis: "trust", word: "doubts" }], moment: "" },
    ],
  };

  it("copies bonds and public notes in for the people cast from the world, by cast key", () => {
    const book = bookFor(PLAN, material);
    expect(book.bonds).toEqual([{ from: "watson", toward: "holmes", standings: [{ axis: "trust", word: "trusts" }], moment: "Watson follows Holmes" }]);
    expect(book.notes.find((n) => n.key === "holmes")?.note).toContain("precise");
    expect(book.notes.some((n) => n.key === "hurd")).toBe(false);
  });

  it("puts the bonds of the people on stage in the brief, and the book's note in the writer's character sheet", () => {
    const plan = { ...PLAN, book: bookFor(PLAN, material) };
    const state = at(plan);
    expect(briefFor(state).should.join(" ")).toContain("In the book, Dr. Watson stands toward Sherlock Holmes");
    const ctx = chapterContext(state, briefFor(state), { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] }, [], "", false);
    expect(ctx.characters.find((c) => c.name === "Sherlock Holmes")?.worldNote).toContain("precise");
  });

  it("holds the book's note back from the writer, before the last chapter, where it repeats a fixed secret", () => {
    const note = `${PLAN_V2.secrets.truth} and more besides.`;
    const plan = { ...PLAN, book: { bonds: [], notes: [{ key: "holmes", note }] } };
    const state = at(plan);
    const world = { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] };
    const early = chapterContext(state, briefFor(state), world, [], "", false);
    expect(early.characters.find((c) => c.name === "Sherlock Holmes")?.worldNote).toBeUndefined();
    const last = chapterContext(state, briefFor(state), world, [], "", true);
    expect(last.characters.find((c) => c.name === "Sherlock Holmes")?.worldNote).toBe(note);
  });

  it("removes a trailing sample line from a public world note before giving it to the writer", () => {
    const note = "Traits: precise. Speech: “I *never* hurry.”";
    const plan = { ...PLAN, book: { bonds: [], notes: [{ key: "holmes", note }] } };
    const state = at(plan);
    const world = { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] };
    const ctx = chapterContext(state, briefFor(state), world, [], "", true);
    expect(ctx.characters.find((c) => c.name === "Sherlock Holmes")?.worldNote).toBe("Traits: precise. Speech:");
  });

  it("refuses a world person who is not in the world or is dead in the book", () => {
    expect(castProblems({ cast: PLAN.cast.filter((c) => ["holmes", "watson"].includes(c.key)) }, material)).toEqual([]);
    const unknown = { cast: [{ ...PLAN.cast[0], worldName: "Nobody At All" }] };
    expect(castProblems(unknown, material)[0]).toContain("not one of the world's characters");
    const dead = { cast: [{ ...PLAN.cast[0], worldName: "Dead Man" }] };
    expect(castProblems(dead, material)[0]).toContain("dead in the book");
    // Not a way round it: the dead man under his own name, as someone invented; or two people with one name.
    expect(castProblems({ cast: [{ ...PLAN.cast[0], name: "Dead Man", worldName: null }] }, material)[0]).toContain("has the name of a character of the world");
    expect(castProblems({ cast: [{ ...PLAN.cast[0], name: "Far Down The List", worldName: null }] }, { ...material, allNames: ["Far Down The List"] })[0]).toContain("has the name of a character of the world");
    expect(castProblems({ cast: [PLAN.cast[0], { ...PLAN.cast[1], name: PLAN.cast[0].name }] }, material).some((p) => p.includes("two cast members"))).toBe(true);
  });
});

describe("terms at story start", () => {
  it("lets keeping close and departing switch freely, and begins after the book only on a plan made for it", () => {
    expect(canonToBegin(undefined, undefined)).toBe("keep");
    expect(canonToBegin("keep", "depart")).toBe("depart");
    expect(canonToBegin("keep", "after")).toBeNull();
    expect(canonToBegin("after", undefined)).toBe("after");
    expect(canonToBegin("after", "keep")).toBe("after");
  });

  it("asks a new plan to try the way of telling the world's recent plans used least", () => {
    const recent = (modes: (string | null)[]): RecentPlan[] => modes.map((mode) => ({ title: "", question: "", crime: null, hiding: null, mode, invented: [] }));
    const modes = ["close", "alternating", "narrator", "time-jumps"] as const;
    expect(leastUsedMode(modes, recent([]))).toBe("close");
    expect(leastUsedMode(modes, recent(["close", "alternating", null]))).toBe("narrator");
    expect(leastUsedMode(modes, recent(["close", "close", "alternating", "narrator", "time-jumps"]))).toBe("alternating");
  });
});
