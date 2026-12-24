// Plan version 2: the plan as the planner writes it and as every story begun before the genre-neutral core stored it
// (plan/book-engine/b-story-core-and-packs.md, B6). It is a mystery's own shape: a culprit, clues that point at the
// culprit, the motive, the means or a false suspect, and how many of them piece the truth together. The planner still
// historical prompts and stored plans retain this shape, and fromV2 turns it into the plan the engine reads: one
// whodunit thread of plan v3. New mystery answers use PlannedStoryV2WithTurns and derive the legacy beats before fromV2.
// toV2 is the way back, for showing a planner the plan it made. Stored version-2 logs are read through fromV2 and never rewritten.
import { z } from "zod";
import { Act, Blurb, CastMember, LegacyPlannedHero, Part, PlannedHero, PlannedHeroCraft, PlannedPerson, PlannerAct, PlannerActCraft, PlannedTelling, Signature, Stakes, Telling, key, line, BookMaterial, withoutNullPeople } from "./plan-parts";
import type { Rule } from "./rules";
import type { Action, Hero, StoryPlan, Thread } from "./plan";
import { CANONS, LENGTHS } from "./terms";

export const Clue = z.object({
  key,
  /** The clue as the protagonist comes upon it, in plain words. */
  text: line,
  /** What the clue points to once it is understood. Shown only in the final chapter. */
  meaning: line,
  pointsTo: z.enum(["culprit", "motive", "means", "false-suspect"]),
});

export const EffectsV2 = z.object({
  /** Clues the protagonist comes upon in the next chapter because of this action. */
  clues: z.array(key),
  /** Story flags this action sets, for later requirements. */
  flags: z.array(key),
  /**
   * What taking it costs the protagonist or someone near them, as later chapters will feel it ("Lisle no longer
   * trusts her"), or null. Never shown to the reader as a cost; it reaches the prose through later briefs and darkens
   * the ending.
   */
  cost: line.nullable(),
});

export const ActionV2 = z.object({
  key,
  /** Offered at the end of this chapter: any chapter but the last. The one after the second to last names someone and ends the story. */
  after: z.number().int().min(1).max(23),
  kind: z.enum(["deed", "course"]),
  /** The choice as a moment of the story, plainly: "Hester keeps the letter to herself", "Follow the junior clerk". */
  label: line,
  /** For a reckoning: the cast key the protagonist names or confronts as the one behind it. After chapter 2 only. */
  accuses: key.nullable(),
  requires: z.object({ clues: z.array(key), flags: z.array(key) }),
  effects: EffectsV2,
  /** What happens in the next chapter because of it: the first must of that chapter's brief. */
  outcome: line,
  /** Where the next chapter opens, or null for the act's own place. */
  place: line.nullable(),
  /** Cast keys this action brings on stage in the next chapter, besides the act's. */
  present: z.array(key),
});
export type ActionV2 = z.infer<typeof ActionV2>;

export const StoryPlanV2 = z.object({
  title: z.string().trim().min(1).max(80),
  /** The back-cover line. */
  hook: line,
  /** The central question the story answers. */
  question: line,
  /** What is at stake, in one line, spoiler-free. Null on plans made before it was asked for. */
  stakes: Stakes.nullable().default(null),
  /** The back-cover paragraph: who, where and what is wrong, spoiler-free. Null on plans made before it was asked for. */
  blurb: Blurb.nullable().default(null),
  /** How the story is told. Null on plans made before it was asked for: such a plan is not offered as a title. */
  telling: Telling.nullable().default(null),
  cast: z.array(CastMember).min(2).max(8),
  /** Fixed secrets: true from the start, hidden from the writer until the final chapter. */
  secrets: z.object({
    culprit: key,
    motive: line,
    means: line,
    /** The whole truth in a paragraph, as the final chapter may tell it. */
    truth: z.string().trim().min(1).max(1500),
  }),
  /** Everyone the reader may reasonably suspect, culprit included. */
  suspects: z.array(key).min(2),
  clues: z.array(Clue).min(3).max(8),
  acts: z.array(Act).min(3).max(24),
  /** The parts a longer story is divided into, in order, covering every chapter: the novel's acts. Absent on a short story. */
  parts: z.array(Part).min(2).max(8).optional(),
  actions: z.array(ActionV2).min(6).max(80),
  /** How many clues pointing at the culprit, motive or means the protagonist needs to have pieced the truth together. */
  proofNeeded: z.number().int().min(1).max(6),
  /** How the truth comes to light in the last chapter when the protagonist has not pieced it together. */
  reveal: line,
  /** For each tone of ending, where the story leaves the protagonist and the people around them. */
  endings: z.object({ hopeful: line, bittersweet: line, dark: line }),
  /** What the planner is checked against for sameness with earlier plans. Null on plans made before it was asked for. */
  signature: Signature.nullable().default(null),
  /** What the book says of the world's people cast in this story, copied from the world by code when the plan is made. */
  book: BookMaterial.optional(),
  /** The length the story was planned for; absent on plans made before it was recorded, which are short. */
  length: z.enum(LENGTHS).optional(),
  /** How close to the book it was planned to keep; absent on plans made before it was recorded, which kept close. */
  canon: z.enum(CANONS).optional(),
});
/** A stored version-2 plan has no hero, speech or agenda; a newer answer in this form may. */
export type StoryPlanV2 = Omit<z.infer<typeof StoryPlanV2>, "cast"> & {
  hero?: Hero | null;
  cast: (z.infer<typeof CastMember> & { speech?: string | null; agenda?: string | null })[];
};

