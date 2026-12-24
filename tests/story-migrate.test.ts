import { describe, expect, it } from "vitest";
import { SETTINGS } from "@/fixtures/stories/settlement";
import { briefFor } from "@/src/story/director";
import { StoryPlanV3, type StoryPlan } from "@/src/story/plan";
import { applyFill, FillOutputSchema, fillPlan, fillProblems, fillPrompt, turnsNeeded, type FillOutput } from "@/src/story/planner-fill";
import { peopleRule } from "@/src/story/planner";
import { PlannedHero } from "@/src/story/plan-parts";
import { DIRECTOR_VERSION, emptyStory } from "@/src/story/state";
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

describe("the plan-filling step", () => {
  const plan = convertPlan(oldPlan);
  // The second chapter has two turns where its brief needs three: the fill must add one between its own events.
  const thin: StoryPlan = { ...plan, acts: plan.acts.map((act, i) => (i === 1 ? { ...act, turns: act.turns?.slice(0, 2), beats: act.beats.slice(0, 2) } : act)) };

  /** What a model would answer for a plan: a hero, every cast member, and each chapter's want with the turns it needs added between its events. */
  const answer = (p: StoryPlan): FillOutput => {
    const needed = turnsNeeded(p, SETTINGS);
    return {
      reasoning: "",
      hero: { pronouns: "she/her", standing: "A copyist who came to the bank to pay her brother's fees.", fear: "That the forged order is traced back to her hand." },
      cast: p.cast.map((c) => ({ key: c.key, speech: "", agenda: `${c.name} wants the matter closed quietly.` })),
      chapters: p.acts.map((act) => {
        const events = (act.turns ?? []).map((t) => t.event);
        const added = Array.from({ length: Math.max(0, needed.get(act.number)! - events.length) }, (_, n) => `An added turn ${n + 1}.`);
        return {
          number: act.number,
          throughline: { want: "to keep her name off the order", personalStake: "her brother's fees", opposition: "the bank's own ledgers", change: "she must decide whom to trust" },
          turns: [...events.slice(0, 1), ...added, ...events.slice(1)].map((event) => ({ event, situationChange: `After "${event}", she has less room to act.`, viewpointWant: "to keep her place", obstacle: "the ledger clerk" })),
        };
      }),
    };
  };

  it("writes the hero, the cast's agenda and the turns a chapter lacks, between its own events, and nothing else", () => {
    const filled = applyFill(thin, answer(thin));
    expect(fillProblems(thin, filled, SETTINGS)).toEqual([]);
    expect(filled.hero?.pronouns).toBe("she/her");
    expect(filled.acts[1].turns?.map((t) => t.event)).toEqual([thin.acts[1].turns![0].event, "An added turn 1.", thin.acts[1].turns![1].event]);
    expect(filled.acts[1].beats).toEqual(filled.acts[1].turns?.map((t) => t.event));
    expect(filled.stakes).toBe(thin.stakes);
  });

  it("restricts inferred pronouns but carries an already stored choice into the chapter brief", () => {
    const inferred = { pronouns: "they/them", standing: "A copyist.", fear: "Losing her place." };
    expect(PlannedHero.safeParse(inferred).success).toBe(false);
    expect(FillOutputSchema.shape.hero.safeParse(inferred).success).toBe(false);
    expect(peopleRule("the answer")).toContain("choose he/him or she/her to match the protagonist's name and the forms of address");
    expect(fillPrompt.system).toContain("Use the story evidence, not a name list or a text-matching rule.");

    const stored: StoryPlan = {
      ...thin,
      hero: { pronouns: "they/them", standing: "A copyist.", fear: "Losing her place." },
    };
    const filled = applyFill(stored, answer(stored));
    const brief = briefFor({ ...emptyStory(), plan: filled, settings: { ...SETTINGS, director: DIRECTOR_VERSION } });
    expect(brief.protagonist?.pronouns).toBe("they/them");
    const preferred = briefFor({
      ...emptyStory(),
      plan: filled,
      settings: { ...SETTINGS, protagonist: { ...SETTINGS.protagonist, pronouns: "he" }, director: DIRECTOR_VERSION },
    });
    expect(preferred.protagonist?.pronouns).toBe("he/him");
  });

  it("keeps a chapter's own throughline, a turn that is its own, and a cast member's speech, and writes only the stand-ins", () => {
    const own: StoryPlan = {
      ...thin,
      cast: thin.cast.map((c, i) => (i === 0 ? { ...c, speech: "Clipped sentences, no adjectives." } : c)),
      acts: thin.acts.map((act, i) =>
        i === 0
          ? { ...act, throughline: { want: "to get the letter back", personalStake: "her brother's name", opposition: "the bank's clerks", change: "she tells the truth" }, turns: act.turns?.map((t, j) => (j === 0 ? { ...t, situationChange: "She now holds the only copy of the order." } : t)) }
          : act,
      ),
    };
    const filled = applyFill(own, answer(own));
    expect(filled.acts[0].throughline).toEqual(own.acts[0].throughline);
    expect(filled.acts[0].turns?.[0].situationChange).toBe("She now holds the only copy of the order.");
    expect(filled.acts[1].throughline).toEqual(answer(own).chapters[1].throughline);
  });

  it("refuses a fill that changes one of the plan's events, gives a chapter the story's stakes as its want, or leaves a chapter short of its turns", () => {
    const changed = answer(thin);
    changed.chapters[0].turns[0].event = "Something else happens.";
    expect(fillProblems(thin, applyFill(thin, changed), SETTINGS)).toContainEqual(expect.stringContaining("changes or drops one of its events"));
    const stakes = answer(thin);
    stakes.chapters[0].throughline.want = thin.stakes ?? thin.hook;
    expect(fillProblems(thin, applyFill(thin, stakes), SETTINGS)).toContainEqual(expect.stringContaining("is the story's stakes"));
    expect(fillProblems(thin, thin, SETTINGS)).toContainEqual(expect.stringMatching(/^chapter 2 has 2 turns .* use at least 3/));
    const crowded = answer(thin);
    crowded.chapters[0].turns.push(...Array.from({ length: 6 }, (_, i) => ({ ...crowded.chapters[0].turns[0], event: `An added event ${i}.` })));
    expect(fillProblems(thin, applyFill(thin, crowded), SETTINGS)).toContainEqual(expect.stringMatching(/^chapter 1 has \d+ turns .* use at most/));
  });

  it("refuses a fill whose protagonist's pronouns copy a fixed secret", () => {
    const copied = {
      ...answer(thin),
      hero: { ...answer(thin).hero, pronouns: thin.threads[0].answer.details[0].text },
    } as unknown as FillOutput;
    expect(fillProblems(thin, applyFill(thin, copied), SETTINGS)).toContain("a text the fill writes copies a fixed secret");
  });

  it("does not call the model for a plan with no stakes, whose turns the writer would never be sent", async () => {
    const refused = await fillPlan({} as never, { ...thin, stakes: null }, SETTINGS, "unit");
    expect(refused).toMatchObject({ ok: false, problems: [expect.stringContaining("no stakes")] });
  });
});
