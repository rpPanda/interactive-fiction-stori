// The spine of a longer story that is re-planned at each act break (plan/book-engine/e-director-and-longer-books.md, E2 and
// E5). A story begun this way holds, besides the plan every story has (chapters in coarse beats, and the choices of the acts
// planned so far), the acts the story is divided into: what each is for, how many chapters it may have, the threads it opens
// and closes, and the condition that ends it, which code checks. Only the first act is planned in detail when the story
// begins; the next is planned when the reader chooses their way into the last chapter of the one before (an `act.plan`
// operation), and a gate opens (`gate.open`) when they cross from one act into the next. A story with no spine (every short
// story, and every longer one planned whole before this) is read exactly as it always was: nothing here applies to it.
// This file holds the shapes and the pure rules the reducer (state.ts) and the planner share; it imports no story code
// beyond plan-parts and rules, so state.ts can read it.
import { z } from "zod";
import type { Action, StoryPlan, Thread } from "./plan";
import { Act as ActSchema, key, line } from "./plan-parts";
import { Rule, threadsRead } from "./rules";

/** Who planned an act: the showrunner agent, or the part planner that stands in for it (the fallback, and every act of a story planned without the agent). */
export const PLANNERS = ["showrunner", "planner"] as const;

/** What an act has once it is planned in detail: who planned it and the keys of the choices it planned (those after its chapters, the one after its last included; their text is in the plan's own actions). */
export const ActDetail = z.object({ by: z.enum(PLANNERS), actions: z.array(key).max(60) });
export type ActDetail = z.infer<typeof ActDetail>;

export const SpineAct = z.object({
  title: z.string().trim().min(1).max(80),
  purpose: z.string().trim().min(1).max(300),
  /** The first and the last chapter of the act. */
  from: z.number().int().min(1).max(24),
  to: z.number().int().min(1).max(24),
  /** How many chapters the act may have: the plan's count for it must be within. */
  chapters: z.object({ min: z.number().int().min(1).max(12), max: z.number().int().min(1).max(12) }),
  /** The threads the act opens (they are open from its gate) and closes (they must be open, and are closed at its end). */
  opens: z.array(key).max(4),
  closes: z.array(key).max(4),
  /** A rule over the story that must hold when the gate after the act opens, on every route that reaches it (checked by code); null for an act that ends by its chapters alone. */
  exit: Rule.nullable(),
  /** Filled for the acts planned in detail: the first act when the story begins, each next one at the act break before it. */
  detail: ActDetail.nullable(),
});
export type SpineAct = z.infer<typeof SpineAct>;

export const PlanSpine = z.object({
  acts: z.array(SpineAct).min(2).max(6),
  /**
   * The spine as the planner wrote it (its cover, cast, secrets and clues, and each act's chapters in coarse beats and the
   * clues its choices find), kept so that an act is planned later from exactly what planned the story. Opaque here: the
   * planner that wrote it reads it back (planner-long.ts).
   */
  form: z.unknown(),
});
export type PlanSpine = z.infer<typeof PlanSpine>;

/** How a choice into an act's first chapter opens it, set when the act is planned: what happens, where, and who is on stage. One for each choice offered at the act break. */
export const Opening = z.object({ action: key, outcome: line, place: line.nullable(), present: z.array(key) });
export type Opening = z.infer<typeof Opening>;

/** What an act plan run was, kept with the operation for the record (the reducer reads none of it). */
export const ActRun = z.object({
  by: z.enum(PLANNERS),
  /** The role and effort the run asked for, and the model that answered; null where the run made no model call. */
  role: z.string().max(40).nullable(),
  effort: z.string().max(40).nullable(),
  model: z.string().max(80).nullable(),
  /** How the agent run ended (submitted, capped, timed_out, …) or why the part planner stood in. */
  outcome: z.string().max(80),
  steps: z.number().int().min(0).max(200),
  costUsd: z.number().min(0).max(100).nullable(),
  /** From the run's start to its plan, in seconds. */
  seconds: z.number().min(0).max(36_000),
  /** Which try of the act this was, from 1. */
  attempt: z.number().int().min(1).max(20),
});
export type ActRun = z.infer<typeof ActRun>;

/** The threads open, closed, and the gates opened, as of the point the story has come to. Rebuilt on replay from the plan's spine and the log's gate.open operations. */
export interface Ledger {
  open: string[];
  closed: string[];
  /** The acts (from 1) whose gate has opened: the reader has crossed out of them. */
  gates: number[];
}

