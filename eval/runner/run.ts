// The golden-set runner (plan/book-engine J10): runs each case of a set several times through a target (the production
// call path of one prompt or agent), grades each output with programmatic checks first and a narrow judge on another
// model after, and reports the pass rate and variance of every case. It makes paid calls, so it never starts without a
// dollar cap, and the cap is held by the same budget machinery as a build's: each call is reserved before it is sent.
import { BuildBudget, BuildHalt, type BudgetSource } from "@/src/llm/budget";
import { isOfferedModel, isProviderId, type ProviderId } from "@/src/llm/catalog";
import type { Stage } from "@/src/quality/cascade";
import { runChecks, select } from "./checks";
import type { GoldenCase, GoldenSet, Rubric } from "./golden";
import { summarizeCase, type CaseSummary, type RunRecord } from "./stats";

export interface TargetEnv {
  /** Names the run's model_call rows (and so what it cost): eval/<label>/<set>/<case>/<run>. */
  unit: string;
  signal?: AbortSignal;
}

export type TargetRun = { ok: true; output: unknown; costUsd: number } | { ok: false; error: string; costUsd: number };

/** One prompt or agent as production calls it, built over a database and a model by the caller. */
export interface Target {
  id: string;
  /** The prompt modules this target exercises as they are now, recorded with the results. */
  prompts(): { id: string; version: number }[];
  run(input: unknown, env: TargetEnv): Promise<TargetRun>;
}

export interface JudgeVerdict {
  pass: boolean;
  evidence: string;
  costUsd: number;
  /** The cascade stage that decided; absent for a single judge. */
  stage?: Stage;
  /** The cascade's strict and lenient judges disagree: for a person, neither a pass nor a fail. */
  dispute?: boolean;
}

/** What the judge reads of an output: the whole of it, or what the rubric's path selects (one value as it is, several as a list). */
const judged = (output: unknown, path?: string) => {
  if (!path) return output;
  const found = select(output, path);
  return found.length === 1 ? found[0] : found;
};

/** Grades one output against a narrow rubric. Throws on a failed call, which is a failed run, not a verdict. */
export type Judge = (rubric: Rubric, subject: { input: unknown; output: unknown }, unit: string) => Promise<JudgeVerdict>;

export type Halt = { reason: "cap" | "stopped"; message: string };

/** A dollar cap read from the command line: positive and finite, or the run is refused before anything is built. */
export function requireCap(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") throw new Error("--max-usd is required: a run of paid calls needs a dollar cap, for example --max-usd 2");
  const usd = Number(raw);
  if (!Number.isFinite(usd) || usd <= 0) throw new Error(`--max-usd must be a positive number of dollars, not "${raw}"`);
  return usd;
}

/**
 * The budget a run's calls are admitted against: what the run's own calls have cost so far, and the cap. A call is admitted while
 * spent plus what is in flight is under the cap, so the run passes the cap by at most one call's worst case and a run's worst cases
 * are not held back against it (an agent step reserves its worst case here through its run's budget).
 */
export function capBudget(capUsd: number, spent: () => Promise<number>): BuildBudget {
  const source: BudgetSource = { check: async () => ({ spentUsd: await spent(), capUsd, stopped: false }), perCall: true };
  return new BuildBudget(source);
}

export interface ModelSpec {
  provider: Exclude<ProviderId, "opencode">;
  model: string;
  effort: string | null;
}

/** "openai/gpt-6.2-sol:medium" → provider, model, effort. The model must be pinned and priced, or its cost cannot be held to the cap. */
export function parseModel(spec: string): ModelSpec {
  const [id, effort] = spec.split(":");
  const slash = id.indexOf("/");
  const provider = slash < 0 ? "" : id.slice(0, slash);
  const model = slash < 0 ? "" : id.slice(slash + 1);
  if (!isProviderId(provider) || provider === "opencode" || !model) throw new Error(`model "${spec}" is not provider/model[:effort] on openai or anthropic`);
  if (!isOfferedModel(provider, model)) throw new Error(`${model} is not pinned and priced for ${provider}, so its cost could not be held to the cap`);
  return { provider, model, effort: effort || null };
}

/**
 * The judge must be another model than the one under test, and of another family unless that is asked for: a model grading
 * its own output is no check, and one of its own family shares its blind spots.
 */
export function checkJudge(under: ModelSpec, judge: ModelSpec, opts: { allowSameFamily?: boolean } = {}) {
  if (under.provider === judge.provider && under.model === judge.model) throw new Error(`the judge must be a different model from the one under test (both are ${judge.provider}/${judge.model})`);
  if (!opts.allowSameFamily && under.provider === judge.provider) throw new Error(`the judge must be of another model family than the one under test (both are ${judge.provider}); --allow-same-family accepts a judge that shares its blind spots`);
}

const haltOf = (e: unknown): BuildHalt | null => (e instanceof BuildHalt ? e : e instanceof AggregateError ? (e.errors.map(haltOf).find(Boolean) ?? null) : null);

