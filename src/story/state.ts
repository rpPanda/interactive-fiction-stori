// A story as a pure function of its log, like a world: no clock, no randomness, no I/O.
import { z } from "zod";
import { MoodSchema } from "@/lib/kit-mood";
import { heavyCostsOf, packRules, toneOf } from "@/src/packs/tone";
import type { OfferRule } from "@/src/packs/schema";
import { CastSettings, SeatId } from "./cast-policy";
import { actWalkProblems, validatePlan } from "./headless";
import { NarrationSettings, sameName } from "./plan-telling";
import { Act, Action, consequence, genreOf, isProof, lastChoice, outcomeOrder, StoryPlan, type EndingKind, type Thread } from "./plan";
import { actBodyProblems, ActRun, awaitsAct, endLedger, openGate, Opening, spineActProblems, startLedger, withAct, type Ledger } from "./plan-acts";
import { evaluate, latestStanding, readsOfAll, standingRefs, type Rule, type RuleContext, type StandingReading, type StandingRef, type ThreadReading } from "./rules";
import { applyEffects, resolve, type Effects } from "./stages";
import { CANONS, LENGTHS, PRINTED_FOR_MAX, ProtagonistPronounPreference } from "./terms";

/**
 * 3: stories under the genre-neutral core (plan version 3: threads, generic effects, a genre pack). 2: stories under the
 * novel rules (every route a whole story, no stated risks), whose plans are read through fromV2 (plan-v2.ts) and whose
 * logs are never rewritten. A story whose log holds version 1 operations was begun under the old game-like rules and is
 * closed: readable as far as it was written, never continued.
 */
export const STORY_OPERATION_SCHEMA_VERSION = 3;
/** The oldest version a log may hold and be played: a story with any operation older than this is closed. */
export const OLDEST_OPEN_SCHEMA_VERSION = 2;
/**
 * 4: the operations of a longer story re-planned at each act break (E2): `act.plan`, `gate.open`, and a `story.start` whose plan
 * has a spine. Only these are stamped with it (see schemaVersionOf); every other operation of such a story, and every operation
 * of every other story, is stamped as it always was. A build from before this cannot read an operation of version 4, so it cannot
 * load a story that holds one: a deployment may be rolled back from here only before such a story is begun.
 */
export const ACT_SCHEMA_VERSION = 4;

/**
 * 5: fact.record may establish an object's physical state or an open setup. Stories begun before these facts can replay
 * unchanged, but a build that predates them cannot continue a story once one is recorded.
 */
export const MEMORY_SCHEMA_VERSION = 5;

/**
 * The director that briefs a new story's chapters (plan/book-engine/e-director-and-longer-books.md, E1). 2: salience-scored
 * callbacks and bonds with cooldowns, the pack's pace in the brief, key chapters on the strong model, and a live repair of
 * a contradiction before a chapter written ahead is released. 3 carries the planner's protagonist through-line, stakes and
 * turns into each chapter brief. 4 carries current choice-driven relationships separately from the book's bonds. A story
 * records its director at the start; older stories keep the brief they were written under.
 */
export const DIRECTOR_VERSION = 4;
/** The director a story is under: 1 for every story begun before directors were recorded. */
export const directorOf = (settings: Pick<Settings, "director"> | null | undefined) => settings?.director ?? 1;

/**
 * The form a new story's chapters take. 1: a chapter is three or four scenes at the upper end of a novel's chapter, each written in
 * its own call and set apart by a scene break (src/story/scenes.ts). A story records it at its start; one begun before it has none,
 * is briefed, written and graded as a chapter of one piece, and replays byte for byte.
 */
export const SCENES_VERSION = 1;

/** Room for the reader's background, want and flaw together, as the edition's cast page allows them. */
export const ABOUT_MAX = 400;

/** Story settings from the reader (plan/story-creator.md, "Story settings"). S1 asks only these. */
export const Settings = z.object({
  protagonist: z.object({
    name: z.string().trim().min(1).max(80),
    about: z.string().trim().max(ABOUT_MAX),
    pronouns: ProtagonistPronounPreference.optional(),
  }),
  tone: z.string().trim().min(1).max(60),
  person: z.enum(["second", "third"]),
  /** How close to the book the story keeps; absent on stories begun before it was asked, which read as "keep". */
  canon: z.enum(CANONS).optional(),
  /** How long the story was planned to be; absent on stories begun before it was recorded, which are short. */
  length: z.enum(LENGTHS).optional(),
  /** Who is in the cast and how present: absent on stories begun before it was asked, which read as the default policy. */
  cast: CastSettings.optional(),
  /** The entry point (a seat of the world) the story begins from; null or absent for the story's own opening. */
  seat: SeatId.nullable().optional(),
  /** The name the edition is printed for. For the colophon only: never put in a prompt. */
  printedFor: z.string().trim().min(1).max(PRINTED_FOR_MAX).optional(),
  /** How the reader asked to have it told: tense, kind of teller and author (the edition page, C9). Absent on stories begun before it, which are told as they always were. */
  narration: NarrationSettings.optional(),
  /** The mood the director picked at story start: variables the world's kit leaves open, moved within the author's ranges (src/story/mood.ts). Absent when the kit leaves none open. */
  mood: MoodSchema.optional(),
  /** The director the story is briefed by (DIRECTOR_VERSION), recorded when it begins; absent on stories begun before it, which are directed as they always were. */
  director: z.number().int().positive().optional(),
  /** Set on a story begun with the author's controls: its chapters are read before release (checks/output.ts), held to the world's rating, the minors rule and what the plan keeps for the end, and its writer is given the world's lore rules (telling/context.ts). Absent on every story begun before, which is read, and written, as it was. */
  outputCheck: z.literal(true).optional(),
  /** The chapter form the story is told in (SCENES_VERSION); absent on every story begun before it, whose chapters are one piece. */
  scenes: z.number().int().positive().optional(),
});
export type Settings = z.infer<typeof Settings>;

/** The most choices offered after a chapter, so the most chapters written ahead of a reader at once. */
export const OFFER_MAX = 4;