/** The ledger a story starts with: the threads its first act opens. */
export const startLedger = (spine: PlanSpine): Ledger => ({ open: [...spine.acts[0].opens], closed: [], gates: [] });

/** The index of the act a chapter belongs to, or -1. */
export const actIndexOf = (spine: Pick<PlanSpine, "acts">, chapter: number): number => spine.acts.findIndex((a) => chapter >= a.from && chapter <= a.to);

/** The index of the last act planned in detail, or -1 when none is. */
export const plannedThrough = (spine: Pick<PlanSpine, "acts">): number => spine.acts.findLastIndex((a) => a.detail !== null);

/**
 * The act that has to be planned before a reader at this chapter can be offered choices, as an index, or null: the chapter
 * is the last of an act, and the act after it is not planned yet. Always null for a plan with no spine.
 */
export function awaitsAct(plan: Pick<StoryPlan, "spine">, chapter: number): number | null {
  const acts = plan.spine?.acts;
  if (!acts) return null;
  const at = actIndexOf(plan.spine!, chapter);
  return at >= 0 && at < acts.length - 1 && chapter === acts[at].to && acts[at + 1].detail === null ? at + 1 : null;
}

/** The act whose last chapter this is (the choices after it lead into the next act), or null: where an act break stands. */
export const breakOf = (plan: Pick<StoryPlan, "spine">, chapter: number): number | null => {
  const acts = plan.spine?.acts;
  const at = acts ? actIndexOf(plan.spine!, chapter) : -1;
  return acts && at >= 0 && at < acts.length - 1 && chapter === acts[at].to ? at : null;
};

/** The choices of the plan offered at the act break after an act (after its last chapter): the ones whose openings the next act's plan sets. */
export const breakActions = (plan: Pick<StoryPlan, "spine" | "actions">, act: number): Action[] => plan.actions.filter((a) => a.after === plan.spine!.acts[act].to);

const threadKeys = (plan: Pick<StoryPlan, "threads">) => plan.threads.map((t: Thread) => t.key);

/** Problems with how the spine divides the story and keeps its threads: for a new plan, and for the reducer. */
export function spineActProblems(plan: Pick<StoryPlan, "spine" | "parts" | "threads" | "acts">): string[] {
  const spine = plan.spine;
  if (!spine) return [];
  const problems: string[] = [];
  const keys = new Set(threadKeys(plan));
  const parts = plan.parts ?? [];
  if (parts.length !== spine.acts.length) problems.push(`the spine has ${spine.acts.length} acts and the plan ${parts.length} parts: they are the same`);
  let next = 1;
  spine.acts.forEach((a, i) => {
    const where = `act ${i + 1} ("${a.title}")`;
    const part = parts[i];
    if (part && (part.from !== a.from || part.to !== a.to || part.title !== a.title)) problems.push(`${where} does not match part ${i + 1} of the plan`);
    if (a.from !== next) problems.push(`${where} begins at chapter ${a.from}; it should begin at chapter ${next}`);
    if (a.to < a.from) problems.push(`${where} ends before it begins`);
    const count = a.to - a.from + 1;
    if (a.chapters.min > a.chapters.max) problems.push(`${where} may have ${a.chapters.min} to ${a.chapters.max} chapters`);
    else if (count < a.chapters.min || count > a.chapters.max) problems.push(`${where} has ${count} chapters; it may have ${a.chapters.min} to ${a.chapters.max}`);
    next = a.to + 1;
    for (const k of [...a.opens, ...a.closes]) if (!keys.has(k)) problems.push(`${where} names the thread "${k}", which the plan does not have`);
    if (a.exit) for (const k of threadsRead(a.exit)) if (!keys.has(k) && !plan.threads.some((t) => t.kind === k)) problems.push(`${where}: its exit condition reads the thread "${k}", which the plan does not have`);
    if (a.detail && i > 0 && !spine.acts[i - 1].detail) problems.push(`${where} is planned in detail before act ${i}`);
  });
  if (next - 1 !== plan.acts.length) problems.push(`the acts cover chapters 1 to ${next - 1}, not all ${plan.acts.length}`);
  // The ledger: every thread opens in one act and is closed by the end, and the last act opens nothing and closes what is left.
  const last = spine.acts.length - 1;
  for (const t of plan.threads) {
    const opening = spine.acts.flatMap((a, i) => (a.opens.includes(t.key) ? [i] : []));
    const closing = spine.acts.flatMap((a, i) => (a.closes.includes(t.key) ? [i] : []));
    if (opening.length !== 1) problems.push(`thread "${t.key}" is opened by ${opening.length} acts; every thread is opened by exactly one`);
    if (closing.length !== 1) problems.push(`thread "${t.key}" is closed by ${closing.length} acts; every thread is closed by exactly one`);
    if (opening.length === 1 && closing.length === 1) {
      if (closing[0] < opening[0]) problems.push(`thread "${t.key}" is closed in act ${closing[0] + 1}, before act ${opening[0] + 1} opens it`);
      const from = spine.acts[opening[0]];
      const to = spine.acts[closing[0]];
      if (t.opensIn < from.from || t.opensIn > from.to) problems.push(`thread "${t.key}" opens in chapter ${t.opensIn}, outside act ${opening[0] + 1} (chapters ${from.from} to ${from.to}), which opens it`);
      if (t.resolvesIn < to.from || t.resolvesIn > to.to) problems.push(`thread "${t.key}" resolves in chapter ${t.resolvesIn}, outside act ${closing[0] + 1} (chapters ${to.from} to ${to.to}), which closes it`);
    }
  }
  if (spine.acts[last]?.opens.length) problems.push(`the last act opens ${spine.acts[last].opens.map((k) => `"${k}"`).join(", ")}: no thread may open in the last act`);
  const left = plan.threads.filter((t) => !spine.acts[last]?.closes.includes(t.key) && !spine.acts.slice(0, last).some((a) => a.closes.includes(t.key)));
  for (const t of left) problems.push(`thread "${t.key}" is still open after the last act: every open thread must close in it`);
  return problems;
}

