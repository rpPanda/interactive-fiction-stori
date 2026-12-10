// An act planned at an act break (plan/book-engine/e-director-and-longer-books.md, E5). A story planned act by act holds its first act in detail; when
// the reader chooses their way into the last chapter of an act, this plans the next one while they read: the showrunner agent (index.ts), on the model
// named here, reads the story as it has been played (the reader's path, the threads' ledger, what the chapters recorded), the world at the story's pin
// with the reader's own world on top, and the author's intentions (as data); it proposes the act, code checks it (the part rules, the walk of every route
// through the act, the spoiler checks, the ledger's rules, the determinant check, one opening for each choice at the break), and submit keeps it. The
// act then enters the log as an `act.plan` operation, and the story writes the opening of every choice at the break ahead.
//
// Contract: input the story's log (state), its pinned world, the spine kept with the plan, the author's intentions; output an `act.plan` operation;
// latency about three to four minutes, from the reader's entering the last chapter: the agent has 12 steps, 200 seconds and $0.30, then the part planner
// (one call, one repair) stands in, so the opening lands in time; the whole try (agent, part planner, repair, spoiler checks) has ACT_DEADLINE_SECONDS, which ends before the
// work item's lease can (the lease is renewed only inside the deadline), and its signal is in every call; the plan is appended only while the work row is still the try's (fenced by its token), and the row is finished in the same transaction; failure impact: the story waits at the break (the page says so), tries again up to
// ACT_TRIES, the later ones with the part planner alone, and is failed for the reader to see after that. Injection exposure: as the showrunner's
// (index.ts), plus the author's intentions, which are data in a tag, scanned (intentions.ts), never able to change what code checks.
import { z } from "zod";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { roleChoice } from "@/src/llm/providers";
import { safeMessage } from "@/src/llm/redact";
import { BuildHalt } from "@/src/llm/budget";
import { intentionsOf } from "../intentions";
import { entryPointsOf, loadCastingMaterial } from "../casting";
import { exploreStates, remainingProblems, stripSpine } from "../headless";
import { modelLeaks, type BriefsOf } from "../leaks";
import type { StoryPlan } from "../plan";
import { actBodyProblems, type ActBody, type ActRun, type Opening } from "../plan-acts";
import { PLAN_INPUT_CAP, PLAN_OUTPUT_CAP, castRulesOf, type PlannerInput } from "../planner";
import { defaultRouteProblems, longFormOf, type LongLength } from "../planner-long";
import { StoryOperationRejected } from "../state";
import { appendStoryOperations, loadStory } from "../store";
import { loadWorldMaterial } from "../world";
import { checkPart, type PartCheckInput } from "./checks";
import { planPartWithShowrunner, type ShowrunnerOptions } from "./index";
import type { ToolTrace } from "./tools";
import { ACT_AGENT_TRIES, ACT_DEADLINE_SECONDS, LeaseLost, finishAct } from "./work";

/**
 * The model an act at a break is planned with, in one place: the strong role at high effort (on the site, gpt-6.1-terra); its sub-agents stay on the
 * small role (the research and continuity agents, luna). Changing it here changes it for every act plan, and each run records what it asked for.
 */
export const ACT_BREAK = { role: "strong", effort: "high" } as const;

/**
 * What a run of an act at a break may take, sub-agents included, while the reader reads (then the part planner stands in). The steps are the part showrunner's (index.ts
 * SHOWRUNNER_LIMITS, measured on the same model and effort): 5 seconds a step that chooses tools, 83 (at most 110) the step that drafts the whole act, 29 the one that hands it
 * in, and a research question and the continuity read about 30 to 60 seconds each on the small model (estimated from the casting agent's steps: no sub-agent ran in the first paid run). One draft with both sub-agents is about 200 seconds, 250 at the 90th
 * percentile; a draft that code sends back adds 85 or more. So the run has 200 seconds and a step 150 (a draft's longest, 110, and a third). At 200 seconds a draft with both sub-agents often ends before it is handed in, and the part planner stands in. Its cost is 12 steps at the dearest
 * of each kind (3 drafts, 2 hand-ins, 7 reads), $0.22, and the sub-agents' calls: $0.30 holds it. A run that was admitted last may pass the cap by one step.
 */
export const ACT_LIMITS = { maxSteps: 12, maxCostUsd: 0.3, totalTimeoutMs: 200_000, stepTimeoutMs: 150_000 };
/** The sub-agents' own limits at a break (small model, measured in subagents.ts): a research question or a continuity read has about six steps of 12 seconds, and a step 45 seconds. */
export const ACT_SUB_LIMITS = { maxSteps: 6, maxCostUsd: 0.05, totalTimeoutMs: 75_000, stepTimeoutMs: 45_000, maxOutputTokens: 12_000 };

/** The part planner's request: the spine kept with the plan and the act, as planPart reads them. */
const STAGE = "story-plan";