/** The legacy answer shape: no book material, length or canon, with the signature, stakes, blurb and telling required. */
export const PlannedStoryV2 = StoryPlanV2.omit({ book: true, length: true, canon: true }).extend({
  stakes: Stakes,
  blurb: Blurb,
  telling: PlannedTelling,
  signature: Signature,
});
export type PlannedStoryV2 = z.infer<typeof PlannedStoryV2>;

/** The new planner answer shape: turns are returned and beats are derived for the engine. */
export const PlannedStoryV2WithTurns = PlannedStoryV2.omit({ acts: true, parts: true }).extend({
  acts: z.array(PlannerAct).min(3).max(24),
});
export type PlannedStoryV2WithTurns = z.infer<typeof PlannedStoryV2WithTurns>;

/** The same, saying who the protagonist is, how each person talks and what they want. */
export const PlannedStoryV2WithPeople = PlannedStoryV2WithTurns.extend({
  hero: PlannedHero,
  cast: z.array(PlannedPerson).min(2).max(8),
});

/** The former people answer, retained for plans requested with its original prompt version. */
export const PlannedStoryV2WithPeopleLegacy = PlannedStoryV2WithTurns.extend({
  hero: LegacyPlannedHero,
  cast: z.array(PlannedPerson).min(2).max(8),
});

/** The unreleased fiction-craft answer keeps its added protagonist arc fields in the stored plan. */
export const PlannedStoryV2WithPeopleCraft = PlannedStoryV2.omit({ acts: true, parts: true }).extend({
  acts: z.array(PlannerActCraft).min(3).max(24),
  hero: PlannedHeroCraft,
  cast: z.array(PlannedPerson).min(2).max(8),
});

/** The key and kind of the one thread a version-2 plan has. */
export const WHODUNIT = "whodunit";
const MYSTERY = { id: "mystery", version: 1 } as const;

const PROOF: Rule = { kind: "revealed", thread: WHODUNIT, atLeast: "proof" };

/**
 * A version-2 plan as plan v3: its culprit, motive, means and truth are the one whodunit thread's hidden answer, its
 * clues the thread's reveals (the proof ones pointing at the culprit, the motive or the means), proofNeeded and the
 * suspects the thread's, and how the truth comes to light when it is not pieced together an outcome. The actions that
 * end the story name someone (or no one) for the thread; the cast the thread names are given their roles.
 */
