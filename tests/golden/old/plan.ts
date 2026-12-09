// FROZEN COPY of the story engine as it was before the genre-neutral port (src/story at a08986a: plan v2, culprit, clues and
// proofNeeded). The golden test (tests/golden/golden.test.ts) holds the ported engine to this one, byte for byte. Do not
// edit it, and do not import it from src.
// The story plan: what a story is, decided before a word of it is written (plan/story-creator.md, "The story plan").
// S1 shape: one mystery, three chapters, two choices. Chapter 1 sets up, chapter 2 investigates, chapter 3 is the
// reckoning, where the truth always comes out and the ending's tone is read from state. Every route is a whole story:
// there is no losing and no early end (owner's decisions, 9 December 2026). Strict-schema friendly: every field is
// required; "none" is null or [].
import { z } from "zod";
import { AXES } from "@/src/world/operations";
import { CANONS, LENGTH_CHAPTERS, LENGTHS } from "@/src/story/terms";

/** The most chapters a plan has. */
export const MAX_CHAPTERS = 24;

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

/** A stretch of chapters with one purpose in the story, written by the planner and used by the director for pacing. */
export const Part = z.object({
  title: z.string().trim().min(1).max(80),
  /** The chapter it begins at and the chapter it ends with. */
  from: z.number().int().min(1).max(MAX_CHAPTERS),
  to: z.number().int().min(1).max(MAX_CHAPTERS),
  /** What the part is for, as story: what turns in it, so the director can tighten or rest. */
  purpose: z.string().trim().min(1).max(300),
});
export type Part = z.infer<typeof Part>;

