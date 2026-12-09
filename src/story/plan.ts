// The story plan: what a story is, decided before a word of it is written (plan/story-creator.md, "The story plan").
// S1 shape: one mystery, three chapters, two choices. Chapter 1 sets up, chapter 2 investigates, chapter 3 is the
// reckoning, whose kind is read from state. Strict-schema friendly: every field is required; "none" is null or [].
import { z } from "zod";

const key = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a short lowercase key, such as hurd or green-ink");
const line = z.string().trim().min(1).max(600);
const lines = z.array(line);

export const CastMember = z.object({
  key,
  name: z.string().trim().min(1).max(80),
  /** What the reader may know of them: "a solicitor's clerk". Never their plot role. */
  part: z.string().trim().min(1).max(120),
  /** Appearance, manner, wants, how they speak. Public only: no secrets. */
  sheet: z.string().trim().min(1).max(1200),
  /** The world entity this character is, or null for someone invented for this story. */
  worldName: z.string().nullable(),
  age: z.enum(["adult", "minor", "unknown"]),
});

export const Clue = z.object({
  key,
  /** The clue as the protagonist comes upon it, in plain words. */
  text: line,
  /** What the clue points to once it is understood. Shown only in the final chapter. */
  meaning: line,
  pointsTo: z.enum(["culprit", "motive", "means", "false-suspect"]),
});

export const Effects = z.object({
  /** Clues the protagonist comes upon in the next chapter because of this action. */
  clues: z.array(key),
  /** Story flags this action sets, for later requirements. */
  flags: z.array(key),
  /** How much nearer this brings the protagonist to being caught or ruined (0 to 3). */
  danger: z.number().int().min(0).max(3),
});

export const Action = z.object({
  key,
  /** Offered at the end of chapter 1 or 2. */
  after: z.union([z.literal(1), z.literal(2)]),
  /** What the protagonist does, plainly: "Follow the junior clerk when he leaves". */
  label: line,
  /** What it risks, stated to the reader with the choice. */
  risk: line,
  /** For an accusation: the cast key accused. Accusations are offered after chapter 2 only. */
  accuses: key.nullable(),
  requires: z.object({ clues: z.array(key), flags: z.array(key) }),
  effects: Effects,
  /** What happens in the next chapter because of it: the first must of that chapter's brief. */
  outcome: line,
  /** Where the next chapter opens, or null for the act's own place. */
  place: line.nullable(),
  /** Cast keys this action brings on stage in the next chapter, besides the act's. */
  present: z.array(key),
});

export const Act = z.object({
  number: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  place: line,
  time: line,
  /** Cast keys on stage, besides the protagonist. */
  present: z.array(key),
  /** Beats that land in this chapter whatever was chosen. */
  beats: lines,
  /** What this chapter must not show, besides the fixed secrets. */
  mustNot: lines,
  /** What the last paragraph lands on. Null for chapter 3, which ends the story. */
  hook: line.nullable(),
});

export const ENDING_KINDS = ["solved", "unproven", "wrong", "escaped", "caught"] as const;
export type EndingKind = (typeof ENDING_KINDS)[number];

/** The kind of wrong at the centre of a story, and where the thing it turns on was kept: what planners vary from plan to plan. */
export const CRIME_KINDS = ["theft", "forgery", "fraud", "blackmail", "arson-or-damage", "poisoning", "disappearance", "impersonation", "smuggling", "sabotage"] as const;
export const HIDING_PLACES = ["locked-furniture", "on-a-person", "another-building", "in-plain-sight", "destroyed-or-altered", "passed-to-someone", "outdoors", "not-applicable"] as const;

export const Signature = z.object({
  crime: z.enum(CRIME_KINDS).describe("The kind of wrong the story turns on"),
  hiding: z.enum(HIDING_PLACES).describe("Where the stolen, forged or hidden thing was kept; not-applicable if nothing was"),
});

export const StoryPlan = z.object({
  title: z.string().trim().min(1).max(80),
  /** The back-cover line. */
  hook: line,
  /** The central question the story answers. */
  question: line,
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
  acts: z.array(Act).length(3),
  actions: z.array(Action).min(6).max(16),
  /** How many clues pointing at the culprit, motive or means an accusation needs to be proven. */
  proofNeeded: z.number().int().min(1).max(4),
  /** Danger at which the protagonist is caught or ruined before the end. */
  dangerLimit: z.number().int().min(2).max(6),
  /** For each kind of ending, what the final chapter must make happen. */
  endings: z.object({ solved: line, unproven: line, wrong: line, escaped: line, caught: line }),
  /** What the planner is checked against for sameness with earlier plans. Null on plans made before it was asked for. */
  signature: Signature.nullable().default(null),
});
export type StoryPlan = z.infer<typeof StoryPlan>;

