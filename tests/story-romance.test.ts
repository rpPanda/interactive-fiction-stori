import { describe, expect, it } from "vitest";
import { ROMANCE_MEDIUM, ROMANCE_SETTINGS, ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { getPack } from "@/src/packs";
import { checkPlan, type StoryPlan } from "@/src/story/plan";
import { allRoutes, castSheetProblems, exploreStates, hopeProblems, validatePlan } from "@/src/story/headless";
import { planningProblems } from "@/src/story/planner";

const plans: [string, StoryPlan][] = [
  ["short", ROMANCE_SHORT],
  ["medium", ROMANCE_MEDIUM],
];

describe("the hand-written romance plans", () => {
  it.each(plans)("%s: pass checkPlan, play every route to a whole ending, and reach all three tones", (_, plan) => {
    expect(checkPlan(plan)).toEqual([]);
    expect(validatePlan(plan, ROMANCE_SETTINGS)).toEqual([]);
    expect(planningProblems(plan, ROMANCE_SETTINGS)).toEqual([]);
    expect(castSheetProblems(plan)).toEqual([]);
    const found = exploreStates(plan, ROMANCE_SETTINGS);
    expect([...found.tones].sort()).toEqual(["bittersweet", "dark", "hopeful"]);
    expect(found.deadEnds).toEqual([]);
    expect(found.terminalWrongLength).toEqual([]);
  });

  it("lists every route of the short plan: each reads three chapters to an ending, and each tone has a route", () => {
    const { routes, deadEnds, reachable } = allRoutes(ROMANCE_SHORT, ROMANCE_SETTINGS);
    expect(deadEnds).toEqual([]);
    expect(routes).toHaveLength(3 * 5);
    expect(routes.every((r) => r.chapters === 3 && r.ending !== null)).toBe(true);
    expect(new Set(routes.map((r) => r.ending))).toEqual(new Set(["hopeful", "bittersweet", "dark"]));
    expect(reachable.size).toBe(ROMANCE_SHORT.actions.length);
    expect(hopeProblems(ROMANCE_SHORT, ROMANCE_SETTINGS)).toEqual([]);
  });

  it("reads the standings by role: the same plan under other cast keys ends the same way", () => {
    const renamed = JSON.parse(JSON.stringify(ROMANCE_SHORT).replace(/"ashby"/g, '"edmund"')) as StoryPlan;
    expect(validatePlan(renamed, ROMANCE_SETTINGS)).toEqual([]);
    const tones = (plan: StoryPlan) => allRoutes(plan, ROMANCE_SETTINGS).routes.map((r) => r.ending);
    expect(tones(renamed)).toEqual(tones(ROMANCE_SHORT));
  });
});

describe("the romantic role is an adult's", () => {
  const withAge = (age: "minor" | "unknown", role = "love-interest"): StoryPlan => ({
    ...ROMANCE_SHORT,
    cast: ROMANCE_SHORT.cast.map((c) => (c.role === role ? { ...c, age } : c)),
  });

  it("refuses a love interest or a rival who is a minor or of unknown age, whoever they are", () => {
    expect(checkPlan(withAge("minor"))).toEqual([expect.stringMatching(/"ashby" is a minor, so cannot have the romantic role love-interest/)]);
    expect(checkPlan(withAge("unknown", "rival"))).toEqual([expect.stringMatching(/"denny" is of unknown age, so cannot have the romantic role rival/)]);
    expect(validatePlan(withAge("minor"), ROMANCE_SETTINGS)[0]).toMatch(/minor/);
  });

  it("leaves the roles that are not romantic to anyone", () => {
    expect(checkPlan({ ...ROMANCE_SHORT, cast: ROMANCE_SHORT.cast.map((c) => (c.role === "confidant" ? { ...c, age: "minor" as const } : c)) })).toEqual([]);
  });

  it("holds the pack to it: the love interest and the rival, and no one else", () => {
    const pack = getPack("genre", "romance", 1)!;
    expect(pack.roles.filter((r) => r.adultOnly).map((r) => r.key)).toEqual(["love-interest", "rival"]);
    expect(pack.roles.find((r) => r.key === "love-interest")).toMatchObject({ required: true });
  });
});