export const Effects = z.object({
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

/** A deed is what the protagonist does or says ("Agnes keeps the letter to herself"); a course is where the story goes ("Follow Tench to the docks"). */
export const ACTION_KINDS = ["deed", "course"] as const;

export const Action = z.object({
  key,
  /** Offered at the end of this chapter: any chapter but the last. The one after the second to last names someone and ends the story. */
  after: z.number().int().min(1).max(MAX_CHAPTERS - 1),
  kind: z.enum(ACTION_KINDS),
  /** The choice as a moment of the story, plainly: "Hester keeps the letter to herself", "Follow the junior clerk". */
  label: line,
  /** For a reckoning: the cast key the protagonist names or confronts as the one behind it. After chapter 2 only. */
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

/**
 * One chapter's plan. A plan has one per chapter (three for a short story, about ten for a medium one, about twenty for
 * a novel), in order, grouped into `parts` for pacing. The name is the plan's old one: a short story's chapters were its acts.
 */
export const Act = z.object({
  number: z.number().int().min(1).max(MAX_CHAPTERS),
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

/** The fewest routes that reach a hopeful ending in a new plan: hope is found more than one way (owner, 9 December 2026: "at least a few routes"). */
export const HOPEFUL_ROUTES = 3;
/** The fewest first choices those routes start from, so no one choice after chapter 1 decides whether hope is still open. */
export const HOPEFUL_OPENINGS = 2;

/** Every ending closes the story and tells the truth; they differ in what it cost and where it leaves the protagonist. */
export const ENDING_KINDS = ["hopeful", "bittersweet", "dark"] as const;
export type EndingKind = (typeof ENDING_KINDS)[number];

/** The kind of wrong at the centre of a story, and where the thing it turns on was kept: what planners vary from plan to plan. */
export const CRIME_KINDS = ["theft", "forgery", "fraud", "blackmail", "arson-or-damage", "poisoning", "disappearance", "impersonation", "smuggling", "sabotage"] as const;
export const HIDING_PLACES = ["locked-furniture", "on-a-person", "another-building", "in-plain-sight", "destroyed-or-altered", "passed-to-someone", "outdoors", "not-applicable"] as const;

export const Signature = z.object({
  crime: z.enum(CRIME_KINDS).describe("The kind of wrong the story turns on"),
  hiding: z.enum(HIDING_PLACES).describe("Where the stolen, forged or hidden thing was kept; not-applicable if nothing was"),
});

/**
 * How a story is told, as plan data, so nothing downstream assumes one protagonist. The first viewpoint is always the
 * protagonist, whose story it is. Each mode is a technique the plan chooses (owner, 9 December 2026):
 * - close: close on the protagonist, in the third person, every chapter.
 * - alternating: by turns through two people, the protagonist and a second viewpoint from the cast, chapter by chapter,
 *   the protagonist first.
 * - narrator: told in the first person by a narrator from the cast who is there in every chapter and watches the
 *   protagonist act ("Told by Dr. Hale").
 * - time-jumps: close on the protagonist, each chapter at its own time, with the years between named by `span`.
 * The writer, the director and the choices follow the plan, not the reverse.
 */
export const TELLING_MODES = ["close", "alternating", "narrator", "time-jumps"] as const;
export type TellingMode = (typeof TELLING_MODES)[number];

export const Viewpoint = z.object({
  name: z.string().trim().min(1).max(80),
  /** A line on who they are, public: it is on the back cover and reaches the writer as the protagonist's description. */
  about: z.string().trim().min(1).max(400),
});

const tellingShape = {
  mode: z.enum(TELLING_MODES),
  /** The protagonist first; then, for alternating, the second viewpoint, and for narrator, the narrator, each a cast member. */
  viewpoints: z.array(Viewpoint).min(1).max(4),
  person: z.enum(["second", "third"]),
};
/** For time-jumps, how long the story spans, as the cover says it ("Across twenty years"); null for the other modes. */
const Span = z.string().trim().min(1).max(60).nullable();
export const Telling = z.object({ ...tellingShape, span: Span.optional() });
export type Telling = z.infer<typeof Telling>;
/** What the planner returns: the same, with span required. */
export const PlannedTelling = z.object({ ...tellingShape, span: Span });

/** The line readers see for how a story is told: "Through Agnes Pell’s eyes". The one place that words it. */
export function tellingLine(telling: Telling): string {
  const [first, second] = telling.viewpoints;
  switch (telling.mode) {
    case "close":
      return `Through ${first.name}’s eyes`;
    case "alternating":
      return `By turns, through ${first.name} and ${second?.name ?? "another"}`;
    case "narrator":
      return `Told by ${second?.name ?? "a narrator"}`;
    case "time-jumps":
      return `${telling.span ?? "Across the years"}, through ${first.name}’s eyes`;
  }
}

/** The chapter whose choice ends the story: the one after the second to last. Every plan's reckoning is here. */
export const lastChoice = (plan: Pick<StoryPlan, "acts">) => plan.acts.length - 1;

/** The part a chapter belongs to, with its place in the story, or null for a plan without parts. */
export function partOf(plan: Pick<StoryPlan, "parts">, chapter: number): { part: Part; index: number } | null {
  const index = plan.parts?.findIndex((p) => chapter >= p.from && chapter <= p.to) ?? -1;
  return index < 0 ? null : { part: plan.parts![index], index };
}

/** What is at stake, in one line. */
export const Stakes = line;
/** The back-cover paragraph. */
export const Blurb = z.string().trim().min(1).max(900);

/**
 * Who acts in a chapter: whose eyes it is seen through in alternating mode, the protagonist otherwise. The choice at the
 * end of a chapter belongs to whoever acts in the chapter it leads to, so the reader decides what that person does.
 */
export function actorOf(telling: Telling | null, protagonist: string, chapter: number): string {
  if (telling?.mode === "alternating" && telling.viewpoints[1] && chapter % 2 === 0) return telling.viewpoints[1].name;
  return protagonist;
}

/** Who tells a chapter in the first person, or null when it is told in the third: the narrator in narrator mode. */
export const tellerOf = (telling: Telling | null): string | null => (telling?.mode === "narrator" ? (telling.viewpoints[1]?.name ?? null) : null);

/** Problems with how a plan is told, for checkPlan. The second viewpoint and the narrator are in the cast and never a suspect. */
function tellingProblems(plan: StoryPlan): string[] {
  const t = plan.telling;
  if (!t) return [];
  const problems: string[] = [];
  const wanted = { close: 1, alternating: 2, narrator: 2, "time-jumps": 1 }[t.mode];
  if (t.viewpoints.length !== wanted) problems.push(`a story told "${t.mode}" has exactly ${wanted} viewpoint${wanted > 1 ? "s" : ""}`);
  const castNames = new Set(plan.cast.map((c) => c.name.trim().toLowerCase()));
  if (t.viewpoints[0] && castNames.has(t.viewpoints[0].name.trim().toLowerCase())) problems.push(`the viewpoint character "${t.viewpoints[0].name}" is in the cast; the cast is everyone else`);
  const second = t.viewpoints[1];
  if (second && (t.mode === "alternating" || t.mode === "narrator")) {
    const member = plan.cast.find((c) => c.name.trim().toLowerCase() === second.name.trim().toLowerCase());
    const role = t.mode === "narrator" ? "the narrator" : "the second viewpoint";
    if (!member) problems.push(`${role} "${second.name}" must be a cast member, named exactly as in the cast`);
    else if (plan.suspects.includes(member.key)) problems.push(`${role} "${second.name}" may not be a suspect: the story is seen through them`);
  }
  if (t.mode === "time-jumps") {
    if (!t.span) problems.push("a story told across time jumps names its span (\"Across twenty years\")");
    const times = plan.acts.map((a) => a.time.trim().toLowerCase());
    if (new Set(times).size !== times.length) problems.push("a story told across time jumps sets each chapter at its own time");
  } else if (t.span) problems.push(`only a story told across time jumps has a span`);
  if (t.mode === "narrator" && t.person !== "third") problems.push("a narrated story tells the protagonist in the third person");
  return problems;
}

/** How one cast member stands toward another in the book: the latest word on each axis, and the moment behind it. */
export const Bond = z.object({
  from: key,
  toward: key,
  standings: z.array(z.object({ axis: z.enum(AXES), word: z.string().trim().min(1).max(40) })).min(1),
  moment: z.string().trim().max(300),
});
export type Bond = z.infer<typeof Bond>;

export const BookMaterial = z.object({
  bonds: z.array(Bond).max(60),
  /** For each cast member from the world, the book's own sheet as the writer is given it: public fields only. */
  notes: z.array(z.object({ key, note: z.string().trim().min(1).max(1200) })).max(8),
});
export type BookMaterial = z.infer<typeof BookMaterial>;

export const StoryPlan = z.object({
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
  acts: z.array(Act).min(3).max(MAX_CHAPTERS),
  /** The parts a longer story is divided into, in order, covering every chapter: the novel's acts. Absent on a short story. */
  parts: z.array(Part).min(2).max(8).optional(),
  actions: z.array(Action).min(6).max(80),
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
export type StoryPlan = z.infer<typeof StoryPlan>;

/** What the planner returns: the plan without what code adds (the book's material, the length and canon asked for), with the signature, stakes, blurb and telling required. */
export const PlannedStory = StoryPlan.omit({ book: true, length: true, canon: true }).extend({
  stakes: Stakes,
  blurb: Blurb,
  telling: PlannedTelling,
  signature: Signature,
});
export type PlannedStory = z.infer<typeof PlannedStory>;
export type Action = z.infer<typeof Action>;

/**
 * What taking an action changes in the story, as code sees it: the clues found and flags newly set (as sets; flags
 * already held, or set by the last choice where nothing can read them, change nothing), whether it costs something,
 * whom it names, and where the next chapter opens. Two actions with the same consequence are one choice worded twice,
 * whatever their wording or kind.
 */
export const consequence = (plan: StoryPlan, a: Action, held: string[] = []) => {
  const set = (xs: string[]) => [...new Set(xs)].sort();
  const flags = a.after === lastChoice(plan) ? [] : a.effects.flags.filter((f) => !held.includes(f));
  return JSON.stringify([set(a.effects.clues), set(flags), a.effects.cost !== null, a.accuses, a.place ?? plan.acts[a.after]?.place ?? null]);
};

const WARNING = /\b(?:risk(?:s|ing|y)?|danger(?:ous)?|costs?|costing|(?:may|might|could) lose|if (?:you|s?he|they|I) (?:are|is|am|were|was) wrong)\b/i;
/** Whether a choice's label states a risk or a cost: a choice is a moment of the story, and what it costs is felt later. */
export const warns = (label: string) => WARNING.test(label);

/** Problems with how a longer plan is divided into parts. */
function partProblems(plan: StoryPlan): string[] {
  const parts = plan.parts;
  const chapters = plan.acts.length;
  if (!parts) return chapters > 3 ? [`a story of ${chapters} chapters is divided into parts`] : [];
  if (chapters <= 3) return ["a short story has no parts"];
  const problems: string[] = [];
  let next = 1;
  parts.forEach((p, i) => {
    if (p.from !== next) problems.push(`part ${i + 1} ("${p.title}") begins at chapter ${p.from}; it should begin at chapter ${next}`);
    if (p.to < p.from) problems.push(`part ${i + 1} ("${p.title}") ends before it begins`);
    if (chapters >= 9 && p.to - p.from + 1 < 2) problems.push(`part ${i + 1} ("${p.title}") has fewer than two chapters`);
    next = p.to + 1;
  });
  if (next !== chapters + 1) problems.push(`the parts cover chapters 1 to ${next - 1}, not all ${chapters}`);
  return problems;
}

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

  problems.push(...tellingProblems(plan));
  for (const k of [...(plan.book?.bonds ?? []).flatMap((b) => [b.from, b.toward]), ...(plan.book?.notes ?? []).map((n) => n.key)]) if (!cast.has(k)) problems.push(`the book's material names unknown cast key "${k}"`);

  if (!plan.suspects.includes(plan.secrets.culprit)) problems.push("the culprit is not among the suspects");
  for (const k of [plan.secrets.culprit, ...plan.suspects]) if (!cast.has(k)) problems.push(`unknown cast key "${k}"`);
  if (new Set(plan.suspects).size < 2) problems.push("a mystery needs at least two suspects");

  const chapters = plan.acts.length;
  const last = lastChoice(plan);
  const length = plan.length ?? "short";
  const range = LENGTH_CHAPTERS[length];
  if (chapters < range.min || chapters > range.max) problems.push(`a ${length} story has ${range.min === range.max ? range.min : `${range.min} to ${range.max}`} chapters, not ${chapters}`);
  plan.acts.forEach((act, i) => {
    if (act.number !== i + 1) problems.push(`act ${i + 1} is numbered ${act.number}`);
    for (const k of act.present) if (!cast.has(k)) problems.push(`act ${act.number}: unknown cast key "${k}"`);
    if (act.number < chapters && !act.hook) problems.push(`chapter ${act.number} needs a hook`);
    if (act.number === chapters && act.hook) problems.push("the last chapter ends the story and has no hook");
  });
  problems.push(...partProblems(plan));

  for (const a of plan.actions) {
    const where = `action "${a.key}"`;
    for (const k of [...a.requires.clues, ...a.effects.clues]) if (!clues.has(k)) problems.push(`${where}: unknown clue "${k}"`);
    for (const k of a.present) if (!cast.has(k)) problems.push(`${where}: unknown cast key "${k}"`);
    if (warns(a.label)) problems.push(`${where}: its label states a risk or a cost; let the story show it`);
    if (a.accuses !== null) {
      if (a.after !== last) problems.push(`${where}: accusations come after chapter ${last}, the last choice`);
      if (!cast.has(a.accuses)) problems.push(`${where}: accuses unknown "${a.accuses}"`);
    }
    if (a.after > last) problems.push(`${where}: offered after chapter ${a.after}, but the last choice is after chapter ${last}`);
    const flagSetter = plan.actions.some((b) => b.after < a.after && b.effects.flags.some((f) => a.requires.flags.includes(f)));
    if (a.requires.flags.length && !flagSetter) problems.push(`${where}: requires a flag nothing earlier sets`);
  }
  for (let after = 1; after <= last; after++) {
    const offered = plan.actions.filter((a) => a.after === after);
    const open = offered.filter((a) => !a.requires.clues.length && !a.requires.flags.length);
    if (open.length < 2) problems.push(`after chapter ${after}: at least two actions must be open whatever happened before`);
    for (const kind of ACTION_KINDS) {
      if (!open.some((a) => a.kind === kind)) problems.push(`after chapter ${after}: at least one ${kind} must be open whatever happened before`);
    }
    const labels = offered.map((a) => a.label.trim().toLowerCase().replace(/[.!]+$/, ""));
    labels.forEach((l, i) => {
      if (labels.indexOf(l) < i) problems.push(`after chapter ${after}: two actions have the label "${offered[i].label}"; each must read differently`);
    });
    offered.forEach((a, i) => {
      const twin = offered.slice(0, i).find((b) => consequence(plan, b) === consequence(plan, a));
      if (twin) problems.push(`actions "${twin.key}" and "${a.key}" lead to the same thing: a choice between them would not matter`);
    });
  }
  const accusations = plan.actions.filter((a) => a.accuses !== null);
  if (!accusations.some((a) => a.accuses === plan.secrets.culprit)) problems.push("no action accuses the culprit");
  if (!accusations.some((a) => a.accuses !== plan.secrets.culprit)) problems.push("no action makes a wrong accusation");
  if (!plan.actions.some((a) => a.after === last && a.accuses === null)) problems.push(`after chapter ${last} there must be a way not to accuse anyone`);

  for (const a of plan.actions.filter((x) => x.after === last && x.effects.clues.length)) {
    problems.push(`action "${a.key}": clues found after chapter ${last} come too late to count`);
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
