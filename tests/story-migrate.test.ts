import { describe, expect, it } from "vitest";
import { StoryPlanV3 } from "@/src/story/plan";
import oldPlan from "./fixtures/old-plan-shelf.json";
import { convertPlan } from "../scripts/migrate-stories";

const withoutTurns = (plan: { acts: { turns?: unknown }[] }) => ({ ...plan, acts: plan.acts.map((act) => ({ ...act, turns: undefined })) });

describe("convertPlan", () => {
  const plan = convertPlan(oldPlan);

  it("converts a stored plan to the typed-turn shape, which parses as StoryPlanV3", () => {
    expect(StoryPlanV3.safeParse(plan).success).toBe(true);
  });

  it("makes each beat one turn, in order, whose event is the beat's text", () => {
    expect(plan.acts.map((act) => act.turns?.map((turn) => turn.event))).toEqual(oldPlan.acts.map((act) => act.beats));
  });

  it("changes nothing when it converts a plan already in the new shape", () => {
    expect(convertPlan(plan)).toEqual(plan);
  });

  it("keeps the chapter count and every other field", () => {
    expect(plan.acts).toHaveLength(oldPlan.acts.length);
    expect(withoutTurns(plan)).toEqual(withoutTurns(StoryPlanV3.parse(oldPlan)));
  });
});
