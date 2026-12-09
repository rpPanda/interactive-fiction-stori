// FROZEN COPY of the story engine as it was before the genre-neutral port (src/story at a08986a: plan v2, culprit, clues and
// proofNeeded). The golden test (tests/golden/golden.test.ts) holds the ported engine to this one, byte for byte. Do not
// edit it, and do not import it from src.
// A story as a pure function of its log, like a world: no clock, no randomness, no I/O.
import { z } from "zod";
import { validatePlan } from "./headless";
import { consequence, HOPEFUL_OPENINGS, HOPEFUL_ROUTES, lastChoice, StoryPlan, type Action, type EndingKind } from "./plan";
import { CANONS, LENGTHS, PRINTED_FOR_MAX } from "@/src/story/terms";

/**
 * 2: stories under the novel rules (every route a whole story, no stated risks). A story whose log holds version 1
 * operations was begun under the old game-like rules and is closed: readable as far as it was written, never continued.
 */
export const STORY_OPERATION_SCHEMA_VERSION = 2;

/** Room for the reader's background, want and flaw together, as the edition's cast page allows them. */
export const ABOUT_MAX = 400;

/** Story settings from the reader (plan/story-creator.md, "Story settings"). S1 asks only these. */
export const Settings = z.object({
  protagonist: z.object({ name: z.string().trim().min(1).max(80), about: z.string().trim().max(ABOUT_MAX) }),
  tone: z.string().trim().min(1).max(60),
  person: z.enum(["second", "third"]),
  /** How close to the book the story keeps; absent on stories begun before it was asked, which read as "keep". */
  canon: z.enum(CANONS).optional(),
  /** How long the story was planned to be; absent on stories begun before it was recorded, which are short. */
  length: z.enum(LENGTHS).optional(),
  /** The name the edition is printed for. For the colophon only: never put in a prompt. */
  printedFor: z.string().trim().min(1).max(PRINTED_FOR_MAX).optional(),
});
export type Settings = z.infer<typeof Settings>;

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
export const Fact = z.object({
  id: z.string().regex(/^f\d+$/),
  subject: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(300),
  kind: z.enum(["detail", "event", "status", "belief"]),
  /** For a belief: who holds it. */
  holder: z.string().trim().min(1).max(80).nullable(),
  /** The facts a belief rests on, or an event follows from. */
  cites: z.array(z.string().regex(/^f\d+$/)),
  knownToProtagonist: z.boolean(),
  importance: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  /**
   * The chapter's own words that establish it, shown with the fact and authoritative over it. Empty for facts
   * recorded before quotes were kept.
   */
  quote: z.string().trim().max(400).default(""),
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
  z.object({ kind: z.literal("choice.offer"), after: z.number().int().positive(), choices: z.array(OfferedChoice).min(2).max(4) }),
  z.object({ kind: z.literal("choice.make"), after: z.number().int().positive(), action: z.string() }),
  /**
   * The next chapter of a scripted story, one that has no choices (the stress run). A played story moves on only by
   * its reader's choices.
   */
  z.object({ kind: z.literal("chapter.open"), number: z.number().int().positive() }),
  /** What a chapter established. Recorded once per chapter, from the chapter the reader actually read. */
  z.object({ kind: z.literal("fact.record"), chapter: z.number().int().positive(), facts: z.array(Fact).max(40) }),
  /** A fact no longer true from this chapter on, replaced by another (a status changes, a belief is given up). */
  z.object({ kind: z.literal("fact.retire"), chapter: z.number().int().positive(), id: z.string(), by: z.string().nullable() }),
  /** What the checks found in a chapter. Recorded once per chapter, even when empty, so a checked chapter is known. */
  z.object({ kind: z.literal("finding.record"), chapter: z.number().int().positive(), findings: z.array(Finding).max(40) }),
]);
export type StoryOperationBody = z.infer<typeof StoryOperationBody>;

export interface StoryOperation {
  id: string;
  seq: number;
  body: StoryOperationBody;
  actor: string;
}

export interface StoryState {
  seq: number;
  plan: StoryPlan | null;
  settings: Settings | null;
  /** The chapter being read: 1 plus the choices made. */
  chapter: number;
  offered: Record<number, z.infer<typeof OfferedChoice>[]>;
  chosen: { after: number; action: string }[];
  clues: string[];
  flags: string[];
  /** Set once the final chapter is decided, after the last choice; the final chapter is then `chapter`. */
  ending: EndingKind | null;
  /** The ledger: every fact recorded, by id, with the chapter it was recorded in and the chapter it was retired in. */
  facts: Record<string, Fact & { chapter: number; retiredIn: number | null }>;
  /** Chapters whose facts have been recorded. */
  recorded: number[];
  /** Findings by chapter; a chapter is here once it has been checked. */
  findings: Record<number, Finding[]>;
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
  clues: [],
  flags: [],
  ending: null,
  facts: {},
  recorded: [],
  findings: {},
});

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