/** A choice as offered to the reader: a legal action, worded as a moment of the story. No risk or cost is shown. */
export const OfferedChoice = z.object({
  action: z.string(),
  label: z.string().trim().min(1).max(200),
  /** The choice once made, as one line of the story. */
  told: z.string().trim().min(1).max(300),
  /** The title of the chapter it leads to. */
  title: z.string().trim().min(1).max(80),
});
export type OfferedChoice = z.infer<typeof OfferedChoice>;

/**
 * A fact the story has established, recorded from its prose (plan/story-creator.md, "Context and memory").
 * A belief is a character's conclusion, held by them and resting on the facts it cites; it is never strengthened,
 * only recorded again from new events. A fact the protagonist does not know is kept out of what the writer recalls.
 */
const blankToNull = (value: unknown) => (typeof value === "string" && !value.trim() ? null : value);

/** The physical state an object's quoted chapter evidence establishes. */
export const ObjectCustody = z.object({
  holder: z.preprocess(blankToNull, z.string().trim().min(1).max(80).nullable()),
  lastKnownPlace: z.preprocess(blankToNull, z.string().trim().min(1).max(120).nullable()),
  status: z.enum(["present", "missing", "destroyed"]),
});
export type ObjectCustody = z.infer<typeof ObjectCustody>;

export const Fact = z.object({
  id: z.string().regex(/^f\d+$/),
  subject: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(300),
  kind: z.enum(["detail", "event", "status", "belief", "object", "setup"]),
  /** For a belief: who holds it. */
  holder: z.string().trim().min(1).max(80).nullable(),
  /** The facts a belief rests on, or an event follows from. */
  cites: z.array(z.string().regex(/^f\d+$/)),
  knownToProtagonist: z.boolean(),
  importance: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  /** For an object: its evidenced current holder, last known place, and whether it is present, missing or destroyed. */
  custody: ObjectCustody.optional(),
  /**
   * The chapter's own words that establish it, shown with the fact and authoritative over it. Empty for facts
   * recorded before quotes were kept.
   */
  quote: z.string().trim().max(400).default(""),
  /**
   * A claim: the teller who states it, when the chapter's section was an account told by someone in the story (a
   * witness, a chronicler, a diarist), never by the narration. Absent for a fact. A claim is not taken as true until
   * narration or a second teller confirms it (`fact.confirm`), as the world's claims are (src/world/operations.ts, `says`).
   */
  says: z.string().trim().min(1).max(80).nullable().optional(),
});
export type Fact = z.infer<typeof Fact>;

/** Something a check found wrong with a chapter, kept with the story so it can be read back and graded. */
export const Finding = z.object({
  kind: z.enum(["contradiction"]),
  /** The recorded fact the chapter goes against. */
  factId: z.string().regex(/^f\d+$/),
  quote: z.string().trim().max(400),
  explanation: z.string().trim().max(600),
});
export type Finding = z.infer<typeof Finding>;

export const StoryOperationBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("story.start"), plan: StoryPlan, settings: Settings }),
  /** The choices shown at the end of a chapter. Offered once per chapter, from legal actions only. */
  z.object({ kind: z.literal("choice.offer"), after: z.number().int().positive(), choices: z.array(OfferedChoice).min(2).max(OFFER_MAX) }),
  z.object({ kind: z.literal("choice.make"), after: z.number().int().positive(), action: z.string() }),
  /**
   * The next chapter of a scripted story, one that has no choices (the stress run). A played story moves on only by
   * its reader's choices.
   */
  z.object({ kind: z.literal("chapter.open"), number: z.number().int().positive() }),
  /** What a chapter established. Recorded once per chapter, from the chapter the reader actually read. */
  z.object({ kind: z.literal("fact.record"), chapter: z.number().int().positive(), facts: z.array(Fact).max(40) }),
  /** A fact no longer true from this chapter on, replaced by another (a status changes, a belief is given up). */
  z.object({ kind: z.literal("fact.retire"), chapter: z.number().int().positive(), id: z.string(), by: z.string().nullable(), quote: z.string().trim().min(8).max(400).optional() }),
  /** A claim confirmed: narration (by null) or a second teller (by their name) states it too, so it is a fact from this chapter on. */
  z.object({
    kind: z.literal("fact.confirm"),
    chapter: z.number().int().positive(),
    id: z.string(),
    by: z.string().nullable(),
    /** The confirming chapter's own words, a sentence or more, that state the same thing as the claim. */
    evidence: z.string().trim().min(8).max(400),
  }),
  /** A claim contradicted: narration (by null) or a second teller (by their name) states the opposite, or that it did not happen. It stays a claim, with the contradiction noted. */
  z.object({
    kind: z.literal("fact.dispute"),
    chapter: z.number().int().positive(),
    id: z.string(),
    by: z.string().nullable(),
    /** The disputing chapter's own words. */
    evidence: z.string().trim().min(8).max(400),
  }),
  /** What the checks found in a chapter. Recorded once per chapter, even when empty, so a checked chapter is known. */
  z.object({ kind: z.literal("finding.record"), chapter: z.number().int().positive(), findings: z.array(Finding).max(40) }),
  /**
   * An act of a story with a spine planned in detail (E2, E5): its chapters, the choices it offers, and one opening for each choice
   * offered at the break before it (the way that choice opens its first chapter). Planned when the reader has chosen their way into the
   * last chapter of the act before, so the opening of whichever choice they make next is already set. `run` is the record of who planned it.
   */
  z.object({ kind: z.literal("act.plan"), act: z.number().int().min(2).max(6), chapters: z.array(Act).min(1).max(12), actions: z.array(Action).min(1).max(40), openings: z.array(Opening).max(OFFER_MAX), run: ActRun }),
  /** The gate after an act (from 1) opens: the reader has crossed into the next. Its exit condition must hold, and the ledger of threads moves: the act's close, the next act's open. */
  z.object({ kind: z.literal("gate.open"), act: z.number().int().min(1).max(5) }),
]);
export type StoryOperationBody = z.infer<typeof StoryOperationBody>;

/**
 * The schema version an operation is stored under: version 5 for new continuity facts, version 4 for what only a story with a
 * spine has, else STORY_OPERATION_SCHEMA_VERSION.
 */
