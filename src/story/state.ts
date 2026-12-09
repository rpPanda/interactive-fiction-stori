// A story as a pure function of its log, like a world: no clock, no randomness, no I/O.
import { z } from "zod";
import { validatePlan } from "./headless";
import { StoryPlan, type Action, type EndingKind } from "./plan";

export const STORY_OPERATION_SCHEMA_VERSION = 1;

/** Room for the reader's background, want and flaw together, as the edition's cast page allows them. */
export const ABOUT_MAX = 400;

/** Story settings from the reader (plan/story-creator.md, "Story settings"). S1 asks only these. */
export const Settings = z.object({
  protagonist: z.object({ name: z.string().trim().min(1).max(80), about: z.string().trim().max(ABOUT_MAX) }),
  tone: z.string().trim().min(1).max(60),
  person: z.enum(["second", "third"]),
});
export type Settings = z.infer<typeof Settings>;

/** A choice as offered to the reader: a legal action, worded. */
export const OfferedChoice = z.object({
  action: z.string(),
  label: z.string().trim().min(1).max(200),
  risk: z.string().trim().min(1).max(300),
  // Offers logged before 9 December 2026 have only action, label and risk; readers fall back on those.
  /** The choice once made, as one line of the story. */
  told: z.string().trim().min(1).max(300).optional(),
  /** What is now true because of it, in one plain sentence. */
  changed: z.string().trim().min(1).max(300).optional(),
  /** The title of the chapter it leads to. */
  title: z.string().trim().min(1).max(80).optional(),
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
  danger: number;
  /** Set once the final chapter is decided; the final chapter is then `chapter`. */
  ending: EndingKind | null;
  /** The ledger: every fact recorded, by id, with the chapter it was recorded in and the chapter it was retired in. */
  facts: Record<string, Fact & { chapter: number; retiredIn: number | null }>;
  /** Chapters whose facts have been recorded. */
  recorded: number[];
  /** Findings by chapter; a chapter is here once it has been checked. */
  findings: Record<number, Finding[]>;
}

export class StoryOperationRejected extends Error {}

export const emptyStory = (): StoryState => ({
  seq: 0,
  plan: null,
  settings: null,
  chapter: 1,
  offered: {},
  chosen: [],
  clues: [],
  flags: [],
  danger: 0,
  ending: null,
  facts: {},
  recorded: [],
  findings: {},
});

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

/** Clues found that point at the truth rather than at a false suspect. */
export const proofFound = (plan: StoryPlan, clues: string[]) =>
  plan.clues.filter((c) => clues.includes(c.key) && c.pointsTo !== "false-suspect").length;

/** Actions open after the current chapter: offered after it in the plan, with their requirements met. */
export function legalActions(state: StoryState): Action[] {
  if (!state.plan || state.ending) return [];
  return state.plan.actions.filter(
    (a) =>
      a.after === state.chapter &&
      a.requires.clues.every((c) => state.clues.includes(c)) &&
      a.requires.flags.every((f) => state.flags.includes(f)),
  );
}

/** The ending the rules give once this action is taken, or null if the story goes on. */
function endingAfter(plan: StoryPlan, action: Action, danger: number, clues: string[]): EndingKind | null {
  if (danger >= plan.dangerLimit) return "caught";
  if (action.after < 2) return null;
  if (action.accuses === null) return "escaped";
  if (action.accuses !== plan.secrets.culprit) return "wrong";
  return proofFound(plan, clues) >= plan.proofNeeded ? "solved" : "unproven";
}

/** The state after taking an action, without logging it: the director uses this to write ahead for each choice. */
export function takeAction(state: StoryState, actionKey: string): StoryState {
  const plan = state.plan;
  if (!plan) throw new StoryOperationRejected("the story has not started");
  const action = legalActions(state).find((a) => a.key === actionKey);
  if (!action) throw new StoryOperationRejected(`"${actionKey}" is not a legal action after chapter ${state.chapter}`);
  const clues = union(state.clues, action.effects.clues);
  const danger = state.danger + action.effects.danger;
  return {
    ...state,
    chapter: state.chapter + 1,
    chosen: [...state.chosen, { after: state.chapter, action: actionKey }],
    clues,
    flags: union(state.flags, action.effects.flags),
    danger,
    ending: endingAfter(plan, action, danger, clues),
  };
}

/** Whether some sequence of legal actions from here solves the mystery. */
function canSolve(state: StoryState): boolean {
  if (state.ending) return state.ending === "solved";
  return legalActions(state).some((a) => canSolve(takeAction(state, a.key)));
}

/**
 * A menu may not quietly take the truth away or give it away. When some legal action can still lead to solving the
 * mystery, the offer must keep one such action; and when accusing someone other than the culprit is legal, the offer
 * must keep such an accusation, so the culprit is never the only one to accuse.
 */
function checkFairOffer(state: StoryState, offered: string[]) {
  const plan = state.plan!;
  const legal = legalActions(state);
  const winning = legal.filter((a) => canSolve(takeAction(state, a.key))).map((a) => a.key);
  if (winning.length && !offered.some((k) => winning.includes(k))) throw new StoryOperationRejected("the offer leaves out every way to solve the mystery");
  const accusesOther = (a: Action) => a.accuses !== null && a.accuses !== plan.secrets.culprit;
  if (legal.some(accusesOther) && !legal.some((a) => offered.includes(a.key) && accusesOther(a))) {
    throw new StoryOperationRejected("the offer leaves the culprit as the only one to accuse");
  }
}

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
      checkFairOffer(state, body.choices.map((c) => c.action));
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