/** Clues found that point at the truth rather than at a false suspect. */
export const proofFound = (plan: StoryPlan, clues: string[]) =>
  plan.clues.filter((c) => clues.includes(c.key) && c.pointsTo !== "false-suspect").length;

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

/** Actions open after the current chapter: offered after it in the plan, with their requirements met. */
export function legalActions(state: StoryState): Action[] {
  if (!state.plan || state.ending) return [];
  return offeredAfter(state.plan, state.chapter).filter(
    (a) =>
      a.requires.clues.every((c) => state.clues.includes(c)) &&
      a.requires.flags.every((f) => state.flags.includes(f)),
  );
}

/** Costs paid along the way at which the ending of a short story darkens a shade. */
export const HEAVY_COSTS = 2;

/** Costs paid along the way at which a story's ending darkens a shade: more of them fall in a longer story (short 2, medium 4, novel 7). */
export const heavyCosts = (plan: Pick<StoryPlan, "length">) => ({ short: HEAVY_COSTS, medium: 4, novel: 7 })[plan.length ?? "short"];

/** Why a story ends as it does: what the director tells the last chapter, and what the tone is read from. */
export interface Reckoning {
  tone: EndingKind;
  /** The protagonist found enough to piece the truth together themselves. */
  understood: boolean;
  /** The cast key the protagonist named at the end, or null for no one. */
  named: string | null;
  /** The costs paid along the way, in the order they were paid. */
  costs: string[];
}

/**
 * How the story ends, by rule, once the last choice is made. The truth comes out in every ending; the tone darkens
 * one shade each for naming no one (two for naming an innocent person), for not having pieced it together, and for
 * having paid heavyCosts(plan) or more along the way. No shade is hopeful, one or two bittersweet, three or more dark.
 */
export function reckoning(plan: StoryPlan, taken: Action[], clues: string[]): Reckoning {
  const last = taken.at(-1)!;
  const understood = proofFound(plan, clues) >= plan.proofNeeded;
  const named = last.accuses;
  const costs = taken.flatMap((a) => (a.effects.cost ? [a.effects.cost] : []));
  const shade = (named === null ? 1 : named === plan.secrets.culprit ? 0 : 2) + (understood ? 0 : 1) + (costs.length >= heavyCosts(plan) ? 1 : 0);
  return { tone: shade === 0 ? "hopeful" : shade <= 2 ? "bittersweet" : "dark", understood, named, costs };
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
  const clues = union(state.clues, action.effects.clues);
  const next: StoryState = {
    ...state,
    chapter: state.chapter + 1,
    chosen: [...state.chosen, { after: state.chapter, action: actionKey }],
    clues,
    flags: union(state.flags, action.effects.flags),
  };
  // Only the reckoning, the last choice, ends the story, so every route is read to the end.
  return { ...next, ending: action.after === lastChoice(plan) ? reckoning(plan, actionsTaken(next), clues).tone : null };
}

/** For each chapter, the flags and clues that can still make a difference from it on: what later actions require or set, and the truth-pointing clues later actions can find. */
const needsByPlan = new WeakMap<StoryPlan, { flags: Set<string>; clues: Set<string> }[]>();
function needsFrom(plan: StoryPlan, chapter: number) {
  let needs = needsByPlan.get(plan);
  if (!needs) {
    const proof = new Set(plan.clues.filter((c) => c.pointsTo !== "false-suspect").map((c) => c.key));
    needs = Array.from({ length: plan.acts.length + 1 }, (_, c) => {
      const later = plan.actions.filter((a) => a.after >= c);
      return {
        flags: new Set(later.flatMap((a) => [...a.requires.flags, ...a.effects.flags])),
        clues: new Set([...later.flatMap((a) => [...a.requires.clues, ...a.effects.clues.filter((k) => proof.has(k))])]),
      };
    });
    needsByPlan.set(plan, needs);
  }
  return needs[Math.min(chapter, needs.length - 1)];
}

const signatures = new WeakMap<StoryState, string>();

/**
 * What decides how a story goes on from a state: the chapter, the clues found and flags set that a later action can still
 * read or add to, how many other truth-pointing clues are held (up to what proof needs), and the costs paid up to the
 * point where more make no difference. Two states with the same signature have the same legal actions and the same
 * endings ahead, so walks over a long plan visit each signature once.
 */
