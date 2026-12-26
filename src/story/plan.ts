// The story plan, version 3: what a story is, decided before a word of it is written (plan/story-creator.md, "The story
// plan"; plan/book-engine/b-story-core-and-packs.md, B3). A story is a number of threads (a question, its hidden answer,
// the reveals that point toward or away from it) in a cast, over acts and the actions a reader chooses between, in the
// genre of a pack (packs/genre/<id>@<version>). Every route is a whole story: there is no losing and no early end (owner's
// decisions, 9 December 2026). Plans stored under version 2 (plan-v2.ts) read through fromV2 into this shape.
import { z } from "zod";
import { getPack, type LoadedPack } from "@/src/packs";
import type { GenrePack } from "@/src/packs/schema";
import { packRules } from "@/src/packs/tone";
import { PROTAGONIST, Rule, readsOf, readsOfAll, threadsRead } from "./rules";
import { StandingEffect } from "./stages";
import {
  ACTION_KINDS,
  Blurb,
  BookMaterial,
  CastMember as CastMemberBase,
  DatedAct,
  Part,
  Signature,
  Stakes,
  Telling,
  key,
  line,
  warns,
  type Telling as TellingType,
} from "./plan-parts";
import { CastSettings, SeatId } from "./cast-policy";
import { PlanSpine } from "./plan-acts";
import { fromV2, StoryPlanV2 } from "./plan-v2";
import { ChapterTelling, Misreading, PlanDocument, tellingProfileProblems } from "./plan-telling";
import { CANONS, LENGTHS, NarrationTerms } from "./terms";
import { StoryTagsSchema } from "./tags";
import { adultOnlyProblem } from "./casting";

export {
  ACTION_KINDS,
  actorOf,
  Act,
  Blurb,
  Bond,
  BookMaterial,
  CRIME_KINDS,
  ENDING_KINDS,
  HIDING_PLACES,
  MAX_CHAPTERS,
  Part,
  PlannedTelling,
  Signature,
  Stakes,
  tellerOf,
  Telling,
  TELLING_MODES,
  tellingLine,
  Viewpoint,
  warns,
} from "./plan-parts";
export type { EndingKind, TellingMode } from "./plan-parts";
export * from "./plan-telling";

/** The pack a plan was made in, so the story replays under the same rules. */
export const PackRef = z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), version: z.number().int().min(1) });
export type PackRef = z.infer<typeof PackRef>;

/**
 * A cast member, and the role the genre gave them (one of the pack's role keys), or null for someone with no part in the genre's shape.
 * `speech` and `agenda` are written by the plan-filling step (planner-fill.ts); absent on plans made before it, and speech is absent
 * where the sheet or the book already says how the person talks.
 */
export const CastMember = CastMemberBase.extend({
  role: key.nullable().default(null),
  /** How they talk, in a few concrete features. */
  speech: z.string().trim().min(1).max(400).optional(),
  /** What they want in this story, with what they hold back and why. */
  agenda: line.optional(),
});

/** The protagonist as a person. Added arc details are absent on plans made before the fiction-craft planner. */
export const Hero = z.object({
  pronouns: z.string().trim().min(1).max(40).optional(),
  standing: line.optional(),
  externalWant: line.optional(),
  personalWant: line.optional(),
  fear: line.optional(),
  thingAtRisk: line.optional(),
  whyItMatters: line.optional(),
  /** A specific weakness, expressed as an action pattern that contradicts what they want or claim. */
  contradiction: line.optional(),
  vulnerability: line.optional(),
  /** How they talk, in a few habits. */
  speech: line.optional(),
});
export type Hero = z.infer<typeof Hero>;

/** One thing a reader may come upon that bears on a thread's question: what is found, what it means (hidden), and what it points at. */
export const Reveal = z.object({
  key,
  /** The reveal as the protagonist comes upon it, in plain words. */
  text: line,
  /** What it points to once it is understood. Shown only in the chapter that resolves the thread. */
  meaning: line,
  /** One of the thread kind's reveal kinds: toward the truth or away from it. */
  pointsTo: key,
});
export type Reveal = z.infer<typeof Reveal>;

