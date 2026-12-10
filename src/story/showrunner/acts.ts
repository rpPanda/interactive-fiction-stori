// An act planned at an act break (plan/book-engine/e-director-and-longer-books.md, E5). A story planned act by act holds its first act in detail; when
// the reader chooses their way into the last chapter of an act, this plans the next one while they read: the showrunner agent (index.ts), on the model
// named here, reads the story as it has been played (the reader's path, the threads' ledger, what the chapters recorded), the world at the story's pin
// with the reader's own world on top, and the author's intentions (as data); it proposes the act, code checks it (the part rules, the walk of every route
// through the act, the spoiler checks, the ledger's rules, the determinant check, one opening for each choice at the break), and submit keeps it. The
// act then enters the log as an `act.plan` operation, and the story writes the opening of every choice at the break ahead.
//
// Contract: input the story's log (state), its pinned world, the spine kept with the plan, the author's intentions; output an `act.plan` operation;
// latency about two to three minutes, from the reader's entering the last chapter: the agent has 12 steps, 180 seconds and $0.30, then the part planner
// (one call, one repair) stands in, so the opening lands in time; failure impact: the story waits at the break (the page says so), tries again up to
// ACT_TRIES, the later ones with the part planner alone, and is failed for the reader to see after that. Injection exposure: as the showrunner's
// (index.ts), plus the author's intentions, which are data in a tag, scanned (intentions.ts), never able to change what code checks.
import { z } from "zod";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { roleChoice } from "@/src/llm/providers";
import { safeMessage } from "@/src/llm/redact";
import { BuildHalt } from "@/src/llm/budget";
import { getPack } from "@/src/packs";
import { intentionsOf } from "../intentions";
import { entryPointsOf, loadCastingMaterial } from "../casting";
import { exploreStates, stripSpine } from "../headless";
import { modelLeaks, type BriefsOf } from "../leaks";
import type { StoryPlan } from "../plan";
import { actBodyProblems, type ActBody, type ActRun, type Opening } from "../plan-acts";
import { PLAN_INPUT_CAP, PLAN_OUTPUT_CAP, castRulesOf, type PlannerInput } from "../planner";
import { defaultRouteProblems, longFormOf, type LongLength } from "../planner-long";
import { StoryOperationRejected, type StoryState } from "../state";
import { appendStoryOperations, loadStory } from "../store";
import { loadWorldMaterial } from "../world";
import { checkPart, type PartCheckInput, type ShowrunnerAnswer } from "./checks";
import { planPartWithShowrunner, type ShowrunnerOptions } from "./index";
import type { ToolTrace } from "./tools";
import { ACT_AGENT_TRIES } from "./work";

/**
 * The model an act at a break is planned with, in one place: the strong role at high effort (on the site, gpt-6.1-terra); its sub-agents stay on the
 * small role (the research and continuity agents, luna). Changing it here changes it for every act plan, and each run records what it asked for.
 */
export const ACT_BREAK = { role: "strong", effort: "high" } as const;

/** What a run of an act at a break may take, sub-agents included: a short deadline, since the reader is reading while it runs (then the part planner stands in). */
export const ACT_LIMITS = { maxSteps: 12, maxCostUsd: 0.3, totalTimeoutMs: 180_000, stepTimeoutMs: 60_000 };
/** The sub-agents' own limits at a break: a research question or a continuity read must fit inside the run's deadline. */
export const ACT_SUB_LIMITS = { maxSteps: 6, maxCostUsd: 0.05, totalTimeoutMs: 60_000, stepTimeoutMs: 30_000 };

/** The part planner's request: the spine kept with the plan and the act, as planPart reads them. */
const STAGE = "story-plan";

export interface ActPlanOptions {
  signal?: AbortSignal;
  /** Named models instead of the roles' (tests). */
  choice?: ModelChoice;
  smallChoice?: ModelChoice;
  /** The try this is, from 1: the first tries run the agent, the later ones the part planner alone. */
  attempt?: number;
  trace?: ToolTrace[];
  limits?: Partial<typeof ACT_LIMITS>;
  /** Where the spoiler check's briefs come from (tests); the states of the plan so far by default. */
  briefsOf?: BriefsOf;
  /** Plan with the part planner alone, whatever the try. */
  plannerOnly?: boolean;
}

export type ActPlanResult =
  | { ok: true; act: number; run: ActRun; callIds: string[] }
  | { ok: false; act: number; error: string; outcome: string; callIds: string[] }
  /** Nothing to plan: it is planned already, or the reader has not come to its break. */
  | { ok: "skipped"; act: number; why: string };

const message = (e: unknown) => safeMessage(e);

/** A part as every form's planner writes it: its chapters and its choices. */
type Part = { chapters: unknown[]; actions: unknown[] };

/** The briefs a spoiler check of an act reads: those of the chapters of the act and the choices that lead into them, the earlier ones having been checked when they were planned. */
const briefsFrom =
  (from: number): BriefsOf =>
  (plan, settings) =>
    exploreStates(stripSpine(plan), settings).briefs.filter((b) => b.chapter.number >= from);