export const schemaVersionOf = (body: StoryOperationBody): number => {
  if ((body.kind === "fact.record" && body.facts.some((fact) => fact.kind === "object" || fact.kind === "setup")) || (body.kind === "fact.retire" && body.quote !== undefined)) {
    return MEMORY_SCHEMA_VERSION;
  }
  if (body.kind === "act.plan" || body.kind === "gate.open" || (body.kind === "story.start" && body.plan.spine)) return ACT_SCHEMA_VERSION;
  return STORY_OPERATION_SCHEMA_VERSION;
};

export interface StoryOperation {
  id: string;
  seq: number;
  body: StoryOperationBody;
  actor: string;
}

/** A fact in the ledger: when it was recorded and retired, and, for a claim, who confirmed it and on what words, and where it has been contradicted. */
export type LedgerFact = Fact & {
  chapter: number;
  retiredIn: number | null;
  /** For object and setup facts, the action that led into their chapter (empty for the first chapter). */
  branch?: string;
  /** The chapter's words that paid off or otherwise ended this fact, when the operation recorded them. */
  retirementQuote?: string;
  /** An object state the protagonist still knows after a later, hidden state superseded it. Derived while replaying. */
  supersededWithoutKnowledge?: boolean;
  confirmed?: { chapter: number; by: string | null; evidence: string; claimedBy: string };
  disputed?: { chapter: number; by: string | null; evidence: string }[];
};