export function fromV2(old: StoryPlanV2, genre: { id: string; version: number } = MYSTERY): StoryPlan {
  const { secrets, suspects, clues, proofNeeded, reveal, actions, cast, hero, ...rest } = old;
  const last = old.acts.length - 1;
  const roleOf = (k: string) => (k === secrets.culprit ? "culprit" : suspects.includes(k) ? "false-suspect" : null);
  const thread: Thread = {
    key: WHODUNIT,
    kind: WHODUNIT,
    question: old.question,
    answer: {
      target: secrets.culprit,
      text: secrets.truth,
      details: [
        { key: "motive", text: secrets.motive },
        { key: "means", text: secrets.means },
      ],
    },
    suspects,
    reveals: clues.map((c) => ({ key: c.key, text: c.text, meaning: c.meaning, pointsTo: c.pointsTo })),
    proofNeeded,
    opensIn: 1,
    resolvesIn: old.acts.length,
    outcomes: [
      { key: "pieced-together", when: PROOF, line: "" },
      { key: "by-events", when: { kind: "not", rule: PROOF }, line: reveal },
    ],
  };
  return {
    genre,
    ...rest,
    ...(hero ? { hero } : {}),
    cast: cast.map((c) => ({ ...withoutNullPeople(c), role: roleOf(c.key) })),
    threads: [thread],
    actions: actions.map(({ accuses, requires, effects, ...a }): Action => ({
      ...a,
      requires: { reveals: requires.clues, flags: requires.flags },
      effects: { reveals: effects.clues, flags: effects.flags, cost: effects.cost, ...(a.after === last || accuses !== null ? { names: { thread: WHODUNIT, target: accuses } } : {}) },
    })),
  };
}

/** A value as JSON with every object's keys in order, to tell whether two plans are the same plan. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v));

/**
 * The version-2 form of a plan, for the planner interchange only: the repair prompt shows a planner the plan it made, in the
 * form it wrote it. That form can hold exactly what fromV2 makes of it (one whodunit thread, its two outcomes, a motive and a
 * means, naming only at the last choice, no standings and no other roles), so this throws for any plan that would not come
 * back the same through fromV2: a plan with more rules or effects than the form has would lose them silently otherwise.
 */
export function toV2(plan: StoryPlan): StoryPlanV2 {
  const [thread, ...others] = plan.threads;
  if (!thread || others.length || thread.kind !== WHODUNIT || plan.genre.id !== MYSTERY.id) throw new Error("only a mystery with one whodunit thread has a version-2 form");
  const motive = thread.answer.details.find((d) => d.key === "motive")?.text;
  const means = thread.answer.details.find((d) => d.key === "means")?.text;
  const reveal = thread.outcomes.find((o) => o.key === "by-events")?.line;
  if (!thread.answer.target || !motive || !means || reveal === undefined) throw new Error("the whodunit thread lacks a culprit, motive, means or reveal");
  // Built in the order the planner's schema has them, so what a planner is shown reads as what it wrote.
  const form: StoryPlanV2 = {
    title: plan.title,
    hook: plan.hook,
    question: plan.question,
    stakes: plan.stakes,
    blurb: plan.blurb,
    telling: plan.telling,
    cast: plan.cast.map((c) => withoutNullPeople({ key: c.key, name: c.name, part: c.part, sheet: c.sheet, worldName: c.worldName, age: c.age, speech: c.speech, agenda: c.agenda })),
    secrets: { culprit: thread.answer.target, motive, means, truth: thread.answer.text },
    suspects: thread.suspects,
    clues: thread.reveals.map((r) => ({ key: r.key, text: r.text, meaning: r.meaning, pointsTo: r.pointsTo as "culprit" | "motive" | "means" | "false-suspect" })),
    acts: plan.acts,
    ...(plan.parts ? { parts: plan.parts } : {}),
    actions: plan.actions.map((a) => ({
      key: a.key,
      after: a.after,
      kind: a.kind,
      label: a.label,
      accuses: a.effects.names?.target ?? null,
      requires: { clues: a.requires.reveals, flags: a.requires.flags },
      effects: { clues: a.effects.reveals, flags: a.effects.flags, cost: a.effects.cost },
      outcome: a.outcome,
      place: a.place,
      present: a.present,
    })),
    proofNeeded: thread.proofNeeded,
    reveal,
    endings: plan.endings,
    signature: plan.signature,
    ...(plan.hero ? { hero: plan.hero } : {}),
    ...(plan.book ? { book: plan.book } : {}),
    ...(plan.length ? { length: plan.length } : {}),
    ...(plan.canon ? { canon: plan.canon } : {}),
  };
  // How the plan is told in sections (tellings) and what a teller gets wrong (misreadings) are the planner's own second answer, shown beside this form; its tags are asked for again with a repair.
  const told = { ...plan, tellings: undefined, misreadings: undefined, documents: undefined, tags: undefined };
  if (canonical(fromV2(form, plan.genre)) !== canonical(told)) throw new Error("this plan has rules, effects, roles or threads that the planner's whodunit form cannot hold");
  return form;
}
