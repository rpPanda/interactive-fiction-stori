// What the stages of reviewed material (situations, seeds, standings) share: a builder run with a deadline, a cap on what it
// may spend that holds before every paid attempt (and under any cap already in force), and the report the run keeps. The
// stages are offline work (scripts/material.ts): a world's reader never starts one.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { callOrReuse } from "@/src/builder/extract/common";
import { BuildHalt, currentBudget, RunBudget, withBudget } from "@/src/llm/budget";
import type { CallResult, PromptModule } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";

export interface StageLimits {
  /** The whole run's time. */
  deadlineMs: number;
  /** The most the run may spend, reserved before each attempt. */
  budgetUsd: number;
  /** Per call. */
  maxOutputTokens: number;
  maxInputTokens: number;
}

export type StoppedBy = "deadline" | "budget";

export interface StageOptions {
  worldId: string;
  /** Used for the run's calls instead of the small tier's configured models (tests, evals). */
  choice?: ModelChoice;
  /** Stored calls of these runs with exactly the same request are reused, so a rerun never pays twice. */
  reuseRunIds?: string[];
  limits?: Partial<StageLimits>;
  log?: (message: string) => void;
  /**
   * Put before every call's unit, so that the run's calls are named under whoever asked for it and counted with the rest of what
   * they spend: an eval run names its calls eval/<run>/<set>/<case>/<n>, and its cap is held against the calls under that name.
   */
  unitPrefix?: string;
}

export interface StageContext {
  runId: string;
  signal: AbortSignal;
  /** One structured call by the small model, within the run's limits; the unit names it in the run's calls. */
  call: <I, O>(prompt: PromptModule<I, O>, input: I, unit: string) => Promise<CallResult<O> & { reused?: boolean }>;
}

/** Runs `work` as a builder run named `stage`. The report is what `work` returns with what the run cost and whether a limit stopped it. */
export async function runStage<R extends object>(
  db: Db,
  stage: string,
  options: StageOptions,
  defaults: StageLimits,
  prompts: { id: string; version: number }[],
  work: (ctx: StageContext) => Promise<R>,
): Promise<{ runId: string; report: R & { calls: number; costUsd: number; stoppedBy: StoppedBy | null; wallSeconds: number } }> {
  const limits = { ...defaults, ...options.limits };
  const runId = randomUUID();
  const started = performance.now();
  await db
    .insertInto("builder_run")
    .values({ id: runId, world_id: options.worldId, stage, params: JSON.stringify({ limits, prompts: prompts.flatMap((p) => [p.id, p.version]) }) })
    .execute();
  const deadline = AbortSignal.timeout(limits.deadlineMs);
  // Reserved against this run's own cap first, then against whatever cap is in force above it.
  const budget = new RunBudget(limits.budgetUsd, currentBudget());
  let calls = 0;
  const call: StageContext["call"] = async (prompt, input, unit) => {
    calls += 1;
    try {
      return await callOrReuse({ db, stage, tier: "small", runId, unit: options.unitPrefix ? `${options.unitPrefix}/${unit}` : unit, choice: options.choice, maxOutputTokens: limits.maxOutputTokens, maxInputTokens: limits.maxInputTokens, signal: deadline }, prompt, input, options.reuseRunIds ?? []);
    } catch (e) {
      // The run's own cap ends the calls, not the run: what the earlier calls found is still kept. Any other halt is the caller's.
      if (e instanceof BuildHalt && e === budget.halt) return { ok: false, error: e.message, callId: "", attemptIds: [] };
      throw e;
    }
  };
  const result = await withBudget(budget, () => work({ runId, signal: deadline, call }));
  const stoppedBy: StoppedBy | null = budget.halt ? "budget" : deadline.aborted ? "deadline" : null;
  const spent = await db.selectFrom("model_call").select((eb) => eb.fn.sum<string>("cost_usd").as("usd")).where("run_id", "=", runId).executeTakeFirst();
  const report = { ...result, calls, costUsd: Number(Number(spent?.usd ?? 0).toFixed(6)), stoppedBy, wallSeconds: Math.round((performance.now() - started) / 1000) };
  await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
  return { runId, report };
}