const custodyWords = (text: string) =>
  (text.toLowerCase().replace(/[’]/g, "'").replace(/'s\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? []);
const placeWords = (place: string) => {
  const words = custodyWords(place);
  return /^(the|a|an)$/.test(words[0] ?? "") ? words.slice(1) : words;
};
const containsWords = (text: string[], phrase: string[]) =>
  phrase.length > 0 && text.some((_, index) => phrase.every((word, offset) => text[index + offset] === word));
export const samePlace = (a: string | null | undefined, b: string | null | undefined) =>
  a == null ? b == null : b != null && placeWords(a).join(" ") === placeWords(b).join(" ");
const OBJECT_TITLE_WORDS = new Set(["mr", "mrs", "miss", "ms", "dr", "the", "sir", "lady", "lord", "inspector"]);

/** Whether a custody claim is anchored in its own quote or in a cited, current state of the same object. */
export function objectCustodyIsEvidenced(fact: Pick<Fact, "subject" | "quote" | "cites"> & { custody: ObjectCustody }, facts: Record<string, LedgerFact>, names: string[]) {
  const subject = fact.subject.trim().toLowerCase().replace(/\s+/g, " ");
  const prior = fact.cites
    .map((id) => facts[id])
    .find((entry) => entry?.kind === "object" && entry.retiredIn === null && entry.custody && entry.subject.trim().toLowerCase().replace(/\s+/g, " ") === subject);
  const quoteWords = custodyWords(fact.quote);
  const lastKnownPlace = fact.custody.lastKnownPlace;
  const placeIsEvidenced =
    !lastKnownPlace ||
    containsWords(quoteWords, placeWords(lastKnownPlace)) ||
    Boolean(prior?.custody && prior.custody.lastKnownPlace && placeWords(prior.custody.lastKnownPlace).join(" ") === placeWords(lastKnownPlace).join(" "));
  const holder = fact.custody.holder;
  let holderIsEvidenced = !holder || Boolean(prior?.custody?.holder && sameName(prior.custody.holder, holder));
  if (holder && !holderIsEvidenced) {
    const holderWords = custodyWords(holder).filter((word) => !OBJECT_TITLE_WORDS.has(word));
    const quoteNames = (fact.quote.match(/\p{Lu}[\p{L}\p{N}'’-]*/gu) ?? []).flatMap(custodyWords);
    const canonical = names.find((name) => sameName(name, holder)) ?? holder;
    const nameWords = custodyWords(canonical).filter((word) => !OBJECT_TITLE_WORDS.has(word));
    const givenName = nameWords[0];
    const givenNameIsUnique =
      givenName &&
      names.filter((name) => custodyWords(name).find((word) => !OBJECT_TITLE_WORDS.has(word)) === givenName).length === 1;
    holderIsEvidenced =
      containsWords(quoteWords, holderWords) ||
      containsWords(quoteNames, nameWords) ||
      Boolean(givenNameIsUnique && quoteNames.includes(givenName));
  }
  return placeIsEvidenced && holderIsEvidenced;
}

export interface StoryState {
  seq: number;
  plan: StoryPlan | null;
  settings: Settings | null;
  /** The chapter being read: 1 plus the choices made. */
  chapter: number;
  offered: Record<number, z.infer<typeof OfferedChoice>[]>;
  chosen: { after: number; action: string }[];
  /** The reveals the protagonist has come upon, from every thread. */
  reveals: string[];
  flags: string[];
  /** How characters stand toward one another, as the actions and the genre's rules have moved them, in order. */
  standings: StandingReading[];
  /** What the genre's report rules added for the next chapter's brief. */
  notes: string[];
  /** Set once the final chapter is decided, after the last choice; the final chapter is then `chapter`. */
  ending: EndingKind | null;
  /**
   * The ledger: every fact recorded, by id, with the chapter it was recorded in and the chapter it was retired in. A claim
   * that has been confirmed carries when, by whom (null for narration) and on what words, and who first claimed it.
   */
  facts: Record<string, LedgerFact>;
  /** Chapters whose facts have been recorded. */
  recorded: number[];
  /** Findings by chapter; a chapter is here once it has been checked. */
  findings: Record<number, Finding[]>;
  /** The threads open and closed, and the gates opened, of a story with a spine, rebuilt from its log; absent on a story with none. */
  ledger?: Ledger;
}

export class StoryOperationRejected extends Error {}

/** The story was begun under the old rules (operations at schema version 1): it is read as written and never continued. */
export class StoryClosed extends StoryOperationRejected {}

export const emptyStory = (): StoryState => ({
  seq: 0,
  plan: null,
  settings: null,
  chapter: 1,
  offered: {},
  chosen: [],
  reveals: [],
  flags: [],
  standings: [],
  notes: [],
  ending: null,
  facts: {},
  recorded: [],
  findings: {},
});

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

/** What a plan's genre says about how to keep track of it, worked out once per plan. */
interface PlanInfo {
  /** The reveals that point toward the truth of their thread. */
  proof: Set<string>;
  /** The flags any rule of the genre or the plan reads. */
  ruleFlags: Set<string>;
  /** The reveals the genre's own stage rules can add, whichever action is taken. */
  ruleReveals: Set<string>;
  /** The most costs any rule compares with: beyond it, more costs make no difference. */
  costCap: number;
  /** The standings the rules read, and the role each cast member has (a rule may name a role): what of how people stand tells states apart. */
  standingRefs: StandingRef[];
  roles: Record<string, string>;
  /** For each thread, the most reveals any rule counts, of whatever kind: how many a state has found matters up to this. */
  counts: [string, number][];
  /** The threads whose naming any rule reads. */
  readsNamed: string[];
}
const infos = new WeakMap<StoryPlan, PlanInfo>();
function infoOf(plan: StoryPlan): PlanInfo {
  let info = infos.get(plan);
  if (!info) {
    const pack = genreOf(plan);
    const rules: Rule[] = [...packRules(pack, plan.length ?? "short"), ...plan.threads.flatMap((t) => t.outcomes.map((o) => o.when))];
    const reads = readsOfAll(rules);
    info = {
      proof: new Set(plan.threads.flatMap((t) => t.reveals.filter((r) => isProof(pack, t, r)).map((r) => r.key))),
      ruleFlags: new Set(reads.flags),
      ruleReveals: new Set(pack.stageRules.flatMap((s) => (s.does.kind === "add" || s.does.kind === "replace" ? s.does.effects.reveals : []))),
      costCap: reads.costs,
      standingRefs: rules.flatMap(standingRefs).filter((r, i, all) => all.findIndex((x) => x.a === r.a && x.b === r.b && x.axis === r.axis) === i),
      roles: Object.fromEntries(plan.cast.flatMap((c) => (c.role ? [[c.key, c.role]] : []))),
      counts: Object.entries(reads.counts),
      // The last choice ends the story, so a naming only tells states apart when an action before it can name.
      readsNamed: reads.named.filter((thread) => plan.actions.some((a) => a.after < lastChoice(plan) && a.effects.names?.thread === thread)),
    };
    infos.set(plan, info);
  }
  return info;
}

/** The reveals of a thread that point toward its truth and have been found. */
const proofFound = (plan: StoryPlan, thread: Thread, found: string[]) => thread.reveals.filter((r) => found.includes(r.key) && infoOf(plan).proof.has(r.key)).length;

const offeredIndexes = new WeakMap<StoryPlan, Map<number, Action[]>>();
/** The actions the plan offers after a chapter, in plan order. */
function offeredAfter(plan: StoryPlan, chapter: number): Action[] {
  let index = offeredIndexes.get(plan);
  if (!index) {
    index = new Map();
    for (const a of plan.actions) index.set(a.after, [...(index.get(a.after) ?? []), a]);
    offeredIndexes.set(plan, index);
  }
  return index.get(chapter) ?? [];
}

/** The costs the actions taken have paid, in the order they were paid. */
const costsPaid = (taken: Action[]) => taken.flatMap((a) => (a.effects.cost ? [a.effects.cost] : []));

/** What the genre's rules read of a story: its threads (what was found, whom the protagonist named), flags, costs and standings. */
function contextOf(plan: StoryPlan, taken: Action[], reveals: string[], flags: string[], standings: StandingReading[]): RuleContext {
  const pack = genreOf(plan);
  const threads: Record<string, ThreadReading> = {};
  for (const t of plan.threads) {
    const naming = taken.findLast((a) => a.effects.names?.thread === t.key);
    threads[t.key] = {
      reveals: t.reveals.map((r) => ({ key: r.key, proof: isProof(pack, t, r) })),
      found: reveals.filter((k) => t.reveals.some((r) => r.key === k)),
      proofNeeded: t.proofNeeded,
      answer: t.answer.target,
      ...(naming?.effects.names ? { named: naming.effects.names.target } : {}),
    };
  }
  const roles = Object.fromEntries(plan.cast.flatMap((c) => (c.role ? [[c.key, c.role]] : [])));
  return { threads, flags, costs: costsPaid(taken).length, standings, roles };
}

export const stateContext = (state: StoryState): RuleContext => contextOf(state.plan!, actionsTaken(state), state.reveals, state.flags, state.standings);

/** The effects of an action once the genre's rules have had their say, or the reason they stopped it. */
function resolved(state: StoryState, ctx: RuleContext, action: Action): ReturnType<typeof resolve> {
  const rules = genreOf(state.plan!).stageRules;
  return resolve({ action: { key: action.key, effects: action.effects }, ctx }, rules);
}

/** Actions open after the current chapter: offered after it in the plan, with their requirements met, and not stopped by a rule of the genre. */
export function legalActions(state: StoryState): Action[] {
  if (!state.plan || state.ending) return [];
  const open = offeredAfter(state.plan, state.chapter).filter(
    (a) =>
      a.requires.reveals.every((r) => state.reveals.includes(r)) &&
      a.requires.flags.every((f) => state.flags.includes(f)),
  );
  if (!genreOf(state.plan).stageRules.length || !open.length) return open;
  const ctx = stateContext(state);
  return open.filter((a) => !resolved(state, ctx, a).refused);
}

/** Costs paid along the way at which the ending of a story of this plan's length darkens a shade (short 2, medium 4, novel 7 in the mystery genre). */
export const heavyCosts = (plan: Pick<StoryPlan, "genre" | "length">) => heavyCostsOf(genreOf(plan).toneRules, plan.length ?? "short") ?? 0;

/** Why a story ends as it does: what the director tells the last chapter, and what the tone is read from. */
export interface Reckoning {
  tone: EndingKind;
  /** For each thread, the key of the outcome it came to, and whom the protagonist named for it (a cast key, null for no one, undefined if they did not decide). */
  threads: Record<string, { outcome: string | null; named: string | null | undefined }>;
  /** The costs paid along the way, in the order they were paid. */
  costs: string[];
}

/**
 * How the story ends, by rule, once the last choice is made: each thread comes to its first outcome whose rule holds, and the
 * genre's tone rules read the whole story (whom was named, whether the truth was pieced together, what the choices cost) for
 * the tone. The truth comes out in every ending.
 */
export function reckoning(state: Pick<StoryState, "plan" | "chosen" | "reveals" | "flags" | "standings">): Reckoning {
  const plan = state.plan!;
  const pack = genreOf(plan);
  const taken = state.chosen.map((c) => actionByKey(plan, c.action));
  const ctx = contextOf(plan, taken, state.reveals, state.flags, state.standings);
  // Each thread comes to its outcome once the threads whose outcomes its rules read have come to theirs.
  const outcomes: Record<string, string | null> = {};
  const threads: Record<string, ThreadReading> = { ...ctx.threads };
  const settled: RuleContext = { ...ctx, threads };
  for (const key of outcomeOrder(plan).order) {
    const thread = plan.threads.find((t) => t.key === key)!;
    outcomes[key] = thread.outcomes.find((o) => evaluate(o.when, settled))?.key ?? null;
    if (outcomes[key]) threads[key] = { ...threads[key], outcome: outcomes[key]! };
  }
  return {
    tone: toneOf(pack.toneRules, settled, plan.length ?? "short") as EndingKind,
    threads: Object.fromEntries(plan.threads.map((t) => [t.key, { outcome: outcomes[t.key], named: ctx.threads[t.key].named }])),
    costs: costsPaid(taken),
  };
}

const actionIndexes = new WeakMap<StoryPlan, Map<string, Action>>();
function actionByKey(plan: StoryPlan, key: string): Action {
  let index = actionIndexes.get(plan);
  if (!index) actionIndexes.set(plan, (index = new Map(plan.actions.map((a) => [a.key, a]))));
  return index.get(key)!;
}

/** The actions taken so far, in order. */
export const actionsTaken = (state: StoryState): Action[] => state.chosen.map((c) => actionByKey(state.plan!, c.action));

/** The state after taking an action, without logging it: the director uses this to write ahead for each choice. */
export function takeAction(state: StoryState, actionKey: string): StoryState {
  const plan = state.plan;
  if (!plan) throw new StoryOperationRejected("the story has not started");
  const action = legalActions(state).find((a) => a.key === actionKey);
  if (!action) throw new StoryOperationRejected(`"${actionKey}" is not a legal action after chapter ${state.chapter}`);
  // The six stages: the genre's rules may add to the action's effects, replace them or add a note for the brief (carry out is the action's own).
  const stages = genreOf(plan).stageRules.length ? resolved(state, stateContext(state), action) : null;
  const effects = stages?.effects ?? action.effects;
  const reveals = union(state.reveals, effects.reveals);
  const next: StoryState = {
    ...state,
    chapter: state.chapter + 1,
    chosen: [...state.chosen, { after: state.chapter, action: actionKey }],
    reveals,
    flags: union(state.flags, effects.flags),
    standings: effects.standings?.length ? [...state.standings, ...effects.standings] : state.standings,
    notes: stages?.notes ?? [],
  };
  // Only the reckoning, the last choice, ends the story, so every route is read to the end.
  return { ...next, ending: action.after === lastChoice(plan) ? reckoning(next).tone : null };
}

/**
 * For each chapter, the flags and reveals that can still make a difference from it on: what later actions require or set,
 * what the genre's rules read, and the truth-pointing reveals later actions can find. `addable` is every reveal a later
 * action or a stage rule can add, of whatever kind: holding one of them or not changes what adding it does to a count.
 */
const needsByPlan = new WeakMap<StoryPlan, { flags: Set<string>; reveals: Set<string>; addable: Set<string> }[]>();
function needsFrom(plan: StoryPlan, chapter: number) {
  let needs = needsByPlan.get(plan);
  if (!needs) {
    const { proof, ruleFlags, ruleReveals } = infoOf(plan);
    needs = Array.from({ length: plan.acts.length + 1 }, (_, c) => {
      const later = plan.actions.filter((a) => a.after >= c);
      return {
        flags: new Set([...later.flatMap((a) => [...a.requires.flags, ...a.effects.flags]), ...ruleFlags]),
        // The truth-pointing reveals a later action or a stage rule can still add: holding one of them or not matters, as which one does.
        reveals: new Set([...later.flatMap((a) => [...a.requires.reveals, ...a.effects.reveals.filter((k) => proof.has(k))]), ...[...ruleReveals].filter((k) => proof.has(k))]),
        addable: new Set([...later.flatMap((a) => a.effects.reveals), ...ruleReveals]),
      };
    });
    needsByPlan.set(plan, needs);
  }
  return needs[Math.min(chapter, needs.length - 1)];
}

const signatures = new WeakMap<StoryState, string>();

/**
 * What decides how a story goes on from a state: the chapter, the reveals found and flags set that a later action can still
 * read or add to, how many other truth-pointing reveals are held (up to what proof needs, for each thread), and the costs paid
 * up to the point where more make no difference. It holds as well everything else any rule of the genre or the plan can
 * observe (rules.ts, readsOf): how many reveals of a thread, of whatever kind, a rule counts (up to the most it asks for),
 * whom was named, and how people stand. Two states with the same signature have the same legal actions and the same
 * endings ahead, so walks over a long plan visit each signature once; a rule that reads something the signature leaves
 * out would be wrong here, so the signature is built from what the rules read.
 */
export function stateSignature(state: StoryState): string {
  const plan = state.plan!;
  if (state.ending) return `end:${state.ending}`;
  const known = signatures.get(state);
  if (known) return known;
  const needs = needsFrom(plan, state.chapter);
  const info = infoOf(plan);
  const taken = actionsTaken(state);
  const costs = Math.min(info.costCap, costsPaid(taken).length);
  const reveals = state.reveals.filter((k) => needs.reveals.has(k)).sort();
  const rest = state.reveals.filter((k) => !needs.reveals.has(k));
  const settled = plan.threads.map((t) => Math.min(t.proofNeeded, proofFound(plan, t, rest)));
  const flags = state.flags.filter((f) => needs.flags.has(f)).sort();
  // Whatever else a rule reads is part of what the state is: whom was named, how people stand, and for a thread whose reveals
  // a rule counts, of every kind: which of the reveals that can still be added are held (adding a held one changes nothing,
  // adding another adds one), and how many of the rest are, up to the most a rule asks for.
  const counted = info.counts.length
    ? `|${info.counts
        .map(([key, cap]) => {
          const held = state.reveals.filter((k) => plan.threads.find((t) => t.key === key)?.reveals.some((r) => r.key === k));
          return `${held.filter((k) => needs.addable.has(k)).sort()}/${Math.min(cap, held.filter((k) => !needs.addable.has(k)).length)}`;
        })
        .join(";")}`
    : "";
  const named = info.readsNamed.length ? `|${JSON.stringify(info.readsNamed.map((key) => taken.findLast((a) => a.effects.names?.thread === key)?.effects.names?.target))}` : "";
  // How people stand matters only as the rules read it: the latest word of each standing a rule asks about, not the history of how it got there.
  const standings = info.standingRefs.length ? `|${JSON.stringify(info.standingRefs.map((r) => latestStanding(state.standings, info.roles, r) ?? null))}` : "";
  const signature = `${state.chapter}|${reveals}|${settled}|${flags}|${costs}${counted}${named}${standings}`;
  signatures.set(state, signature);
  return signature;
}

const memos = new WeakMap<StoryPlan, { endings: Map<string, Set<EndingKind>>; routes: Map<string, number> }>();
const memoOf = (plan: StoryPlan) => {
  let memo = memos.get(plan);
  if (!memo) memos.set(plan, (memo = { endings: new Map(), routes: new Map() }));
  return memo;
};

/** The endings some sequence of legal actions from here reaches. */
export function endingsReachable(state: StoryState): Set<EndingKind> {
  if (state.ending) return new Set([state.ending]);
  const memo = memoOf(state.plan!).endings;
  const sig = stateSignature(state);
  let found = memo.get(sig);
  if (!found) {
    found = new Set(legalActions(state).flatMap((a) => [...endingsReachable(takeAction(state, a.key))]));
    memo.set(sig, found);
  }
  return new Set(found);
}

const fill = (message: string, vars: Record<string, string>) => message.replace(/\{(\w+)\}/g, (whole, name: string) => vars[name] ?? whole);

/**
 * An offer is a set of story moments that each matter and each lead on. The genre's offer rules say what it must hold
 * (packs/genre/<id>/pack.json, offerRules), checked in the order the pack lists them:
 * - distinct: no two choices come to the same thing;
 * - continues: every choice leads to a chapter with a real choice of its own, unless it ends the story;
 * - keeps-endings: it takes away no ending that the legal actions could still reach;
 * - mix: while legal actions of each kind exist, it holds one of each (the reader gets what the protagonist does and where the story goes);
 * - includes: while some legal action would make a rule hold, it holds one that does (the reader may always name whom they suspect, and the culprit alone would give the answer away).
 * A refusal is a StoryOperationRejected with the rule's message.
 */
export function checkOffer(state: StoryState, offered: string[]) {
  const plan = state.plan!;
  const pack = genreOf(plan);
  const legal = legalActions(state);
  const picked = legal.filter((a) => offered.includes(a.key));
  const refuse = (rule: OfferRule, vars: Record<string, string> = {}): never => {
    throw new StoryOperationRejected(fill(rule.message, vars));
  };
  let here: RuleContext | null = null;
  /** Whether a rule holds once the action has been taken. */
  const holdsAfter = (rule: Rule, a: Action) => {
    here ??= stateContext(state);
    const effects: Effects = genreOf(plan).stageRules.length ? resolved(state, here, a).effects : a.effects;
    return evaluate(rule, applyEffects(here, effects));
  };
  for (const rule of pack.offerRules) {
    switch (rule.kind) {
      case "distinct":
        if (new Set(picked.map((a) => consequence(plan, a, state.flags))).size !== picked.length) refuse(rule);
        break;
      case "continues":
        for (const a of picked) {
          const next = takeAction(state, a.key);
          if (!next.ending && legalActions(next).length < 2) refuse(rule, { action: a.key });
        }
        break;
      case "keeps-endings": {
        const open = new Set(legal.flatMap((a) => [...endingsReachable(takeAction(state, a.key))]));
        const kept = new Set(picked.flatMap((a) => [...endingsReachable(takeAction(state, a.key))]));
        const lost = [...open].filter((tone) => !kept.has(tone));
        if (lost.length) refuse(rule, { tones: lost.join(" or ") });
        break;
      }
      case "mix":
        for (const kind of rule.of) if (legal.some((a) => a.kind === kind) && !picked.some((a) => a.kind === kind)) refuse(rule, { kind });
        break;
      case "includes":
        if (legal.some((a) => holdsAfter(rule.rule, a)) && !picked.some((a) => holdsAfter(rule.rule, a))) refuse(rule);
        break;
    }
  }
}

/** The most choices shown after a chapter of a short story. */
export const MAX_CHOICES = 4;

/** The most choices shown after a chapter of this plan: 4 in a short story, 3 in a longer one, so fewer chapters are written ahead. */
export const maxChoices = (plan: Pick<StoryPlan, "length">) => ((plan.length ?? "short") === "short" ? MAX_CHOICES : 3);

/** Every way to take n of the items, keeping their order, first ones first. */
function combinations<T>(items: T[], n: number): T[][] {
  if (n === 0) return [[]];
  return items.flatMap((x, i) => combinations(items.slice(i + 1), n - 1).map((rest) => [x, ...rest]));
}

/** Every offer, up to maxChoices(plan), that checkOffer accepts: the largest first, then in plan order. */
export function* acceptedOffers(state: StoryState): Generator<Action[]> {
  const legal = legalActions(state);
  for (let n = Math.min(maxChoices(state.plan!), legal.length); n >= 2; n--) {
    for (const combo of combinations(legal, n)) {
      try {
        checkOffer(state, combo.map((a) => a.key));
      } catch (e) {
        if (!(e instanceof StoryOperationRejected)) throw e;
        continue;
      }
      yield combo;
    }
  }
}

/** How many routes to a hopeful ending are open from here, through every legal action. */
export function hopefulRoutes(state: StoryState): number {
  if (state.ending) return state.ending === "hopeful" ? 1 : 0;
  const memo = memoOf(state.plan!).routes;
  const sig = stateSignature(state);
  let n = memo.get(sig);
  if (n === undefined) {
    n = legalActions(state).reduce((sum, a) => sum + hopefulRoutes(takeAction(state, a.key)), 0);
    memo.set(sig, n);
  }
  return n;
}

/**
 * Why an offer shows the reader too little hope, or null: while a hopeful ending is open it must keep open at least
 * the genre's hope.routes routes to one (all there are, when fewer), through at least hope.openings of its choices that lead
 * to one. This is for the offers a reader is shown (wording), not for replaying a log: stories begun earlier still read.
 */
export function hopeLeft(state: StoryState, offered: string[]): string | null {
  const hope = genreOf(state.plan!).hope;
  const open = hopefulRoutes(state);
  if (!open || !hope) return null;
  const legal = legalActions(state).map((a) => ({ key: a.key, n: hopefulRoutes(takeAction(state, a.key)) }));
  const shown = legal.filter((a) => offered.includes(a.key) && a.n > 0);
  const kept = shown.reduce((n, a) => n + a.n, 0);
  if (kept < Math.min(hope.routes, open)) return `the offer keeps only ${kept} of ${open} routes to a hopeful ending open`;
  if (shown.length < Math.min(hope.openings, legal.filter((a) => a.n > 0).length)) return "the offer keeps hope open through a single choice";
  return null;
}

/** Offers acceptedOffers gives that also leave hope open on enough routes (hopeLeft), the largest first. */
export function* hopefulOffers(state: StoryState): Generator<Action[]> {
  for (const offer of acceptedOffers(state)) if (!hopeLeft(state, offer.map((a) => a.key))) yield offer;
}

/** The first of hopefulOffers, or null. */
export const hopefulOffer = (state: StoryState): Action[] | null => hopefulOffers(state).next().value ?? null;

/** The first offer acceptedOffers gives, or null if none passes. */
export const acceptedOffer = (state: StoryState): Action[] | null => acceptedOffers(state).next().value ?? null;

/** Applies one operation. Throws StoryOperationRejected when it is invalid in this state. Does not mutate its input. */
export function applyStory(state: StoryState, op: StoryOperation): StoryState {
  if (op.seq !== state.seq + 1) throw new StoryOperationRejected(`expected seq ${state.seq + 1}, got ${op.seq}`);
  const parsed = StoryOperationBody.safeParse(op.body);
  if (!parsed.success) throw new StoryOperationRejected(`invalid operation: ${parsed.error.message}`);
  const body = parsed.data;
  const next = (changes: Partial<StoryState>): StoryState => ({ ...state, ...changes, seq: op.seq });

  switch (body.kind) {
    case "story.start": {
      if (state.plan) throw new StoryOperationRejected("the story has already started");
      const problems = validatePlan(body.plan, body.settings);
      if (problems.length) throw new StoryOperationRejected(`the plan fails its checks: ${problems.join("; ")}`);
      return next({ plan: body.plan, settings: body.settings, ...(body.plan.spine ? { ledger: startLedger(body.plan.spine) } : {}) });
    }
    case "choice.offer": {
      if (body.after !== state.chapter) throw new StoryOperationRejected(`choices are offered after chapter ${state.chapter}, not ${body.after}`);
      if (state.offered[body.after]) throw new StoryOperationRejected(`choices after chapter ${body.after} were already offered`);
      const awaited = awaitsAct(state.plan!, state.chapter);
      if (awaited !== null) throw new StoryOperationRejected(`act ${awaited + 1} is not planned yet: its opening is what these choices lead to`);
      const legal = new Set(legalActions(state).map((a) => a.key));
      for (const c of body.choices) if (!legal.has(c.action)) throw new StoryOperationRejected(`"${c.action}" is not a legal action`);
      if (new Set(body.choices.map((c) => c.action)).size !== body.choices.length) throw new StoryOperationRejected("an action is offered twice");
      checkOffer(state, body.choices.map((c) => c.action));
      return next({ offered: { ...state.offered, [body.after]: body.choices } });
    }
    case "chapter.open": {
      if (Object.keys(state.offered).length || state.chosen.length) throw new StoryOperationRejected("a played story moves on by its reader's choices");
      if (body.number !== state.chapter + 1) throw new StoryOperationRejected(`the next chapter is ${state.chapter + 1}, not ${body.number}`);
      return next({ chapter: body.number });
    }
    case "fact.record": {
      if (body.chapter > state.chapter) throw new StoryOperationRejected(`chapter ${body.chapter} has not been reached`);
      if (state.recorded.includes(body.chapter)) throw new StoryOperationRejected(`chapter ${body.chapter} is already recorded`);
      const facts = { ...state.facts };
      const branch = state.chosen.find((choice) => choice.after === body.chapter - 1)?.action ?? "";
      for (const f of body.facts) {
        if (facts[f.id]) throw new StoryOperationRejected(`fact ${f.id} exists`);
        for (const c of f.cites) if (!facts[c]) throw new StoryOperationRejected(`fact ${f.id} cites unknown ${c}`);
        if (f.kind === "belief" && (!f.holder || !f.cites.length)) throw new StoryOperationRejected(`belief ${f.id} needs a holder and the facts it rests on`);
        if (f.kind === "object") {
          const custody = f.custody;
          if (!custody || f.says || !f.quote.trim()) throw new StoryOperationRejected(`object fact ${f.id} needs an evidenced physical state`);
          const subject = f.subject.trim().toLowerCase().replace(/\s+/g, " ");
          const names = [state.settings?.protagonist.name, ...(state.plan?.cast.map((character) => character.name) ?? [])].filter((name): name is string => Boolean(name));
          if (!objectCustodyIsEvidenced({ subject: f.subject, quote: f.quote, cites: f.cites, custody }, facts, names)) {
            throw new StoryOperationRejected(`object fact ${f.id} needs quoted holder and place evidence`);
          }
          for (const [id, prior] of Object.entries(facts)) {
            if (prior.kind !== "object" || prior.subject.trim().toLowerCase().replace(/\s+/g, " ") !== subject) continue;
            const current = prior.retiredIn === null;
            const clearOldKnowledge = f.knownToProtagonist && prior.supersededWithoutKnowledge;
            if (!current && !clearOldKnowledge) continue;
            facts[id] = {
              ...prior,
              ...(current ? { retiredIn: body.chapter, retirementQuote: f.quote } : {}),
              ...(current ? { supersededWithoutKnowledge: prior.knownToProtagonist && !f.knownToProtagonist } : {}),
              ...(clearOldKnowledge ? { supersededWithoutKnowledge: false } : {}),
            };
          }
        } else if (f.custody) {
          throw new StoryOperationRejected(`fact ${f.id} cannot carry object custody`);
        }
        if (f.kind === "setup" && f.quote.trim().length < 8) throw new StoryOperationRejected(`setup fact ${f.id} needs its chapter's words`);
        facts[f.id] = {
          ...f,
          chapter: body.chapter,
          retiredIn: null,
          ...(f.kind === "object" || f.kind === "setup" ? { branch } : {}),
        };
      }
      return next({ facts, recorded: [...state.recorded, body.chapter] });
    }
    case "fact.retire": {
      const fact = state.facts[body.id];
      if (!fact || fact.retiredIn !== null) throw new StoryOperationRejected(`fact ${body.id} is not current`);
      if (body.chapter < fact.chapter || body.chapter > state.chapter) throw new StoryOperationRejected(`fact ${body.id} cannot be retired in chapter ${body.chapter}`);
      if (body.by !== null && !state.facts[body.by]) throw new StoryOperationRejected(`fact ${body.by} does not exist`);
      if (fact.kind === "setup" && !body.quote) throw new StoryOperationRejected(`setup ${body.id} needs the words that end it`);
      return next({ facts: { ...state.facts, [body.id]: { ...fact, retiredIn: body.chapter, ...(body.quote ? { retirementQuote: body.quote } : {}) } } });
    }
    case "fact.confirm": {
      const fact = state.facts[body.id];
      if (!fact || fact.retiredIn !== null || !fact.says) throw new StoryOperationRejected(`fact ${body.id} is not a claim`);
      if (body.chapter < fact.chapter || body.chapter > state.chapter) throw new StoryOperationRejected(`claim ${body.id} cannot be confirmed in chapter ${body.chapter}`);
      if (body.by !== null && sameName(body.by, fact.says)) throw new StoryOperationRejected(`${fact.says} cannot confirm their own account`);
      return next({ facts: { ...state.facts, [body.id]: { ...fact, says: null, confirmed: { chapter: body.chapter, by: body.by, evidence: body.evidence, claimedBy: fact.says } } } });
    }
    case "fact.dispute": {
      const fact = state.facts[body.id];
      if (!fact || fact.retiredIn !== null || !fact.says) throw new StoryOperationRejected(`fact ${body.id} is not a claim`);
      if (body.chapter < fact.chapter || body.chapter > state.chapter) throw new StoryOperationRejected(`claim ${body.id} cannot be contradicted in chapter ${body.chapter}`);
      if (body.by !== null && sameName(body.by, fact.says)) throw new StoryOperationRejected(`${fact.says} cannot contradict their own account`);
      return next({ facts: { ...state.facts, [body.id]: { ...fact, disputed: [...(fact.disputed ?? []), { chapter: body.chapter, by: body.by, evidence: body.evidence }] } } });
    }
    case "finding.record": {
      if (body.chapter > state.chapter) throw new StoryOperationRejected(`chapter ${body.chapter} has not been reached`);
      if (state.findings[body.chapter]) throw new StoryOperationRejected(`chapter ${body.chapter} is already checked`);
      for (const f of body.findings) if (!state.facts[f.factId]) throw new StoryOperationRejected(`finding cites unknown ${f.factId}`);
      return next({ findings: { ...state.findings, [body.chapter]: body.findings } });
    }
    case "choice.make": {
      if (body.after !== state.chapter) throw new StoryOperationRejected(`the choice now is after chapter ${state.chapter}, not ${body.after}`);
      if (!state.offered[body.after]?.some((c) => c.action === body.action)) throw new StoryOperationRejected(`"${body.action}" was not offered`);
      const taken = { ...takeAction(state, body.action), seq: op.seq };
      // The story ends here: what the last act did not close is closed with it (the last gate saw to it that it closes them all).
      return state.ledger && taken.ending ? { ...taken, ledger: endLedger(state.ledger) } : taken;
    }
    case "act.plan": {
      const plan = state.plan;
      if (!plan?.spine || !state.ledger) throw new StoryOperationRejected("the story has no spine to plan an act of");
      if (state.chapter < plan.spine.acts[body.act - 2]?.to) throw new StoryOperationRejected(`act ${body.act} is planned once the reader comes to the last chapter of act ${body.act - 1}`);
      const found = actBodyProblems(plan, state.ledger, body);
      if (found.length) throw new StoryOperationRejected(`act ${body.act} fails its checks: ${found.join("; ")}`);
      const planned = withAct(plan, body, body.run.by);
      const after = [...spineActProblems(planned), ...actWalkProblems(planned, state.settings!, body.act - 1)];
      if (after.length) throw new StoryOperationRejected(`act ${body.act} fails its checks: ${after.join("; ")}`);
      return next({ plan: planned });
    }
    case "gate.open": {
      const plan = state.plan;
      if (!plan?.spine || !state.ledger) throw new StoryOperationRejected("the story has no spine to open a gate of");
      const entering = plan.spine.acts[body.act];
      if (!entering || state.chapter !== entering.from) throw new StoryOperationRejected(`the gate after act ${body.act} opens as the reader enters chapter ${entering?.from}`);
      const exit = plan.spine.acts[body.act - 1].exit;
      if (exit && !evaluate(exit, stateContext(state))) throw new StoryOperationRejected(`act ${body.act} cannot end yet: its exit condition does not hold`);
      const opened = openGate(plan.spine, state.ledger, body.act);
      if ("problem" in opened) throw new StoryOperationRejected(opened.problem);
      return next({ ledger: opened.ledger });
    }
  }
}

export function replayStory(ops: StoryOperation[]): StoryState {
  return ops.reduce(applyStory, emptyStory());
}

/** The next free fact id. */
export const nextFactId = (state: StoryState, offset = 0) => `f${Object.keys(state.facts).length + 1 + offset}`;

/** Facts true now (not retired). */
export const currentFacts = (state: StoryState) => Object.values(state.facts).filter((f) => f.retiredIn === null);
