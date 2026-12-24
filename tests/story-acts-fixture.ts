// A longer story planned act by act, built in code for the tests of the act breaks: the medium fixture of the agent.showrunner set (ten chapters
// in four acts, three choices after every chapter, planned by the fixture's own parts), kept in the plan as its spine, with the first act in detail
// and the others as the spine has them. Synthetic, with no model. The acts' keys carry their prefix (p1-…), as the planner's do.
import { evalStory } from "@/eval/golden/agent.showrunner/spine";
import { SETTINGS } from "@/fixtures/stories/long";
import { getPack } from "@/src/packs";
import type { CastingMaterial } from "@/src/story/casting";
import type { StoryPlan } from "@/src/story/plan";
import { mysteryForm, spineActsOf, type PartOutputWithTurns, type SpineWithTurns } from "@/src/story/planner-long";
import { stripSpine } from "@/src/story/headless";
import type { Settings } from "@/src/story/state";

export { SETTINGS };
export const casting: CastingMaterial = { candidates: [], bonds: [] };
/** The form the ten chapters were planned in: version 1, where a medium story has nine to eleven chapters (version 2 has six to eight). */
const FORM = mysteryForm(getPack("genre", "mystery", 1)!);

/** The fixture's spine, with its cast taken from no book, and each part's output with the keys of its part. */
export function actStory() {
  const { spine, planned } = evalStory();
  const S: SpineWithTurns = { ...spine, cast: spine.cast.map((c) => ({ ...c, worldName: null })) };
  const parts: PartOutputWithTurns[] = planned.map((p, i) => ({ ...p, actions: p.actions.map((a) => ({ ...a, key: `p${i + 1}-${a.key}`, label: a.label.replace("takes her doubts of Mr. Lisle to Mr. Farrant", "names Mr. Lisle to Mr. Farrant") })) }));
  return { S, parts };
}

/** The story's plan as it begins: the spine and the first act in detail, carrying its spine. */
export function startPlan(settings: Settings = SETTINGS): StoryPlan {
  const { S, parts } = actStory();
  const plan = FORM.assemble(S, [parts[0], null, null, null], casting, settings, "medium");
  return { ...plan, spine: { acts: spineActsOf(plan, "medium", { by: "planner", actions: parts[0].actions }), form: S } };
}

/** The whole plan: every act in detail, as a story planned whole has it. */
export function wholePlan(settings: Settings = SETTINGS): StoryPlan {
  const { S, parts } = actStory();
  return stripSpine(FORM.assemble(S, parts, casting, settings, "medium"));
}

/** What an act plan operation holds for an act (from 2) as the fixture plans it, with an opening for each choice at the break before it. */
export function actBody(plan: StoryPlan, act: number) {
  const { parts } = actStory();
  const part = parts[act - 1];
  const spine = plan.spine!;
  const whole = wholePlan();
  const breaking = plan.actions.filter((a) => a.after === spine.acts[act - 2].to);
  return {
    act,
    chapters: whole.acts.filter((c) => c.number >= spine.acts[act - 1].from && c.number <= spine.acts[act - 1].to),
    actions: whole.actions.filter((a) => a.key.startsWith(`p${act}-`)),
    openings: breaking.map((a, i) => ({ action: a.key, outcome: `Chapter ${spine.acts[act - 1].from} opens, after "${a.label}", in its own way (${i + 1}).`, place: null, present: a.present })),
    part,
  };
}