/** What a thread's answer is: the cast member it names (or null where the answer is not a person), the whole truth, and the parts of it (a motive, a means) that checks look for. */
export const Answer = z.object({
  target: key.nullable(),
  text: z.string().trim().min(1).max(1500),
  details: z.array(z.object({ key, text: line })),
});

/** One way a thread can come out, when it does (a rule over the story's state) and what is said of it in the chapter that resolves it. */
export const ThreadOutcome = z.object({ key, when: Rule, line: z.string().trim().max(600) });

export const Thread = z.object({
  key,
  /** One of the pack's thread kinds. */
  kind: key,
  /** The question the story asks. */
  question: line,
  /** Fixed secret: true from the start, hidden from the writer until the thread resolves. */
  answer: Answer,
  /** Everyone the reader may reasonably take the answer to be, the answer included. */
  suspects: z.array(key),
  reveals: z.array(Reveal).min(1).max(8),
  /** How many reveals toward the truth the protagonist needs to have pieced it together. */
  proofNeeded: z.number().int().min(1).max(6),
  /** The chapters the thread opens and resolves in. */
  opensIn: z.number().int().min(1).max(24),
  resolvesIn: z.number().int().min(1).max(24),
  /** The ways it can come out, tried in order: the first whose rule holds is the outcome. */
  outcomes: z.array(ThreadOutcome).min(1),
});
export type Thread = z.infer<typeof Thread>;

export const Effects = z.object({
  /** Reveals the protagonist comes upon in the next chapter because of this action. */
  reveals: z.array(key),
  /** Story flags this action sets, for later requirements. */
  flags: z.array(key),
  /**
   * What taking it costs the protagonist or someone near them, as later chapters will feel it ("Lisle no longer
   * trusts her"), or null. Never shown to the reader as a cost; it reaches the prose through later briefs and darkens
   * the ending.
   */
  cost: line.nullable(),
  /** Whom it names for a thread (a cast key), or no one (null): the reckoning's choices. */
  names: z.object({ thread: key, target: key.nullable() }).optional(),
  /** How it moves one character's standing toward another. */
  standings: z.array(StandingEffect).optional(),
});
export type Effects = z.infer<typeof Effects>;

export const Action = z.object({
  key,
  /** Offered at the end of this chapter: any chapter but the last. The one after the second to last names someone and ends the story. */
  after: z.number().int().min(1).max(23),
  kind: z.enum(ACTION_KINDS),
  /** The choice as a moment of the story, plainly: "Hester keeps the letter to herself", "Follow the junior clerk". */
  label: line,
  requires: z.object({ reveals: z.array(key), flags: z.array(key) }),
  effects: Effects,
  /** What happens in the next chapter because of it: the first must of that chapter's brief. */
  outcome: line,
  /** Where the next chapter opens, or null for the act's own place. */
  place: line.nullable(),
  /** Cast keys this action brings on stage in the next chapter, besides the act's. */
  present: z.array(key),
});
export type Action = z.infer<typeof Action>;

/** The cast key an action names, or null: nobody, or an action that names no one. */
export const namedBy = (a: Action): string | null => a.effects.names?.target ?? null;