interface Candidate<O> {
  part: O;
  openings: Opening[];
  by: "showrunner" | "planner";
  outcome: string;
  steps: number;
  costUsd: number | null;
}

/**
 * Plans one act of a story (from 2) and appends it to the log. Does not hold the work's lease or the budget: the caller (service.ts) does. Never
 * throws for a plan that could not be made: it says why. A halt of the whole run (a reader's own key at its limit) is thrown.
 */
export async function planAct(db: Db, storyId: string, act: number, opts: ActPlanOptions = {}): Promise<ActPlanResult> {
  const started = performance.now();
  const callIds: string[] = [];
  const failed = (error: string, outcome: string): ActPlanResult => ({ ok: false, act, error, outcome, callIds });
  try {
    const state = await loadStory(db, storyId);
    const plan = state.plan;
    const spine = plan?.spine;
    const index = act - 1;
    if (!plan || !spine || !spine.acts[index]) return { ok: "skipped", act, why: "the story has no such act to plan" };
    if (spine.acts[index].detail) return { ok: "skipped", act, why: "the act is planned" };
    if (state.chapter < spine.acts[index - 1].to) return { ok: "skipped", act, why: "the reader has not come to the last chapter of the act before" };
    const story = await db.selectFrom("story").select(["world_id", "world_seq", "read_world_id", "read_world_ops"]).where("id", "=", storyId).executeTakeFirstOrThrow();
    const pin = Number(story.world_seq);
    const settings = state.settings!;
    const length = plan.length as LongLength;
    const entry = settings.seat ? ((await entryPointsOf(db, story.world_id, pin)).find((e) => e.id === settings.seat) ?? null) : null;
    const readerWorld = story.read_world_id ? { readerWorldId: story.read_world_id, readerWorldOps: story.read_world_ops } : {};
    const [world, casting, intentions, form] = await Promise.all([
      loadWorldMaterial(db, story.world_id, pin, { asOf: entry?.at, ...readerWorld }),
      loadCastingMaterial(db, story.world_id, pin, { asOf: entry?.at, ...readerWorld }),
      intentionsOf(db, storyId),
      longFormOf(plan.genre.id),
    ]);
    const spineSchema = (form.spinePrompt.schema as unknown as z.ZodObject<{ spine: z.ZodType }>).shape.spine;
    const read = spineSchema.safeParse(spine.form);
    const S = (read.success ? read.data : spine.form) as { parts: { from: number; to: number }[] };
    if (!Array.isArray(S?.parts)) return failed("the spine kept with the plan cannot be read", "failed");

    const current = stripSpine(plan);
    const span = spine.acts[index];
    const lastAfter = Math.min(span.to, plan.acts.length - 1);
    const planOf: NonNullable<PartCheckInput<typeof S, Part>["planOf"]> = (answer) => {
      if (!answer) return current;
      const assembled = form.assemble(S, S.parts.map((_, i) => (i === index ? answer.part : null)), casting, settings, length);
      const opening = new Map((answer.openings ?? []).map((o) => [o.action, o]));
      return {
        ...current,
        acts: current.acts.map((c) => (c.number >= span.from && c.number <= span.to ? assembled.acts[c.number - 1] : c)),
        actions: [
          ...current.actions.map((a) => (opening.has(a.key) ? { ...a, outcome: opening.get(a.key)!.outcome, place: opening.get(a.key)!.place, present: opening.get(a.key)!.present } : a)),
          ...assembled.actions.filter((a) => a.after >= span.from && a.after <= lastAfter),
        ],
      };
    };
    const bodyOf = (merged: StoryPlan, openings: Opening[]): ActBody => ({
      act,
      chapters: merged.acts.slice(span.from - 1, span.to),
      actions: merged.actions.filter((a) => a.after >= span.from && a.after <= lastAfter && !current.actions.some((x) => x.key === a.key)),
      openings,
    });
    const more: PartCheckInput<typeof S, Part>["more"] = (answer, merged) => actBodyProblems(plan, state.ledger!, bodyOf(merged, answer.openings ?? []));
    const given: PlannerInput = { world, casting, settings, length, entry };
    const unit = `story/${storyId}/act`;
    const routeProblems = defaultRouteProblems;
    const checkInput: PartCheckInput<typeof S, Part> = { form, spine: S, index, prior: [], casting, settings, length, rules: castRulesOf(given, form.pack), routeProblems, planOf, more };
    const check = (c: Candidate<Part>) => checkPart(checkInput, { part: c.part, beats: [], openings: c.openings });
    const attempt = opts.attempt ?? 1;
    const chosen = opts.choice ?? roleChoice(ACT_BREAK.role, ACT_BREAK.effort);
    const model = chosen?.model ?? null;

    let outcome = "skipped";
    let steps = 0;
    let costUsd: number | null = null;
    let candidate: Candidate<Part> | null = null;

    // The showrunner agent first, on the model named above, for the first tries; the part planner after it, or alone.
    if (!opts.plannerOnly && attempt <= ACT_AGENT_TRIES) {
      const options: ShowrunnerOptions = {
        seq: pin,
        ...readerWorld,
        reuse: attempt > 1,
        signal: opts.signal,
        choice: opts.choice,
        smallChoice: opts.smallChoice,
        trace: opts.trace,
        role: ACT_BREAK.role,
        effort: ACT_BREAK.effort,
        limits: { ...ACT_LIMITS, ...opts.limits },
        subLimits: ACT_SUB_LIMITS,
      };
      const run = await planPartWithShowrunner({ db, form, spine: S, index, outputs: [], given, casting, length, unit, options, routeProblems, act: { state, intentions, planOf, more } });
      callIds.push(...run.callIds);
      outcome = run.output || !run.error ? run.outcome : `${run.outcome}: ${run.error}`;
      steps = run.steps;
      costUsd = run.costUsd;
      if (run.outcome === "aborted") return failed(run.error ?? "aborted", "aborted");
      if (run.output) candidate = { part: run.output, openings: run.openings ?? [], by: "showrunner", outcome: run.outcome, steps: run.steps, costUsd: run.costUsd };
    }

    // The part planner stands in when the agent did not hand in a part (or on a later try): the same spine, one call, and the choices at the break keep the openings they were planned with.
    const ctx = { db, stage: STAGE, tier: "strong" as const, unit, choice: roleChoice(ACT_BREAK.role, ACT_BREAK.effort), noRetry: true, maxOutputTokens: PLAN_OUTPUT_CAP, maxInputTokens: PLAN_INPUT_CAP };
    const request = { spine: S, index, settings, world };
    const repair = async (previous: Part, problems: string[]): Promise<{ ok: true; output: Part } | { ok: false; error: string }> => {
      const r = await callStructured(ctx, form.partRepairPrompt, { ...request, previous, problems });
      callIds.push(...r.attemptIds);
      return r.ok ? { ok: true, output: r.output } : { ok: false, error: r.error };
    };
    if (!candidate) {
      const planned = await callStructured(ctx, form.partPrompt, request);
      callIds.push(...planned.attemptIds);
      if (!planned.ok) return failed(`the part planner could not plan act ${act}: ${planned.error}`, outcome);
      candidate = { part: planned.output, openings: [], by: "planner", outcome: `planner (agent: ${outcome})`, steps, costUsd };
    }

    // Every check once, and one repair by the part planner for what it finds; then the model's spoiler check on the act's briefs.
    for (let repaired = false; ; ) {
      const problems = check(candidate);
      if (!problems.length) {
        const leaks = await modelLeaks(db, planOf({ part: candidate.part, openings: candidate.openings }), settings, `${unit}/${act}`, opts.briefsOf ?? briefsFrom(span.from));
        callIds.push(...leaks.callIds);
        problems.push(...leaks.problems);
      }
      if (!problems.length) break;
      if (repaired) return failed(`act ${act} fails its checks: ${problems.slice(0, 6).join("; ")}`, candidate.outcome);
      repaired = true;
      const again = await repair(candidate.part, problems);
      if (!again.ok) return failed(`the part planner could not repair act ${act}: ${again.error}`, candidate.outcome);
      candidate = { ...candidate, part: again.output, by: "planner", outcome: `planner repaired (${candidate.outcome})` };
    }

    const run: ActRun = {
      by: candidate.by,
      role: ACT_BREAK.role,
      effort: ACT_BREAK.effort,
      model,
      outcome: candidate.outcome.slice(0, 80),
      steps: Math.min(candidate.steps, 200),
      costUsd: candidate.costUsd,
      seconds: Math.round((performance.now() - started) / 100) / 10,
      attempt,
    };
    const merged = planOf({ part: candidate.part, openings: candidate.openings });
    const body = bodyOf(merged, candidate.openings);
    try {
      await appendStoryOperations(db, storyId, [{ kind: "act.plan", act, chapters: body.chapters, actions: body.actions, openings: body.openings, run }], candidate.by);
    } catch (e) {
      // Another run planned it first: that plan stands.
      if (e instanceof StoryOperationRejected && /already planned/.test(e.message)) return { ok: "skipped", act, why: "the act is planned" };
      throw e;
    }
    return { ok: true, act, run, callIds };
  } catch (e) {
    if (e instanceof BuildHalt) throw e;
    return failed(message(e), "failed");
  }
}

/** The state a plan needs of a story to say whether an act has been planned: for a caller that holds the state already. */
export const actPlanned = (state: StoryState, act: number): boolean => Boolean(state.plan?.spine?.acts[act - 1]?.detail);

/** The genre's pack, for a caller that only has the story's plan: where a role or beat is named. */
export const packOfStory = (plan: StoryPlan) => getPack("genre", plan.genre.id, plan.genre.version);
