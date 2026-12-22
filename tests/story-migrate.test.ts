import { describe, expect, it } from "vitest";
import { StoryPlanV3 } from "@/src/story/plan";
import oldPlan from "./fixtures/old-plan-shelf.json";
import { convertPlan, verdict } from "../scripts/migrate-stories";

const withoutNew = (plan: { acts: { turns?: unknown; throughline?: unknown }[] }) => ({ ...plan, acts: plan.acts.map((act) => ({ ...act, turns: undefined, throughline: undefined })) });

describe("convertPlan", () => {
  const plan = convertPlan(oldPlan);

  it("converts a stored plan to the typed-turn shape, which parses as StoryPlanV3", () => {
    expect(StoryPlanV3.safeParse(plan).success).toBe(true);
  });

  it("makes each beat one turn, in order, whose event is the beat's text", () => {
    expect(plan.acts.map((act) => act.turns?.map((turn) => turn.event))).toEqual(oldPlan.acts.map((act) => act.beats));
  });

  it("gives each chapter the throughline the planner form gives an old plan, so the director reads its turns", () => {
    const first = oldPlan.acts[0];
    expect(plan.acts[0].throughline).toEqual({ want: oldPlan.stakes ?? oldPlan.hook, personalStake: oldPlan.stakes ?? oldPlan.hook, opposition: oldPlan.question, change: first.hook ?? first.beats.at(-1) });
  });

  it("changes nothing when it converts a plan already in the new shape", () => {
    expect(convertPlan(plan)).toEqual(plan);
  });

  it("keeps the chapter count and every other field", () => {
    expect(plan.acts).toHaveLength(oldPlan.acts.length);
    expect(withoutNew(plan)).toEqual(withoutNew(StoryPlanV3.parse(oldPlan)));
  });
});

describe("the migration's verdict", () => {
  const plan = convertPlan(oldPlan);

  it("migrates a plan that has turns but no throughline, and leaves a converted plan unchanged", () => {
    const noThroughline = { ...plan, acts: plan.acts.map((act) => ({ ...act, throughline: undefined })) };
    expect(verdict(noThroughline)).toMatchObject({ status: "convert", shape: "typed", chapters: plan.acts.length, beats: 0 });
    expect(verdict(plan)).toEqual({ status: "unchanged" });
  });
});