export const StoryPlanBase = z.object({
  genre: PackRef,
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
  /** The protagonist as a person (planner-fill.ts). Absent on plans made before it. */
  hero: Hero.optional(),
  /** How chapters are told where it is not the story's default: a chapter's own telling, or its sections (plan/book-engine/c-author-and-narrator.md, C2). Absent on plans made before it. */
  tellings: z.array(ChapterTelling).max(24).optional(),
  /** What a teller gets wrong about a reveal, and the chapter that corrects it (C4). Absent on plans made before it. */
  misreadings: z.array(Misreading).max(12).optional(),
  /** Papers a teller may read from: what each holds and the route event that brings it to hand (C1). Absent on plans made before it. */
  documents: z.array(PlanDocument).max(8).optional(),
  cast: z.array(CastMember).min(2).max(8),
  threads: z.array(Thread).min(1).max(4),
  acts: z.array(DatedAct).min(3).max(24),
  /** The parts a longer story is divided into, in order, covering every chapter: the novel's acts. Absent on a short story. */
  parts: z.array(Part).min(2).max(8).optional(),
  actions: z.array(Action).max(80),
  /** For each tone of ending, where the story leaves the protagonist and the people around them. */
  endings: z.object({ hopeful: line, bittersweet: line, dark: line }),
  /** What the planner is checked against for sameness with earlier plans. Null on plans made before it was asked for. */
  signature: Signature.nullable().default(null),
  /** Descriptive tags (tags.ts), kept only when they pass checkTags for the world's rating. Absent on plans made before they were asked for; malformed tags read as absent rather than failing the plan. */
  tags: StoryTagsSchema.optional().catch(undefined),
  /** What the book says of the world's people cast in this story, copied from the world by code when the plan is made. */
  book: BookMaterial.optional(),
  /** The length the story was planned for; absent on plans made before it was recorded, which are short. */
  length: z.enum(LENGTHS).optional(),
  /** How close to the book it was planned to keep; absent on plans made before it was recorded, which kept close. */
  canon: z.enum(CANONS).optional(),
  /** What the reader asked of the cast when the plan was made (cast-policy.ts); absent on plans made for the default cast, and on plans made before it was asked. */
  castPolicy: CastSettings.optional(),
  /** How the reader asked to have it told when they asked for this title (ask.ts), as far as its cast allows; a begin uses it when the reader sets nothing else. */
  narrationAsked: NarrationTerms.optional(),
  /** The entry point (a seat of the world) the plan begins from; absent for the story's own opening. */
  seat: SeatId.nullable().optional(),
  /** The part of the book (an address) the seat stands at: the story reads the world, its people and its book passages only up to there. Absent with no seat. */
  asOf: z.string().min(1).max(200).optional(),
  /**
   * Set on a longer story that is re-planned at each act break (plan-acts.ts, E2): its acts, with the detail the acts planned so
   * far have. Its acts are the plan's `parts`; `acts` and `actions` hold the chapters (coarse where an act is not planned yet)
   * and the choices of the acts planned. Absent on every short story and every longer one planned whole, which read as they always did.
   */
  spine: PlanSpine.optional(),
});

/**
 * A version-3 plan. A plan planned whole has at least six actions; one planned act by act (with a spine) holds the choices of the acts
 * planned so far, which the planner checks act by act (planner-long.ts), so its first act may have fewer.
 */
export const StoryPlanV3 = StoryPlanBase.refine((plan) => plan.spine !== undefined || plan.actions.length >= 6, {
  message: "a plan that is not planned act by act needs at least six actions",
  path: ["actions"],
});

/** What a story stores and what every reader of a stored plan accepts: version 3, or version 2 read through fromV2. The type is always version 3. */
export const StoryPlan = z.union([StoryPlanV3, StoryPlanV2.transform((old) => fromV2(old))]);
export type StoryPlan = z.infer<typeof StoryPlanV3>;

/** The longest each may be, in characters: they are set very large, so a long one is not printed. */
export const YOU_MAX = { who: 32, where: 44, now: 200, act: 26 } as const;
const YouSchema = z.object({ who: z.string().trim().min(1).max(YOU_MAX.who), where: z.string().trim().min(1).max(YOU_MAX.where), now: z.string().trim().min(1).max(YOU_MAX.now), act: z.string().trim().min(1).max(YOU_MAX.act) });
/** Who the reader is in a title, in whose world, what is happening to them and the first thing they do about it (you.ts). */
export type You = z.infer<typeof YouSchema>;
/** The `you` kept beside a stored plan, whichever form the plan is in; none until its first chapter is written. */
export const youOf = (stored: unknown): You | undefined => YouSchema.safeParse((stored as { you?: unknown } | null)?.you).data;