export interface RunInput {
  set: GoldenSet;
  cases: GoldenCase[];
  runs: number;
  targets: Record<string, Target>;
  judge?: Judge;
  /** The unit prefix of every call: eval/<label>. */
  unitPrefix: string;
  concurrency?: number;
  signal?: AbortSignal;
  onRecord?: (record: RunRecord, c: GoldenCase) => void;
}

export interface RunOutput {
  records: RunRecord[];
  cases: CaseSummary[];
  halted: Halt | null;
  prompts: { id: string; version: number }[];
}

const MESSAGE_MAX = 300;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, MESSAGE_MAX);

/**
 * Runs every case `runs` times, run by run so that a stop leaves every case with about the same number of runs. A halt
 * by the cap stops new runs; those in flight finish and count. A run whose target fails or whose output is unusable is a
 * failed run (errored); a run the cap kept from starting is not a run at all, and a run whose rubric no judge graded is
 * ungraded, not a pass.
 */
export async function runGolden(input: RunInput): Promise<RunOutput> {
  const { set, cases, runs } = input;
  const jobs = Array.from({ length: runs }, (_, run) => cases.map((c) => ({ c, run: run + 1 }))).flat();
  const records: RunRecord[] = [];
  let halted: Halt | null = null;
  let next = 0;

  const one = async ({ c, run }: (typeof jobs)[number]) => {
    const target = input.targets[c.target ?? set.target];
    if (!target) throw new Error(`no target ${c.target ?? set.target} for case ${c.id}`);
    const unit = `${input.unitPrefix}/${set.id}/${c.id}/${run}`;
    const started = performance.now();
    const base = { caseId: c.id, run };
    const done = (r: Omit<RunRecord, "caseId" | "run" | "ms">) => {
      const record: RunRecord = { ...base, ...r, ms: Math.round(performance.now() - started) };
      records.push(record);
      input.onRecord?.(record, c);
    };
    let result: TargetRun;
    try {
      result = await target.run(c.input, { unit, signal: input.signal });
    } catch (e) {
      if (haltOf(e)) throw e;
      // An input the target cannot read, a call it could not make: a failed run, whose paid calls are in the spend the cap reads.
      result = { ok: false, error: message(e), costUsd: 0 };
    }
    if (!result.ok) return done({ pass: false, errored: true, failed: [], note: result.error.slice(0, MESSAGE_MAX), costUsd: result.costUsd });
    let decidedBy: RunRecord["decidedBy"] = "code";
    const failed = runChecks(result.output, c.checks).filter((r) => !r.pass);
    let cost = result.costUsd;
    let note = failed.map((f) => `${f.id}${f.found ? `: ${f.found}` : ""}`).join("; ") || undefined;
    let errored = false;
    // The judge is paid for only where the checks leave a question open. Without one the question stays open: the run is
    // ungraded, neither a pass nor a fail, and the report says so.
    if (!failed.length && c.rubric && !input.judge) {
      return done({ pass: false, errored: false, ungraded: true, failed: [], note: "checks passed; the rubric was not graded (no judge given)", costUsd: cost });
    }
    if (!failed.length && c.rubric && input.judge) {
      try {
        const verdict = await input.judge(c.rubric, { input: c.input, output: judged(result.output, c.rubric.path) }, `${unit}/judge`);
        cost += verdict.costUsd;
        decidedBy = verdict.stage ?? "judge";
        if (verdict.dispute) return done({ pass: false, errored: false, ungraded: true, failed: [], note: `disputed, for a person: ${verdict.evidence.slice(0, MESSAGE_MAX)}`, costUsd: cost, decidedBy });
        if (!verdict.pass) {
          failed.push({ id: "judge", pass: false });
          note = `judge: ${verdict.evidence.slice(0, MESSAGE_MAX)}`;
        }
      } catch (e) {
        if (haltOf(e)) throw e;
        errored = true;
        failed.push({ id: "judge", pass: false });
        note = `judge failed: ${message(e)}`;
      }
    }
    done({ pass: !failed.length, errored, failed: failed.map((f) => f.id), note, costUsd: cost, decidedBy: errored ? undefined : failed.some((f) => f.id !== "judge") ? "code" : decidedBy });
  };

  const worker = async () => {
    for (;;) {
      if (halted || input.signal?.aborted) return;
      const job = jobs[next++];
      if (!job) return;
      try {
        await one(job);
      } catch (e) {
        const halt = haltOf(e);
        if (!halt) throw e;
        halted ??= { reason: halt.reason, message: halt.message };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(input.concurrency ?? 2, jobs.length)) }, worker));

  const summaries = cases.map((c) => summarizeCase({ id: c.id, kind: c.kind, heldOut: c.heldOut, adversarial: c.adversarial }, records));
  const prompts = [...new Map(cases.flatMap((c) => input.targets[c.target ?? set.target]?.prompts() ?? []).map((p) => [`${p.id}@${p.version}`, p])).values()];
  return { records, cases: summaries, halted, prompts };
}