export interface ActPlanOptions {
  signal?: AbortSignal;
  /** Named models instead of the roles' (tests). */
  choice?: ModelChoice;
  smallChoice?: ModelChoice;
  /** The try this is, from 1: the first runs the agent, the later ones the part planner alone. */
  attempt?: number;
  trace?: ToolTrace[];
  limits?: Partial<typeof ACT_LIMITS>;
  /** Where the spoiler check's briefs come from (tests); the states of the plan so far by default. */
  briefsOf?: BriefsOf;
  /** Plan with the part planner alone, whatever the try. */
  plannerOnly?: boolean;
  /**
   * The try's hold on the act (work.ts claimAct): the token that is its alone. The act's plan is appended only while the row is still the holder's (the check is in the append's own
   * transaction, under the row's lock), so a run whose lease ran out and whose act another run took can never write it. Absent for a plan made outside the work item (tests, scripts).
   */
  lease?: { token: string };
  /** The whole try's time, in milliseconds: the agent, the part planner that stands in for it, its repair and the spoiler checks. Every call takes the signal it fires. ACT_DEADLINE_SECONDS by default. */
  deadlineMs?: number;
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
  // One deadline for the whole try, which ends before the lease the work item holds it under (the lease is renewed only inside the deadline, so it lasts at least as long); every call below is given this signal (and the caller's, which stops the try when its lease is lost).
  const deadline = AbortSignal.timeout(opts.deadlineMs ?? ACT_DEADLINE_SECONDS * 1000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, deadline]) : deadline;
  const stopped = (): ActPlanResult | null => (signal.aborted ? failed(deadline.aborted ? `the try ran past its ${Math.round((opts.deadlineMs ?? ACT_DEADLINE_SECONDS * 1000) / 1000)} seconds` : "the try was stopped", deadline.aborted ? "timed_out" : "aborted") : null);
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
      longFormOf(plan.genre.id, plan.genre.version),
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
    // The ledger's and the openings' rules, and, for an act that is not the last, a Monte Carlo over the acts to come (E5): the plan so far must leave them enough to find.
    const later = form.spans(S).slice(index + 1).flatMap((x) => x.findsClues);
    const more: PartCheckInput<typeof S, Part>["more"] = (answer, merged) => [
      ...actBodyProblems(plan, state.ledger!, bodyOf(merged, answer.openings ?? [])),
      ...(index < S.parts.length - 1 ? remainingProblems(merged, settings, later) : []),
    ];
    const given: PlannerInput = { world, casting, settings, length, entry };
    // Every call of the try, the agent's and its sub-agents', the part planner's and its repair, the spoiler check, is under this act's own unit, so what an act break costs is what the units under it sum to (src/quality/gates.ts).
    const unit = `story/${storyId}/act/${act}`;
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
        signal,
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
    const ctx = { db, stage: STAGE, tier: "strong" as const, unit, choice: roleChoice(ACT_BREAK.role, ACT_BREAK.effort), noRetry: true, maxOutputTokens: PLAN_OUTPUT_CAP, maxInputTokens: PLAN_INPUT_CAP, signal };
    const request = { spine: S, index, settings, world };
    const repair = async (previous: Part, problems: string[]): Promise<{ ok: true; output: Part } | { ok: false; error: string }> => {
      if (signal.aborted) return { ok: false, error: "the try's time is over" };
      const r = await callStructured(ctx, form.partRepairPrompt, { ...request, previous, problems });
      callIds.push(...r.attemptIds);
      return r.ok ? { ok: true, output: r.output } : { ok: false, error: r.error };
    };
    if (!candidate) {
      const over = stopped();
      if (over) return over;
      const planned = await callStructured(ctx, form.partPrompt, request);
      callIds.push(...planned.attemptIds);
      if (!planned.ok) return stopped() ?? failed(`the part planner could not plan act ${act}: ${planned.error}`, outcome);
      candidate = { part: planned.output, openings: [], by: "planner", outcome: `planner (agent: ${outcome})`, steps, costUsd };
    }

    // Every check once, and one repair by the part planner for what it finds; then the model's spoiler check on the act's briefs.
    for (let repaired = false; ; ) {
      const problems = check(candidate);
      const over = stopped();
      if (over) return over;
      if (!problems.length) {
        const leaks = await modelLeaks(db, planOf({ part: candidate.part, openings: candidate.openings }), settings, `${unit}/leaks`, opts.briefsOf ?? briefsFrom(span.from), signal);
        callIds.push(...leaks.callIds);
        // A check that was stopped found nothing: the try is over, which is not a leak.
        const late = stopped();
        if (late) return late;
        problems.push(...leaks.problems);
      }
      if (!problems.length) break;
      if (repaired) return failed(`act ${act} fails its checks: ${problems.slice(0, 6).join("; ")}`, candidate.outcome);
      repaired = true;
      const again = await repair(candidate.part, problems);
      if (!again.ok) return stopped() ?? failed(`the part planner could not repair act ${act}: ${again.error}`, candidate.outcome);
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
    const over = stopped();
    if (over) return over;
    const merged = planOf({ part: candidate.part, openings: candidate.openings });
    const body = bodyOf(merged, candidate.openings);
    try {
      // Appended only while the act is still this run's, and the work row is finished in the same transaction (work.ts finishAct, which is fenced by the token and takes the row's lock):
      // a run that was taken over cannot write, and the plan and its row are there together or not at all, so no crash leaves a planned act whose row says it is not. An act is planned once
      // whoever writes: the reducer refuses a second act.plan, which rolls the row's finish back with it.
      await appendStoryOperations(db, storyId, [{ kind: "act.plan", act, chapters: body.chapters, actions: body.actions, openings: body.openings, run }], candidate.by, async (trx) => {
        if (opts.lease && !(await finishAct(trx, storyId, act, opts.lease.token, run))) throw new LeaseLost(`act ${act} is no longer this run's to plan`);
      });
    } catch (e) {
      // Another run planned it first: that plan stands. A run whose act another has taken stops here, and writes nothing.
      if (e instanceof LeaseLost) return { ok: "skipped", act, why: "the act's lease is another run's" };
      if (e instanceof StoryOperationRejected && /already planned/.test(e.message)) return { ok: "skipped", act, why: "the act is planned" };
      throw e;
    }
    return { ok: true, act, run, callIds };
  } catch (e) {
    if (e instanceof BuildHalt) throw e;
    return failed(message(e), "failed");
  }
}