/** The pack a plan names, or undefined when this build does not have it (a story that records a pack it cannot find cannot be replayed). */
export const packOf = (plan: Pick<StoryPlan, "genre">): LoadedPack<"genre"> | undefined => getPack("genre", plan.genre.id, plan.genre.version);

const found = new WeakMap<object, LoadedPack<"genre">>();

/** The pack a plan names; throws where there is none, since nothing can be read of the plan without it. */
export function genreOf(plan: Pick<StoryPlan, "genre">): LoadedPack<"genre"> {
  let pack = found.get(plan);
  if (!pack) {
    pack = packOf(plan);
    if (!pack) throw new Error(`the plan was made in the genre pack ${plan.genre.id}@${plan.genre.version}, which this build does not have`);
    found.set(plan, pack);
  }
  return pack;
}

/** The reveals of every thread, in order. */
export const revealsOf = (plan: Pick<StoryPlan, "threads">): Reveal[] => plan.threads.flatMap((t) => t.reveals);

/** The thread a reveal belongs to. */
export const threadOfReveal = (plan: Pick<StoryPlan, "threads">, revealKey: string): Thread | undefined => plan.threads.find((t) => t.reveals.some((r) => r.key === revealKey));

/** The kind a thread is, in its pack. */
export const kindOf = (pack: Pick<GenrePack, "threadKinds">, thread: Pick<Thread, "kind">) => pack.threadKinds.find((k) => k.key === thread.kind);

/** Whether any rule of the genre reads whom the protagonist named, so that a thread's answer is a person and actions may name one. */
export const namesPeople = (pack: Pick<GenrePack, "toneRules" | "offerRules" | "stageRules" | "threadKinds">): boolean =>
  readsOfAll([...packRules(pack, "short"), ...pack.threadKinds.flatMap((k) => (k.outcomes ?? []).map((o) => o.when))]).named.length > 0;

/** Whether a reveal points toward the truth rather than away from it, by its thread kind's reveal kinds. */
export function isProof(pack: Pick<GenrePack, "threadKinds">, thread: Thread, reveal: Reveal): boolean {
  return kindOf(pack, thread)?.revealKinds.find((k) => k.key === reveal.pointsTo)?.proof ?? false;
}

/**
 * Every string a plan keeps from the reader until the story is told: each thread's answer and the parts of it, and what
 * each reveal means. The one place the spoiler checks (headless.ts) read what is hidden, whatever the genre; a replay
 * of a stored story is checked against exactly these, so they do not change.
 */
export const hiddenTexts = (plan: Pick<StoryPlan, "threads">): string[] =>
  plan.threads.flatMap((t) => [t.answer.text, ...t.answer.details.map((d) => d.text), ...t.reveals.map((r) => r.meaning)]);

/**
 * What the reader's own pages (a who's who) must not repeat: hiddenTexts, the line each thread outcome carries, and what
 * each action costs. Wider than hiddenTexts, and read only by what filters what a reader may see, never by a replay.
 */
export const readerHiddenTexts = (plan: Pick<StoryPlan, "threads" | "actions">): string[] =>
  [...hiddenTexts(plan), ...plan.threads.flatMap((t) => t.outcomes.map((o) => o.line)), ...plan.actions.flatMap((a) => (a.effects.cost ? [a.effects.cost] : []))].filter(Boolean);

/**
 * The order the threads' outcomes can be settled in: a thread whose outcome rules read another thread's outcome (the
 * rule `outcome`) comes after it, and otherwise threads keep the plan's order. Threads that wait on each other, or on
 * themselves, have no order: they are returned as `cyclic`, in plan order after the rest, and checkPlan refuses the plan.
 */