/** The ledger after the gate of an act (from 1) opens, or why it cannot: its threads close, the next act's open. */
export function openGate(spine: PlanSpine, ledger: Ledger, act: number): { ledger: Ledger } | { problem: string } {
  const here = spine.acts[act - 1];
  const next = spine.acts[act];
  if (!here || !next) return { problem: `act ${act} has no gate to open` };
  if (ledger.gates.includes(act)) return { problem: `the gate after act ${act} is already open` };
  const notOpen = here.closes.filter((k) => !ledger.open.includes(k));
  if (notOpen.length) return { problem: `act ${act} closes ${notOpen.map((k) => `"${k}"`).join(", ")}, which ${notOpen.length > 1 ? "are" : "is"} not open` };
  const open = [...ledger.open.filter((k) => !here.closes.includes(k))];
  for (const k of next.opens) {
    if (open.includes(k) || ledger.closed.includes(k)) return { problem: `act ${act + 1} opens "${k}", which has been open already` };
    open.push(k);
  }
  // Nothing opens in the last act, and what is open must be what it closes.
  if (act === spine.acts.length - 1) {
    const stray = open.filter((k) => !next.closes.includes(k));
    if (stray.length) return { problem: `the last act would be entered with ${stray.map((k) => `"${k}"`).join(", ")} open, which it does not close` };
  }
  return { ledger: { open, closed: [...ledger.closed, ...here.closes], gates: [...ledger.gates, act] } };
}

/** The ledger once the story has ended: everything still open is closed by the last act. */
export const endLedger = (ledger: Ledger): Ledger => ({ open: [], closed: [...ledger.closed, ...ledger.open], gates: ledger.gates });

/** The threads whose reveals a choice of an act may find: those open when the act is entered, and those the act opens. */
export const findableIn = (spine: PlanSpine, ledger: Ledger, act: number): Set<string> => new Set([...ledger.open, ...spine.acts[act].opens]);

/** The cast, the reveals and the keys an act's own choices and chapters may name, checked by the reducer and by the planner's own checks. */
export interface ActBody {
  act: number;
  chapters: z.infer<typeof ActSchema>[];
  actions: Action[];
  openings: Opening[];
}

/**
 * Problems with an act plan as such: its chapters are the act's, its choices are numbered into it and offered where the act
 * offers them, the keys are new and known, the openings are one for each choice offered at the break, and no choice finds
 * a reveal of a thread the act may not touch (the ledger). What the plan makes of the routes is the walk's to say.
 */
