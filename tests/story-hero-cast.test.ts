// A new plan says who the protagonist is and how each person talks and what they want, and keeps it through a repair;
// the writer is never given the placeholder as the protagonist's name. No model is called.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { getPack } from "@/src/packs";
import { Brief } from "@/src/story/brief";
import { briefFor } from "@/src/story/director";
import { StoryPlan } from "@/src/story/plan";
import { withLegacyBeats } from "@/src/story/plan-parts";
import { fromV2, toV2 } from "@/src/story/plan-v2";
import { CRAFT_ACT_FIELDS, CRAFT_PLAN_RULES, planningProblems, shortPlanners, shortPlannersOf } from "@/src/story/planner";
import { genericLongForm, genericPrompts, planFrom, plannedFrom, plannedStorySchema } from "@/src/story/planner-generic";
import { canonPlannerInput } from "@/src/story/prompt-canon";
import { DIRECTOR_VERSION, emptyStory } from "@/src/story/state";
import { chapterContext } from "@/src/story/telling/context";
import { writerPrompt } from "@/src/story/telling/prompt";
import { loadSpeechSamples, passageTexts } from "@/src/story/world";
import { PROTAGONIST } from "@/src/story/terms";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildWorld, para, part } from "./world-fixture";

const LEGACY_HERO = {
  pronouns: "she/her",
  standing: "Sent to settle an account nobody else would touch.",
  fear: "Being turned away with nowhere to go.",
};
const HERO = {
  ...LEGACY_HERO,
  externalWant: "To find who altered the account before the hearing.",
  personalWant: "To be trusted without having to beg for it.",
  thingAtRisk: "Her position at Farrant and Royce.",
  whyItMatters: "Keeping it is the only way to pay her brother's fees and stay independent.",
  contradiction: "She asks for help, then hides the evidence that could make her need it.",
  vulnerability: "Her brother's fees depend on her keeping the post.",
  speech: "She answers a hard question with a small correction, and brings any talk round to money.",
};
const plan = StoryPlan.parse(PLAN);
const people = <T extends object>(cast: T[]) => cast.map((c, i) => ({ ...c, speech: i ? null : "Short, dry sentences.", agenda: "To keep the house's good name." }));

/** The settlement story as a current planner answers it. */
type HeroAnswer = typeof LEGACY_HERO & {
  externalWant?: string;
  personalWant?: string;
  thingAtRisk?: string;
  whyItMatters?: string;
  contradiction?: string;
  vulnerability?: string;
};

function answer(hero: HeroAnswer = HERO) {
  const form = toV2(plan);
  const acts = form.acts.map(({ beats, ...act }) => ({
    ...act,
    throughline: { want: "An answer.", personalStake: "A place is at risk.", opposition: "The account is closed.", change: "A new choice opens." },
    turns: beats.map((event) => ({
      event,
      situationChange: "Her position changes.",
      viewpointWant: "A clearer answer.",
      obstacle: "A missing page.",
      attempt: "She asks for the ledger before it is locked away.",
      problemCreated: "The request makes the clerk report her to the partner.",
      characterSubtext: [],
    })),
  }));
  return { reasoning: "r", plan: { ...form, hero, cast: people(form.cast), acts } };
}