export function outcomeOrder(plan: Pick<StoryPlan, "threads">): { order: string[]; cyclic: string[] } {
  const keys = plan.threads.map((t) => t.key);
  const waitsFor = new Map(plan.threads.map((t) => [t.key, readsOfAll(t.outcomes.map((o) => o.when)).outcomes.filter((k) => keys.includes(k))]));
  const order: string[] = [];
  for (let progressed = true; progressed; ) {
    progressed = false;
    for (const k of keys) {
      if (!order.includes(k) && waitsFor.get(k)!.every((d) => order.includes(d))) {
        order.push(k);
        progressed = true;
      }
    }
  }
  return { order: [...order, ...keys.filter((k) => !order.includes(k))], cyclic: keys.filter((k) => !order.includes(k)) };
}

/** The chapter whose choice ends the story: the one after the second to last. Every plan's reckoning is here. */
export const lastChoice = (plan: Pick<StoryPlan, "acts">) => plan.acts.length - 1;

/** The part a chapter belongs to, with its place in the story, or null for a plan without parts. */
export function partOf(plan: Pick<StoryPlan, "parts">, chapter: number): { part: Part; index: number } | null {
  const index = plan.parts?.findIndex((p) => chapter >= p.from && chapter <= p.to) ?? -1;
  return index < 0 ? null : { part: plan.parts![index], index };
}

/**
 * What taking an action changes in the story, as code sees it: the reveals found and flags newly set (as sets; flags
 * already held, or set by the last choice where nothing can read them, change nothing), whether it costs something,
 * whom it names, and where the next chapter opens. Two actions with the same consequence are one choice worded twice,
 * whatever their wording or kind.
 */
export const consequence = (plan: StoryPlan, a: Action, held: string[] = []) => {
  const set = (xs: string[]) => [...new Set(xs)].sort();
  const flags = a.after === lastChoice(plan) ? [] : a.effects.flags.filter((f) => !held.includes(f));
  // How an action moves people's standings is part of what it does (a plan without standings reads as it always did).
  const moves = (a.effects.standings ?? []).map((s) => `${s.from}>${s.toward}:${s.axis}:${s.word}`).sort();
  return JSON.stringify([set(a.effects.reveals), set(flags), a.effects.cost !== null, namedBy(a), a.place ?? plan.acts[a.after]?.place ?? null, ...(moves.length ? [moves] : [])]);
};

/** Problems with how a plan is told. The second viewpoint and the narrator are in the cast and never a suspect. */
function tellingProblems(plan: StoryPlan): string[] {
  const t: TellingType | null = plan.telling;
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
    else if (plan.threads.some((th) => th.suspects.includes(member.key))) problems.push(`${role} "${second.name}" may not be a suspect: the story is seen through them`);
  }
  if (t.mode === "time-jumps") {
    if (!t.span) problems.push("a story told across time jumps names its span (\"Across twenty years\")");
    const times = plan.acts.map((a) => a.time.trim().toLowerCase());
    if (new Set(times).size !== times.length) problems.push("a story told across time jumps sets each chapter at its own time");
  } else if (t.span) problems.push(`only a story told across time jumps has a span`);
  if (t.mode === "narrator" && t.person !== "third") problems.push("a narrated story tells the protagonist in the third person");
  return problems;
}

