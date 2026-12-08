// A story as a pure function of its log, like a world: no clock, no randomness, no I/O.
import { z } from "zod";
import { validatePlan } from "./headless";
import { StoryPlan, type Action, type EndingKind } from "./plan";

export const STORY_OPERATION_SCHEMA_VERSION = 1;

/** Story settings from the reader (plan/story-creator.md, "Story settings"). S1 asks only these. */
export const Settings = z.object({
  protagonist: z.object({ name: z.string().trim().min(1).max(80), about: z.string().trim().max(300) }),
  tone: z.string().trim().min(1).max(60),
  person: z.enum(["second", "third"]),
});
export type Settings = z.infer<typeof Settings>;

/** A choice as offered to the reader: a legal action, worded. */
export const OfferedChoice = z.object({ action: z.string(), label: z.string().trim().min(1).max(200), risk: z.string().trim().min(1).max(200) });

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

/**
 * A menu may not quietly take the truth away: when accusing the culprit is legal, the offer must include an accusation
 * of the culprit and, if one is legal, an accusation of someone else, so the right answer is never the only accusation.
 */
function checkFairOffer(state: StoryState, offered: string[]) {
  const plan = state.plan!;
  const legal = legalActions(state);
  const accuses = (keys: string[], who: (k: string) => boolean) => legal.some((a) => keys.includes(a.key) && a.accuses !== null && who(a.accuses));
  const all = legal.map((a) => a.key);
  const culprit = (k: string) => k === plan.secrets.culprit;
  const other = (k: string) => k !== plan.secrets.culprit;
  if (accuses(all, culprit) && !accuses(offered, culprit)) throw new StoryOperationRejected("the offer leaves out every accusation of the culprit");
  if (accuses(all, other) && !accuses(offered, other)) throw new StoryOperationRejected("the offer leaves the culprit as the only one to accuse");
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