describe("the hero and cast of a new plan", () => {
  it("keeps the legacy hero shape for released mystery plans", () => {
    const pack = getPack("genre", "mystery", 2)!;
    const { plan: planPrompt } = shortPlannersOf(pack);
    const written = planPrompt.schema.parse(answer(LEGACY_HERO)).plan;
    const made = fromV2({ ...written, acts: written.acts.map(withLegacyBeats), length: "short", canon: "keep" }, pack);
    expect(StoryPlan.parse(made).hero).toEqual(LEGACY_HERO);
  });

  it("still reads a stored plan whose hero predates the specific-stakes fields", () => {
    expect(StoryPlan.parse({ ...PLAN, hero: LEGACY_HERO }).hero).toEqual(LEGACY_HERO);
  });

  it("reads the craft hero and turns from a mystery answer, and shows them again to its repair", () => {
    const pack = getPack("genre", "mystery", 3)!;
    const { plan: planPrompt, repair } = shortPlannersOf(pack);
    const written = planPrompt.schema.parse(answer()).plan;
    const made = fromV2({ ...written, acts: written.acts.map(withLegacyBeats), length: "short", canon: "keep" }, pack);
    const stored = StoryPlan.parse(made);
    expect(stored.hero).toEqual(HERO);
    expect(stored.cast.map((c) => [c.speech, c.agenda])).toEqual(stored.cast.map((_, i) => [i ? undefined : "Short, dry sentences.", "To keep the house's good name."]));
    const shown = repair.render({ ...canonPlannerInput("", ["culprit"]), previous: stored, problems: ["Try again."] });
    for (const text of [HERO.standing, HERO.externalWant, HERO.personalWant, HERO.fear, HERO.thingAtRisk, HERO.whyItMatters, HERO.contradiction, HERO.vulnerability]) {
      expect(shown).toContain(text);
    }
    for (const text of ["Short, dry sentences.", "To keep the house's good name."]) expect(shown).toContain(text);
  });

  it("restricts current generic planners while preserving the legacy mystery answer shape", () => {
    const romance = getPack("genre", "romance", 3)!;
    const form = plannedFrom(romance, ROMANCE_SHORT);
    const acts = form.acts.map((act) => ({
      ...act,
      turns: act.turns.map((turn) => ({
        ...turn,
        attempt: "She asks before the room is cleared.",
        problemCreated: "The request tells the host she knows more than she should.",
      })),
    }));
    const genericAnswer = (pronouns: string) => ({
      reasoning: "r",
      plan: { ...form, acts, hero: { ...HERO, pronouns }, cast: people(form.cast) },
    });
    const current = plannedStorySchema(romance);
    expect(genericPrompts(romance).plan.system).toContain("pronouns: choose he/him or she/her");
    expect(genericLongForm(romance).spinePrompt.system).toContain("pronouns: choose he/him or she/her");
    expect(current.safeParse(genericAnswer("he/him")).success).toBe(true);
    expect(current.safeParse(genericAnswer("she/her")).success).toBe(true);
    expect(current.safeParse(genericAnswer("they/them")).success).toBe(false);

    const mystery = getPack("genre", "mystery", 2)!;
    const historical = shortPlanners(mystery, 110);
    const priorAnswer = answer({ ...LEGACY_HERO, pronouns: "they/them" });
    expect(historical.plan.schema.safeParse(priorAnswer).success).toBe(true);
    expect(shortPlannersOf(mystery).plan.version).toBe(194);
    expect(shortPlannersOf(mystery).plan.schema.safeParse(priorAnswer).success).toBe(false);
  });

  it("reads generic craft fields and causal turns into the plan and its repair form", () => {
    const pack = getPack("genre", "romance", 3)!;
    const form = plannedFrom(pack, ROMANCE_SHORT);
    const acts = form.acts.map((act) => ({
      ...act,
      turns: act.turns.map((turn) => ({
        ...turn,
        attempt: "She asks before the room is cleared.",
        problemCreated: "The request tells the host she knows more than she should.",
      })),
    }));
    const parsed = plannedStorySchema(pack).parse({ reasoning: "r", plan: { ...form, hero: HERO, cast: people(form.cast), acts } }).plan;
    const made = planFrom(pack, parsed, parsed.acts, parsed.actions, { book: ROMANCE_SHORT.book, length: "short", canon: "keep" });
    expect(made.hero).toEqual(HERO);
    expect(made.cast[0]).toMatchObject({ speech: "Short, dry sentences.", agenda: "To keep the house's good name." });
    expect(plannedFrom(pack, made)).toMatchObject({ hero: HERO, cast: made.cast });
    const repair = genericPrompts(pack).repair.render({
      ...canonPlannerInput("", pack.roles.map((role) => role.key)),
      previous: made,
      problems: ["Try again."],
    });
    for (const text of [HERO.externalWant, HERO.personalWant, HERO.fear, HERO.thingAtRisk, HERO.whyItMatters, HERO.contradiction, HERO.vulnerability]) {
      expect(repair).toContain(text);
    }
  });

  it("keeps the unreleased craft contract separate from released planner versions", () => {
    const mysteryV2 = getPack("genre", "mystery", 2)!;
    const mysteryV3 = getPack("genre", "mystery", 3)!;
    const romanceV2 = getPack("genre", "romance", 2)!;
    const romanceV3 = getPack("genre", "romance", 3)!;

    expect(shortPlannersOf(mysteryV2).plan.version).toBe(194);
    expect(shortPlannersOf(mysteryV2).plan.system).not.toContain(CRAFT_PLAN_RULES);
    expect(genericPrompts(romanceV2).plan.system).not.toContain(CRAFT_PLAN_RULES);
    expect(shortPlanners(mysteryV3, 180).plan.version).toBe(180);
    expect(shortPlannersOf(mysteryV3).plan.version).toBe(236);
    expect(shortPlannersOf(mysteryV3).plan.system).toContain(CRAFT_PLAN_RULES);
    expect(shortPlannersOf(mysteryV3).plan.system).toContain(CRAFT_ACT_FIELDS);
    expect(genericPrompts(romanceV3).plan.system).toContain(CRAFT_PLAN_RULES);
    expect(genericPrompts(romanceV3).plan.system).toContain(CRAFT_ACT_FIELDS);

    const noSpecificStakes = {
      ...plan,
      genre: { id: "mystery", version: 3 },
      hero: {
        standing: HERO.standing,
        externalWant: HERO.externalWant,
        personalWant: HERO.personalWant,
        fear: HERO.fear,
        contradiction: HERO.contradiction,
        vulnerability: HERO.vulnerability,
        speech: HERO.speech,
      },
    };
    expect(planningProblems(noSpecificStakes, SETTINGS).join("\n")).toContain("the protagonist needs a concrete thingAtRisk");
    expect(planningProblems(noSpecificStakes, SETTINGS).join("\n")).toContain("the protagonist needs a concrete whyItMatters");
    const shelfProblems = planningProblems(noSpecificStakes, SETTINGS, { requireSpecificStakes: false });
    expect(shelfProblems.filter((problem) => problem.includes("the protagonist needs a concrete"))).toEqual([]);
    expect(planningProblems({
      ...noSpecificStakes,
      hero: { ...noSpecificStakes.hero, externalWant: "" },
    }, SETTINGS, { requireSpecificStakes: false }).join("\n"))
      .toContain("the protagonist needs a concrete externalWant grounded in the book and reader choices");
    expect(planningProblems({ ...noSpecificStakes, genre: { id: "mystery", version: 2 } }, SETTINGS).join("\n"))
      .not.toContain("thingAtRisk");

    const noLastingCosts = {
      ...noSpecificStakes,
      hero: HERO,
      actions: noSpecificStakes.actions.map((action) =>
        action.after === 1 ? { ...action, effects: { ...action.effects, cost: null } } : action),
    };
    expect(planningProblems(noLastingCosts, SETTINGS).join("\n"))
      .not.toContain("chapter-1 choices with lasting costs need distinct costs");
    const repeatedLastingCosts = {
      ...noSpecificStakes,
      hero: HERO,
      actions: noSpecificStakes.actions.map((action) =>
        action.after === 1 ? { ...action, effects: { ...action.effects, cost: "A lasting cost." } } : action),
    };
    expect(planningProblems(repeatedLastingCosts, SETTINGS).join("\n"))
      .toContain("chapter-1 choices with lasting costs need distinct costs");
  });
});