/** Problems with how a longer plan is divided into parts. */
function partProblems(plan: StoryPlan): string[] {
  const parts = plan.parts;
  const chapters = plan.acts.length;
  // A short story is one act, of 3 chapters as it was or of 4 as new ones are (terms.ts): it has no parts; a longer one is divided into them.
  const short = (plan.length ?? "short") === "short";
  if (!parts) return !short && chapters > 3 ? [`a story of ${chapters} chapters is divided into parts`] : [];
  if (short || chapters <= 3) return ["a short story has no parts"];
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

/** Problems with the threads of a plan: what they name, what they point at, and whether the story can reach what they need. */
function threadProblems(plan: StoryPlan, pack: LoadedPack<"genre">): string[] {
  const problems: string[] = [];
  const cast = new Set(plan.cast.map((c) => c.key));
  const chapters = plan.acts.length;
  const found = new Set(plan.actions.flatMap((a) => a.effects.reveals));
  const unique = (keys: string[], what: string) => {
    const seen = new Set<string>();
    for (const k of keys) {
      if (seen.has(k)) problems.push(`${what} "${k}" is used twice`);
      seen.add(k);
    }
  };
  unique(plan.threads.map((t) => t.key), "thread key");
  for (const t of plan.threads) {
    const kind = kindOf(pack, t);
    if (!kind) {
      problems.push(`thread "${t.key}" is of kind "${t.kind}", which the ${pack.label.toLowerCase()} genre does not have`);
      continue;
    }
    const { terms } = kind;
    if (t.answer.target !== null && !t.suspects.includes(t.answer.target)) problems.push(`the ${terms.answer} is not among the suspects`);
    for (const k of [...(t.answer.target ? [t.answer.target] : []), ...t.suspects]) if (!cast.has(k)) problems.push(`unknown cast key "${k}"`);
    if (t.answer.target !== null && new Set(t.suspects).size < 2) problems.push(`a ${pack.label.toLowerCase()} needs at least two suspects`);
    if (t.key !== t.kind) problems.push(`thread "${t.key}" must be keyed by its kind "${t.kind}": a plan has one thread of each kind`);
    if (t.opensIn > t.resolvesIn || t.resolvesIn !== chapters) problems.push(`thread "${t.key}" opens in chapter ${t.opensIn} and resolves in chapter ${t.resolvesIn}; it resolves in the last chapter, ${chapters}`);
    const kinds = new Set(kind.revealKinds.map((r) => r.key));
    for (const r of t.reveals) if (!kinds.has(r.pointsTo)) problems.push(`${terms.reveal} "${r.key}" points at "${r.pointsTo}", which a ${t.kind} thread does not have`);
    for (const proof of kind.revealKinds.filter((r) => r.proof)) {
      if (!t.reveals.some((r) => r.pointsTo === proof.key)) problems.push(`no ${terms.reveal} points at the ${proof.key}`);
    }
    const proof = t.reveals.filter((r) => isProof(pack, t, r)).length;
    if (proof < t.proofNeeded) problems.push(`proofNeeded is ${t.proofNeeded} but only ${proof} ${terms.reveal}s point at the truth`);
    for (const r of t.reveals) if (!found.has(r.key)) problems.push(`${terms.reveal} "${r.key}" can never be found`);
    const outcomes = t.outcomes.map((o) => o.key);
    unique(outcomes, `outcome of thread "${t.key}"`);
    for (const o of t.outcomes) for (const read of threadsRead(o.when)) if (!plan.threads.some((x) => x.key === read || x.kind === read)) problems.push(`outcome "${o.key}" reads thread "${read}", which the plan does not have`);
    for (const k of Object.keys(kind.briefs.outcomes)) if (!outcomes.includes(k)) problems.push(`thread "${t.key}" has no outcome "${k}", which a ${t.kind} thread's resolving chapter is written for`);
    for (const o of outcomes) if (!(o in kind.briefs.outcomes)) problems.push(`outcome "${o}" of thread "${t.key}" is not one a ${t.kind} thread has`);
  }
  const { cyclic } = outcomeOrder(plan);
  if (cyclic.length) problems.push(`the outcomes of ${cyclic.map((k) => `"${k}"`).join(" and ")} wait on each other's outcomes: no thread can be settled first`);
  return problems;
}

/** Problems with who has which role: a romantic role (adultOnly) is only ever an adult's, and the protagonist's own name in standings is not a cast key. */
function roleProblems(plan: StoryPlan, pack: LoadedPack<"genre">): string[] {
  const problems: string[] = [];
  for (const c of plan.cast) {
    if (c.key === PROTAGONIST) problems.push(`"${PROTAGONIST}" stands for the protagonist in the genre's rules: no cast member may have it as a key`);
    const role = pack.roles.find((r) => r.key === c.role);
    if (role?.adultOnly) {
      const problem = adultOnlyProblem(`cast member "${c.key}"`, c.age, `have the romantic role ${role.key}`);
      if (problem) problems.push(problem);
    }
  }
  return problems;
}

/** Every rule code can check on a plan before a reader sees it. Returns the problems; empty means usable. */
export function checkPlan(plan: StoryPlan): string[] {
  const problems: string[] = [];
  const pack = packOf(plan);
  if (!pack) return [`the genre pack ${plan.genre.id}@${plan.genre.version} is not one this build has`];
  const cast = new Set(plan.cast.map((c) => c.key));
  const reveals = new Set(revealsOf(plan).map((r) => r.key));
  const dup = (keys: string[], what: string) => {
    const seen = new Set<string>();
    for (const k of keys) {
      if (seen.has(k)) problems.push(`${what} "${k}" is used twice`);
      seen.add(k);
    }
  };
  const noun = (plan.threads[0] && kindOf(pack, plan.threads[0])?.terms) || { reveal: "reveal", answer: "answer", naming: "naming", names: "names" };
  dup(plan.cast.map((c) => c.key), "cast key");
  dup(revealsOf(plan).map((r) => r.key), `${noun.reveal} key`);
  dup(plan.actions.map((a) => a.key), "action key");
  const roles = new Set(pack.roles.map((r) => r.key));
  for (const c of plan.cast) if (c.role !== null && !roles.has(c.role)) problems.push(`cast member "${c.key}" has role "${c.role}", which the ${pack.label.toLowerCase()} genre does not have`);
  problems.push(...roleProblems(plan, pack));

  problems.push(...tellingProblems(plan));
  problems.push(...tellingProfileProblems(plan, pack));
  for (const k of [...(plan.book?.bonds ?? []).flatMap((b) => [b.from, b.toward]), ...(plan.book?.notes ?? []).map((n) => n.key)]) if (!cast.has(k)) problems.push(`the book's material names unknown cast key "${k}"`);

  problems.push(...threadProblems(plan, pack));

  const chapters = plan.acts.length;
  const last = lastChoice(plan);
  const length = plan.length ?? "short";
  // The chapters a length has are its pack's, the version the plan recorded: a story stored under version 1 keeps its 3, 9 to 11 or 18 to 22, a new one has the 4, 6 to 8 or 11 to 14 of version 2.
  const range = pack.lengths[length].chapters;
  if (chapters < range.min || chapters > range.max) problems.push(`a ${length} story has ${range.min === range.max ? range.min : `${range.min} to ${range.max}`} chapters, not ${chapters}`);
  plan.acts.forEach((act, i) => {
    if (act.number !== i + 1) problems.push(`act ${i + 1} is numbered ${act.number}`);
    for (const k of act.present) if (!cast.has(k)) problems.push(`act ${act.number}: unknown cast key "${k}"`);
    if (act.number < chapters && !act.hook) problems.push(`chapter ${act.number} needs a hook`);
    if (act.number === chapters && act.hook) problems.push("the last chapter ends the story and has no hook");
  });
  problems.push(...partProblems(plan));
  for (const { key: tone } of pack.toneRules.tones) if (!(tone in plan.endings)) problems.push(`the plan has no ending for the tone "${tone}", which the ${pack.label.toLowerCase()} genre ends stories in`);

  const threadKeys = new Set(plan.threads.map((t) => t.key));
  for (const a of plan.actions) {
    const where = `action "${a.key}"`;
    for (const k of [...a.requires.reveals, ...a.effects.reveals]) if (!reveals.has(k)) problems.push(`${where}: unknown ${noun.reveal} "${k}"`);
    for (const k of a.present) if (!cast.has(k)) problems.push(`${where}: unknown cast key "${k}"`);
    if (warns(a.label)) problems.push(`${where}: its label states a risk or a cost; let the story show it`);
    const names = a.effects.names;
    if (names) {
      if (!threadKeys.has(names.thread)) problems.push(`${where}: names for unknown thread "${names.thread}"`);
      if (names.target !== null) {
        if (a.after !== last) problems.push(`${where}: ${noun.naming}s come after chapter ${last}, the last choice`);
        if (!cast.has(names.target)) problems.push(`${where}: ${noun.names} unknown "${names.target}"`);
      }
    }
    for (const s of a.effects.standings ?? []) {
      for (const k of [s.from, s.toward]) if (k !== PROTAGONIST && !cast.has(k)) problems.push(`${where}: a standing names "${k}", who is not in the cast (the protagonist is "${PROTAGONIST}")`);
    }
    if (a.after > last) problems.push(`${where}: offered after chapter ${a.after}, but the last choice is after chapter ${last}`);
    // A condition reads only what some earlier action writes (INA's Quicktest: read-without-write).
    const earlier = plan.actions.filter((b) => b.after < a.after);
    for (const f of a.requires.flags) if (!earlier.some((b) => b.effects.flags.includes(f))) problems.push(`${where}: requires a flag nothing earlier sets`);
    for (const r of a.requires.reveals) if (reveals.has(r) && !earlier.some((b) => b.effects.reveals.includes(r))) problems.push(`${where}: requires a ${noun.reveal} nothing earlier finds`);
  }
  for (let after = 1; after <= last; after++) {
    const offered = plan.actions.filter((a) => a.after === after);
    const open = offered.filter((a) => !a.requires.reveals.length && !a.requires.flags.length);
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
  for (const t of plan.threads.filter((x) => x.answer.target !== null)) {
    const kind = kindOf(pack, t);
    if (!kind) continue;
    const naming = plan.actions.filter((a) => a.effects.names?.thread === t.key);
    if (!naming.some((a) => namedBy(a) === t.answer.target)) problems.push(`no action ${kind.terms.names} the ${kind.terms.answer}`);
    if (!naming.some((a) => namedBy(a) !== null && namedBy(a) !== t.answer.target)) problems.push(`no action makes a wrong ${kind.terms.naming}`);
    if (!naming.some((a) => a.after === last && namedBy(a) === null)) problems.push(`after chapter ${last} there must be a way not to ${kind.terms.names.replace(/s$/, "")} anyone`);
  }

  for (const a of plan.actions.filter((x) => x.after === last && x.effects.reveals.length)) {
    problems.push(`action "${a.key}": ${noun.reveal}s found after chapter ${last} come too late to count`);
  }
  const required = new Set(plan.actions.flatMap((a) => a.requires.flags));
  const readByRules = new Set([
    ...pack.toneRules.darken.flatMap((d) => readsOf(d.when).flags),
    ...pack.offerRules.flatMap((o) => (o.kind === "includes" ? readsOf(o.rule).flags : [])),
    ...pack.stageRules.flatMap((s) => (s.when ? readsOf(s.when).flags : [])),
    ...plan.threads.flatMap((t) => t.outcomes.flatMap((o) => readsOf(o.when).flags)),
  ]);
  const setters = new Set([
    ...plan.actions.flatMap((a) => a.effects.flags),
    ...pack.stageRules.flatMap((s) => (s.does.kind === "add" || s.does.kind === "replace" ? s.does.effects.flags : [])),
  ]);
  for (const f of new Set(plan.actions.flatMap((a) => a.effects.flags))) if (!required.has(f) && !readByRules.has(f)) problems.push(`flag "${f}" is set but nothing requires it`);
  for (const f of readByRules) if (!setters.has(f)) problems.push(`a rule of the plan or its genre reads the flag "${f}", which no action sets`);
  return problems;
}