export function stateSignature(state: StoryState): string {
  const plan = state.plan!;
  if (state.ending) return `end:${state.ending}`;
  const known = signatures.get(state);
  if (known) return known;
  const needs = needsFrom(plan, state.chapter);
  let costs = 0;
  for (const c of state.chosen) if (actionByKey(plan, c.action).effects.cost) costs++;
  costs = Math.min(heavyCosts(plan), costs);
  const clues = state.clues.filter((k) => needs.clues.has(k)).sort();
  const settled = Math.min(plan.proofNeeded, proofFound(plan, state.clues.filter((k) => !needs.clues.has(k))));
  const flags = state.flags.filter((f) => needs.flags.has(f)).sort();
  const signature = `${state.chapter}|${clues}|${settled}|${flags}|${costs}`;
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

/**
 * An offer is a set of story moments that each matter and each lead on. It is refused when two of its choices come to
 * the same thing; when a choice would leave the next chapter without a real choice of its own; when it takes away the
 * last way to an ending the legal actions could still reach (every ending stays open to the reader); when it drops the deeds or the courses while both are
 * legal (the reader gets a mix of what the protagonist does and where the story goes); or when, while naming them is
 * legal, it leaves out naming the culprit (the reader may always name whom they suspect) or naming someone else (the
 * culprit alone would give the answer away).
 */
export function checkOffer(state: StoryState, offered: string[]) {
  const plan = state.plan!;
  const legal = legalActions(state);
  const picked = legal.filter((a) => offered.includes(a.key));
  if (new Set(picked.map((a) => consequence(plan, a, state.flags))).size !== picked.length) throw new StoryOperationRejected("two offered choices come to the same thing");
  for (const a of picked) {
    const next = takeAction(state, a.key);
    if (!next.ending && legalActions(next).length < 2) throw new StoryOperationRejected(`"${a.key}" leads to a chapter with no real choice after it`);
  }
  const open = new Set(legal.flatMap((a) => [...endingsReachable(takeAction(state, a.key))]));
  const kept = new Set(picked.flatMap((a) => [...endingsReachable(takeAction(state, a.key))]));
  const lost = [...open].filter((tone) => !kept.has(tone));
  if (lost.length) throw new StoryOperationRejected(`the offer takes away every way to a ${lost.join(" or ")} ending`);
  for (const kind of ["deed", "course"] as const) {
    if (legal.some((a) => a.kind === kind) && !picked.some((a) => a.kind === kind)) throw new StoryOperationRejected(`the offer has no ${kind}`);
  }
  const accusesCulprit = (a: Action) => a.accuses === plan.secrets.culprit;
  const accusesOther = (a: Action) => a.accuses !== null && a.accuses !== plan.secrets.culprit;
  if (legal.some(accusesCulprit) && !picked.some(accusesCulprit)) throw new StoryOperationRejected("the offer leaves no way to name the culprit");
  if (legal.some(accusesOther) && !picked.some(accusesOther)) throw new StoryOperationRejected("the offer leaves the culprit as the only one to accuse");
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
 * HOPEFUL_ROUTES routes to one (all there are, when fewer), through at least HOPEFUL_OPENINGS of its choices that lead
 * to one. This is for the offers a reader is shown (wording), not for replaying a log: stories begun earlier still read.
 */
export function hopeLeft(state: StoryState, offered: string[]): string | null {
  const open = hopefulRoutes(state);
  if (!open) return null;
  const legal = legalActions(state).map((a) => ({ key: a.key, n: hopefulRoutes(takeAction(state, a.key)) }));
  const shown = legal.filter((a) => offered.includes(a.key) && a.n > 0);
  const kept = shown.reduce((n, a) => n + a.n, 0);
  if (kept < Math.min(HOPEFUL_ROUTES, open)) return `the offer keeps only ${kept} of ${open} routes to a hopeful ending open`;
  if (shown.length < Math.min(HOPEFUL_OPENINGS, legal.filter((a) => a.n > 0).length)) return "the offer keeps hope open through a single choice";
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
      return next({ plan: body.plan, settings: body.settings });
    }
    case "choice.offer": {
      if (body.after !== state.chapter) throw new StoryOperationRejected(`choices are offered after chapter ${state.chapter}, not ${body.after}`);
      if (state.offered[body.after]) throw new StoryOperationRejected(`choices after chapter ${body.after} were already offered`);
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
      for (const f of body.facts) {
        if (facts[f.id]) throw new StoryOperationRejected(`fact ${f.id} exists`);
        for (const c of f.cites) if (!facts[c]) throw new StoryOperationRejected(`fact ${f.id} cites unknown ${c}`);
        if (f.kind === "belief" && (!f.holder || !f.cites.length)) throw new StoryOperationRejected(`belief ${f.id} needs a holder and the facts it rests on`);
        facts[f.id] = { ...f, chapter: body.chapter, retiredIn: null };
      }
      return next({ facts, recorded: [...state.recorded, body.chapter] });
    }
    case "fact.retire": {
      const fact = state.facts[body.id];
      if (!fact || fact.retiredIn !== null) throw new StoryOperationRejected(`fact ${body.id} is not current`);
      if (body.chapter < fact.chapter || body.chapter > state.chapter) throw new StoryOperationRejected(`fact ${body.id} cannot be retired in chapter ${body.chapter}`);
      if (body.by !== null && !state.facts[body.by]) throw new StoryOperationRejected(`fact ${body.by} does not exist`);
      return next({ facts: { ...state.facts, [body.id]: { ...fact, retiredIn: body.chapter } } });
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
      return { ...takeAction(state, body.action), seq: op.seq };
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
