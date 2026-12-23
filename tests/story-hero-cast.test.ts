// A new plan says who the protagonist is and how each person talks and what they want, and keeps it through a repair;
// the writer is never given the placeholder as the protagonist's name. No model is called.
import { describe, expect, it } from "vitest";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { getPack } from "@/src/packs";
import { Brief } from "@/src/story/brief";
import { briefFor } from "@/src/story/director";
import { StoryPlan } from "@/src/story/plan";
import { withLegacyBeats } from "@/src/story/plan-parts";
import { fromV2, toV2 } from "@/src/story/plan-v2";
import { shortPlanners, shortPlannersOf } from "@/src/story/planner";
import { genericLongForm, genericPrompts, planFrom, plannedFrom, plannedStorySchema } from "@/src/story/planner-generic";
import { canonPlannerInput } from "@/src/story/prompt-canon";
import { DIRECTOR_VERSION, emptyStory } from "@/src/story/state";
import { chapterContext } from "@/src/story/telling/context";
import { PROTAGONIST } from "@/src/story/terms";

const HERO = { pronouns: "she/her", standing: "Sent to settle an account nobody else would touch.", fear: "Being turned away with nowhere to go." };
const plan = StoryPlan.parse(PLAN);
const people = <T extends object>(cast: T[]) => cast.map((c, i) => ({ ...c, speech: i ? null : "Short, dry sentences.", agenda: "To keep the house's good name." }));

/** The settlement story as a current planner answers it. */
function answer(hero = HERO) {
  const form = toV2(plan);
  const acts = form.acts.map(({ beats, ...act }) => ({
    ...act,
    throughline: { want: "An answer.", personalStake: "A place is at risk.", opposition: "The account is closed.", change: "A new choice opens." },
    turns: beats.map((event) => ({ event, situationChange: "Her position changes.", viewpointWant: "A clearer answer.", obstacle: "A missing page.", characterSubtext: [] })),
  }));
  return { reasoning: "r", plan: { ...form, hero, cast: people(form.cast), acts } };
}

describe("the hero and cast of a new plan", () => {
  it("are read from a mystery answer into the plan, and shown again to its repair", () => {
    const { plan: planPrompt, repair } = shortPlannersOf(getPack("genre", "mystery")!);
    expect(planPrompt.system).toContain("pronouns: choose he/him or she/her to match the protagonist's name and the forms of address used for them");
    const written = planPrompt.schema.parse(answer()).plan;
    const made = fromV2({ ...written, acts: written.acts.map(withLegacyBeats), length: "short", canon: "keep" });
    const stored = StoryPlan.parse(made);
    expect(stored.hero).toEqual(HERO);
    expect(stored.cast.map((c) => [c.speech, c.agenda])).toEqual(stored.cast.map((_, i) => [i ? undefined : "Short, dry sentences.", "To keep the house's good name."]));
    const shown = repair.render({ ...canonPlannerInput("", ["culprit"]), previous: stored, problems: ["Try again."] });
    for (const text of [HERO.standing, "Short, dry sentences.", "To keep the house's good name."]) expect(shown).toContain(text);
  });

  it("are read from a generic answer into the plan, and held by the form its repair shows", () => {
    const pack = getPack("genre", "romance")!;
    const form = plannedFrom(pack, ROMANCE_SHORT);
    const parsed = plannedStorySchema(pack).parse({ reasoning: "r", plan: { ...form, hero: HERO, cast: people(form.cast) } }).plan;
    const made = planFrom(pack, parsed, parsed.acts, parsed.actions, { book: ROMANCE_SHORT.book, length: "short", canon: "keep" });
    expect(made.hero).toEqual(HERO);
    expect(made.cast[0]).toMatchObject({ speech: "Short, dry sentences.", agenda: "To keep the house's good name." });
    expect(plannedFrom(pack, made)).toMatchObject({ hero: HERO, cast: made.cast });
  });

  it("restricts current generic planners while preserving the legacy mystery answer shape", () => {
    const pack = getPack("genre", "romance")!;
    const form = plannedFrom(pack, ROMANCE_SHORT);
    const genericAnswer = (pronouns: string) => ({
      reasoning: "r",
      plan: { ...form, hero: { ...HERO, pronouns }, cast: people(form.cast) },
    });
    const current = plannedStorySchema(pack);
    expect(genericPrompts(pack).plan.system).toContain("pronouns: choose he/him or she/her");
    expect(genericLongForm(pack).spinePrompt.system).toContain("pronouns: choose he/him or she/her");
    expect(current.safeParse(genericAnswer("he/him")).success).toBe(true);
    expect(current.safeParse(genericAnswer("she/her")).success).toBe(true);
    expect(current.safeParse(genericAnswer("they/them")).success).toBe(false);

    const mystery = getPack("genre", "mystery")!;
    const historical = shortPlanners(mystery, 110);
    const priorAnswer = answer({ ...HERO, pronouns: "they/them" });
    expect(historical.plan.schema.safeParse(priorAnswer).success).toBe(true);
    expect(shortPlannersOf(mystery).plan.schema.safeParse(priorAnswer).success).toBe(false);
  });
});

describe("a story whose settings still hold the placeholder", () => {
  it("gives the writer the plan's own protagonist: the name, the about line and what the plan says of them", () => {
    const own = plan.telling!.viewpoints[0];
    const acts = plan.acts.map((act) => ({
      ...act,
      throughline: { want: "An answer.", personalStake: "A place is at risk.", opposition: "The account is closed.", change: "A new choice opens." },
      turns: act.beats.map((event) => ({ event, situationChange: "Her position changes.", viewpointWant: "A clearer answer.", obstacle: "A missing page.", characterSubtext: [] })),
    }));
    const state = { ...emptyStory(), plan: { ...plan, stakes: "A household's living.", hero: HERO, acts }, settings: { ...SETTINGS, director: DIRECTOR_VERSION, protagonist: { name: PROTAGONIST, about: "" } }, chapter: 1 };
    const brief = briefFor(state);
    expect(brief.protagonist).toMatchObject({ name: own.name, ...HERO });
    expect(Brief.parse(brief).protagonist).toMatchObject({ name: own.name, ...HERO });
    expect(brief.present).toContain(own.name);
    const world = { id: "w", name: "A world", rating: null, profile: [], voice: [], characters: [], places: [] };
    const context = chapterContext(state, brief, world, [], "", false);
    expect(context.characters.find((c) => c.name === own.name)?.sheet).toBe(`${own.name} (the protagonist). ${own.about}`);
    expect(JSON.stringify([brief.present, brief.protagonist?.name, context.characters, context.voice.narration])).not.toContain(PROTAGONIST);
  });
});