/** What the planner returns: the same plan, with the signature required. */
export const PlannedStory = StoryPlan.extend({ signature: Signature });
export type Action = z.infer<typeof Action>;

/** Every rule code can check on a plan before a reader sees it. Returns the problems; empty means usable. */
export function checkPlan(plan: StoryPlan): string[] {
  const problems: string[] = [];
  const cast = new Set(plan.cast.map((c) => c.key));
  const clues = new Set(plan.clues.map((c) => c.key));
  const dup = (keys: string[], what: string) => {
    const seen = new Set<string>();
    for (const k of keys) {
      if (seen.has(k)) problems.push(`${what} "${k}" is used twice`);
      seen.add(k);
    }
  };
  dup(plan.cast.map((c) => c.key), "cast key");
  dup(plan.clues.map((c) => c.key), "clue key");
  dup(plan.actions.map((a) => a.key), "action key");

  if (!plan.suspects.includes(plan.secrets.culprit)) problems.push("the culprit is not among the suspects");
  for (const k of [plan.secrets.culprit, ...plan.suspects]) if (!cast.has(k)) problems.push(`unknown cast key "${k}"`);
  if (new Set(plan.suspects).size < 2) problems.push("a mystery needs at least two suspects");

  plan.acts.forEach((act, i) => {
    if (act.number !== i + 1) problems.push(`act ${i + 1} is numbered ${act.number}`);
    for (const k of act.present) if (!cast.has(k)) problems.push(`act ${act.number}: unknown cast key "${k}"`);
    if (act.number < 3 && !act.hook) problems.push(`act ${act.number} needs a hook`);
    if (act.number === 3 && act.hook) problems.push("the last chapter ends the story and has no hook");
  });

  for (const a of plan.actions) {
    const where = `action "${a.key}"`;
    for (const k of [...a.requires.clues, ...a.effects.clues]) if (!clues.has(k)) problems.push(`${where}: unknown clue "${k}"`);
    for (const k of a.present) if (!cast.has(k)) problems.push(`${where}: unknown cast key "${k}"`);
    if (a.accuses !== null) {
      if (a.after !== 2) problems.push(`${where}: accusations come after chapter 2`);
      if (!cast.has(a.accuses)) problems.push(`${where}: accuses unknown "${a.accuses}"`);
    }
    const flagSetter = plan.actions.some((b) => b.after < a.after && b.effects.flags.some((f) => a.requires.flags.includes(f)));
    if (a.requires.flags.length && !flagSetter) problems.push(`${where}: requires a flag nothing earlier sets`);
  }
  for (const after of [1, 2] as const) {
    const offered = plan.actions.filter((a) => a.after === after);
    if (offered.filter((a) => !a.requires.clues.length && !a.requires.flags.length).length < 2) {
      problems.push(`after chapter ${after}: at least two actions must be open whatever happened before`);
    }
  }
  const accusations = plan.actions.filter((a) => a.accuses !== null);
  if (!accusations.some((a) => a.accuses === plan.secrets.culprit)) problems.push("no action accuses the culprit");
  if (!accusations.some((a) => a.accuses !== plan.secrets.culprit)) problems.push("no action makes a wrong accusation");
  if (!plan.actions.some((a) => a.after === 2 && a.accuses === null)) problems.push("after chapter 2 there must be a way not to accuse anyone");

  for (const a of plan.actions.filter((x) => x.after === 2 && x.effects.clues.length)) {
    problems.push(`action "${a.key}": clues found after chapter 2 come too late to count`);
  }
  const required = new Set(plan.actions.flatMap((a) => a.requires.flags));
  for (const f of new Set(plan.actions.flatMap((a) => a.effects.flags))) if (!required.has(f)) problems.push(`flag "${f}" is set but nothing requires it`);

  for (const part of ["culprit", "motive", "means"] as const) {
    if (!plan.clues.some((c) => c.pointsTo === part)) problems.push(`no clue points at the ${part}`);
  }

  const proof = plan.clues.filter((c) => c.pointsTo !== "false-suspect").length;
  if (proof < plan.proofNeeded) problems.push(`proofNeeded is ${plan.proofNeeded} but only ${proof} clues point at the truth`);
  const found = new Set(plan.actions.flatMap((a) => a.effects.clues));
  for (const c of plan.clues) if (!found.has(c.key)) problems.push(`clue "${c.key}" can never be found`);
  return problems;
}