export function actBodyProblems(plan: StoryPlan, ledger: Ledger, body: ActBody): string[] {
  const spine = plan.spine!;
  const index = body.act - 1;
  const act = spine.acts[index];
  if (!act) return [`there is no act ${body.act}`];
  const problems: string[] = [];
  if (act.detail) problems.push(`act ${body.act} is already planned`);
  if (index > 0 && !spine.acts[index - 1].detail) problems.push(`act ${index} is not planned yet`);
  if (body.chapters.length !== act.to - act.from + 1) problems.push(`act ${body.act} has chapters ${act.from} to ${act.to}; the plan has ${body.chapters.length}`);
  body.chapters.forEach((c, i) => {
    const number = act.from + i;
    if (c.number !== number) problems.push(`chapter ${number} is numbered ${c.number}`);
    if (number < plan.acts.length && !c.hook) problems.push(`chapter ${number} needs a hook`);
    if (number === plan.acts.length && c.hook) problems.push("the last chapter ends the story and has no hook");
  });
  const cast = new Set(plan.cast.map((c) => c.key));
  const reveals = new Map(plan.threads.flatMap((t) => t.reveals.map((r) => [r.key, t.key] as const)));
  const may = findableIn(spine, ledger, index);
  const used = new Set(plan.actions.map((a) => a.key));
  const last = plan.acts.length - 1;
  const prefix = `p${body.act}-`;
  for (const a of body.actions) {
    const where = `action "${a.key}"`;
    if (!a.key.startsWith(prefix)) problems.push(`${where}: keys in act ${body.act} begin with "${prefix}"`);
    if (used.has(a.key)) problems.push(`${where} is used twice`);
    used.add(a.key);
    if (a.after < act.from || a.after > Math.min(act.to, last)) problems.push(`${where}: act ${body.act} offers choices after chapters ${act.from} to ${Math.min(act.to, last)}, not after chapter ${a.after}`);
    for (const k of a.present) if (!cast.has(k)) problems.push(`${where}: unknown cast key "${k}"`);
    for (const r of a.effects.reveals) {
      const thread = reveals.get(r);
      if (!thread) problems.push(`${where}: unknown reveal "${r}"`);
      else if (!may.has(thread)) problems.push(`${where}: finds "${r}" of the thread "${thread}", which is not open in act ${body.act}`);
    }
  }
  const breaking = index > 0 ? plan.actions.filter((a) => a.after === spine.acts[index - 1].to) : [];
  const covered = new Set<string>();
  for (const o of body.openings) {
    if (!breaking.some((a) => a.key === o.action)) problems.push(`opening for "${o.action}", which is not a choice offered at the break before act ${body.act}`);
    if (covered.has(o.action)) problems.push(`two openings for "${o.action}"`);
    covered.add(o.action);
    for (const k of o.present) if (!cast.has(k)) problems.push(`opening for "${o.action}": unknown cast key "${k}"`);
  }
  if (body.openings.length) for (const a of breaking) if (!covered.has(a.key)) problems.push(`no opening for the choice "${a.key}" offered at the break before act ${body.act}`);
  const outcomes = body.openings.map((o) => o.outcome.trim().toLowerCase());
  outcomes.forEach((o, i) => {
    if (outcomes.indexOf(o) < i) problems.push(`two choices at the break open act ${body.act} the same way: "${body.openings[i].outcome}"`);
  });
  return problems;
}

/** The plan with an act's detail in it: its chapters replace the coarse ones, its choices are added, and the openings are set on the choices at the break before it. */
export function withAct(plan: StoryPlan, body: ActBody, by: ActDetail["by"]): StoryPlan {
  const spine = plan.spine!;
  const index = body.act - 1;
  const act = spine.acts[index];
  const opening = new Map(body.openings.map((o) => [o.action, o]));
  const acts = plan.acts.map((c) => (c.number >= act.from && c.number <= act.to ? body.chapters[c.number - act.from] : c));
  const actions = [...plan.actions.map((a) => (opening.has(a.key) ? { ...a, outcome: opening.get(a.key)!.outcome, place: opening.get(a.key)!.place, present: opening.get(a.key)!.present } : a)), ...body.actions];
  const detail: ActDetail = { by, actions: body.actions.map((a) => a.key) };
  return { ...plan, acts, actions, spine: { ...spine, acts: spine.acts.map((a, i) => (i === index ? { ...a, detail } : a)) } };
}
