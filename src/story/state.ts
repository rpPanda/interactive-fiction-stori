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

export const StoryOperationBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("story.start"), plan: StoryPlan, settings: Settings }),
  /** The choices shown at the end of a chapter. Offered once per chapter, from legal actions only. */
  z.object({ kind: z.literal("choice.offer"), after: z.number().int().positive(), choices: z.array(OfferedChoice).min(2).max(4) }),
  z.object({ kind: z.literal("choice.make"), after: z.number().int().positive(), action: z.string() }),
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