describe("a story whose settings still hold the placeholder", () => {
  it("gives the writer the plan's own protagonist: the name, the about line and what the plan says of them", () => {
    const own = plan.telling!.viewpoints[0];
    const acts = plan.acts.map((act) => ({
      ...act,
      throughline: { want: "An answer.", personalStake: "A place is at risk.", opposition: "The account is closed.", change: "A new choice opens." },
      turns: act.beats.map((event) => ({
        event,
        situationChange: "Her position changes.",
        viewpointWant: "A clearer answer.",
        obstacle: "A missing page.",
        attempt: "She asks for the ledger before it is locked away.",
        problemCreated: "The request makes the clerk report her to the partner.",
        characterSubtext: [],
      })),
    }));
    const state = { ...emptyStory(), plan: { ...plan, genre: { id: "mystery", version: 3 }, stakes: "A household's living.", hero: HERO, acts }, settings: { ...SETTINGS, director: DIRECTOR_VERSION, protagonist: { name: PROTAGONIST, about: "" } }, chapter: 1 };
    const brief = briefFor(state);
    expect(brief.protagonist).toMatchObject({ name: own.name, ...HERO });
    expect(Brief.parse(brief).protagonist).toMatchObject({ name: own.name, ...HERO });
    expect(brief.present).toContain(own.name);
    const legacyBrief = briefFor({ ...state, plan: { ...state.plan!, hero: LEGACY_HERO } });
    expect(Brief.parse(legacyBrief).protagonist).toMatchObject(LEGACY_HERO);
    expect(legacyBrief.protagonist).not.toHaveProperty("thingAtRisk");
    expect(legacyBrief.protagonist).not.toHaveProperty("whyItMatters");
    const world = { id: "w", name: "A world", rating: null, profile: [], voice: [], characters: [], places: [] };
    const context = chapterContext(state, brief, world, [], "", false);
    const prompt = writerPrompt(context);
    expect(prompt.version).toBe(92);
    // The rule on gestures goes with the plan's speech: a story begun before it is written as it was.
    const begun = writerPrompt(chapterContext({ ...state, plan: { ...state.plan!, hero: LEGACY_HERO } }, legacyBrief, world, [], "", false));
    expect(begun.version).toBe(90);
    expect(begun.system).not.toContain("An action or gesture belongs");
    expect(prompt.system.replace(/An action or gesture belongs.*\n\n/, "")).toBe(begun.system);
    expect(prompt.system).not.toContain("Never list the courses or deeds open to the protagonist");
    expect(context.characters.find((c) => c.name === own.name)?.sheet).toBe(`${own.name} (the protagonist). ${own.about}`);
    expect(JSON.stringify([brief.present, brief.protagonist?.name, context.characters, context.voice.narration])).not.toContain(PROTAGONIST);
    expect(prompt.prompt).toContain("External want: To find who altered the account before the hearing.");
    expect(prompt.prompt).toContain("Personal want: To be trusted without having to beg for it.");
    expect(prompt.prompt).toContain(`Speech: ${HERO.speech}`);
    expect(prompt.prompt).toContain("What they try: She asks for the ledger before it is locked away.");
    expect(prompt.prompt).toContain("New problem this creates: The request makes the clerk report her to the partner.");
    expect(prompt.system).toContain("You are a novelist writing one chapter of a novel for one reader.");
  });

  it("removes legacy quoted sample dialogue from stored character sheets before the writer sees them", () => {
    const member = plan.cast.find((candidate) => candidate.name !== plan.telling!.viewpoints[0].name)!;
    const state = { ...emptyStory(), plan: { ...plan, cast: plan.cast.map((candidate) => candidate.key === member.key ? { ...candidate, sheet: "A careful clerk who wants to be trusted. “I should prefer to settle it myself.”", speech: "Measured, exact. ‘Let me see the account before I answer.’" } : candidate) }, settings: SETTINGS, chapter: 1 };
    const context = chapterContext(
      state,
      briefFor(state),
      { id: "w", name: "A world", rating: null, profile: [], voice: [], characters: [], places: [] },
      [],
      "",
      false,
    );
    const prompt = writerPrompt(context).prompt;

    expect(context.characters.find((character) => character.name === member.name)?.sheet).toContain("A careful clerk who wants to be trusted.");
    expect(context.characters.find((character) => character.name === member.name)?.sheet).not.toContain("I should prefer to settle it myself");
    expect(context.characters.find((character) => character.name === member.name)?.speech).toBe("Measured, exact.");
    expect(context.characters.find((character) => character.name === member.name)?.speech).toBe("Measured, exact.");
    expect(prompt).not.toContain("I should prefer to settle it myself");
    expect(prompt).not.toContain("Let me see the account before I answer");
  });
});

describe("checked book speech samples", () => {
  it("gives on-stage book characters their samples, not invented characters", () => {
    const bookMember = plan.cast[0]!;
    const inventedMember = plan.cast[1]!;
    const bookName = "Agnes Pell";
    const sample = "“The lamp is lit, though the harbour is dark.”";
    const state = {
      ...emptyStory(),
      plan: {
        ...plan,
        cast: plan.cast.map((member) => ({
          ...member,
          worldName: member.key === bookMember.key ? bookName : member.key === inventedMember.key ? null : member.worldName,
        })),
      },
      settings: SETTINGS,
      chapter: 1,
    };
    const world = {
      id: "w",
      name: "A world",
      rating: null,
      profile: [],
      voice: [],
      characters: [{ name: bookName, description: "" }],
      places: [],
    };
    const context = chapterContext(state, briefFor(state), world, [], "", false, [], new Map([[bookName, [sample]]]));
    const prompt = writerPrompt(context).prompt;
    const bookCharacter = context.characters.find((character) => character.name === bookMember.name);
    const inventedCharacter = context.characters.find((character) => character.name === inventedMember.name);

    expect(bookCharacter?.speechSamples).toEqual([sample]);
    expect(inventedCharacter?.speechSamples).toBeUndefined();
    expect(prompt).toContain("Speech samples (register and rhythm only; do not reuse any line):");
    expect(prompt).toContain(sample);
    expect(writerPrompt(context).version).toBe(91);
    expect(prompt.match(/<speech_sample>/gu)).toHaveLength(1);
  });

  it("applies the cast-sheet spoiler gate to samples and filters secret lines until the last chapter", () => {
    const secret = plan.threads[0]!.answer.text;
    const [visible, hidden] = plan.cast;
    const visibleBookName = "Visible book name";
    const hiddenBookName = "Hidden book name";
    const state = {
      ...emptyStory(),
      plan: {
        ...plan,
        cast: plan.cast.map((member) =>
          member.key === visible!.key
            ? { ...member, worldName: visibleBookName }
            : member.key === hidden!.key
              ? { ...member, worldName: hiddenBookName, sheet: `${member.sheet} ${secret}` }
              : member,
        ),
      },
      settings: SETTINGS,
      chapter: 1,
    };
    const baseBrief = briefFor(state);
    const brief = { ...baseBrief, present: [visible!.name, hidden!.name] };
    const samples = new Map([
      [visibleBookName, ["A safe cadence sample.", secret]],
      [hiddenBookName, ["A hidden character's sample."]],
    ]);
    const early = chapterContext(state, brief, { id: "w", name: "A world", rating: null, profile: [], voice: [], characters: [], places: [] }, [], "", false, [], samples);
    const last = chapterContext(
      state,
      { ...brief, chapter: { number: brief.chapter.of, of: brief.chapter.of } },
      { id: "w", name: "A world", rating: null, profile: [], voice: [], characters: [], places: [] },
      [],
      "",
      true,
      [],
      samples,
    );

    expect(early.characters.find((character) => character.name === visible!.name)?.speechSamples).toEqual(["A safe cadence sample."]);
    expect(early.characters.find((character) => character.name === hidden!.name)?.speechSamples).toBeUndefined();
    expect(last.characters.find((character) => character.name === visible!.name)?.speechSamples).toEqual(["A safe cadence sample.", secret]);
    expect(last.characters.find((character) => character.name === hidden!.name)?.speechSamples).toEqual(["A hidden character's sample."]);
  });

  it("loads only checked samples from book passages at or before the story's seat", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "story-speech-"));
    const previousDirectory = process.env.STORY_SPEECH;
    let drop: (() => Promise<void>) | undefined;
    try {
      const testDb = await createTestDb();
      drop = testDb.drop;
      const world = await buildWorld(testDb.db);
      const pinned = await pinFor(testDb.db, world.worldId);
      const [early, late] = await passageTexts(testDb.db, [para(1, 1), para(3, 1)]);
      await writeFile(
        path.join(directory, `${world.worldId}.json`),
        JSON.stringify({
          "Agnes Pell": [
            { address: para(1, 1), text: early },
            { address: para(3, 1), text: late },
          ],
        }),
      );
      process.env.STORY_SPEECH = directory;

      const whole = await loadSpeechSamples(testDb.db, world.worldId, pinned, {});
      const cut = await loadSpeechSamples(testDb.db, world.worldId, pinned, { asOf: part(1) });
      expect(whole.get("Agnes Pell")).toEqual([early, late]);
      expect(cut.get("Agnes Pell")).toEqual([early]);
    } finally {
      if (previousDirectory === undefined) delete process.env.STORY_SPEECH;
      else process.env.STORY_SPEECH = previousDirectory;
      await drop?.();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
