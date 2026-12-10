// A7 fallback: an agent run too long for one queue message runs a few steps, then sends itself to the queue again and the
// next message resumes it from the model-call cache (A3): the steps already done are replayed at no cost and the run goes on
// from the first unfinished one. Off until the spike (src/spike, docs/DEPLOY.md "Queue time limit (A7)") shows the queue
// consumer is cut off in under about 5 minutes; then switch CHUNK_AGENT_RUNS on and set the limits under that.
import { sql } from "kysely";
import { runAgent, type AgentResult, type AgentRun } from "@/src/agents";

export const CHUNK_AGENT_RUNS = false;

export interface ChunkLimits {
  /** Steps a message may send to the model. Replayed steps are free and do not count against it. */
  steps: number;
  /** Seconds a message may spend on the run; a step still going at the end is dropped and sent again by the next one. */
  seconds: number;
}
export const CHUNK_LIMITS: ChunkLimits = { steps: 8, seconds: 240 };
/** However the limits are set, a run is passed on this many times at most; after that it ends as it stands. */
export const MAX_CHUNKS = 40;

export type ChunkedResult<O> = AgentResult<O> & {
  /** The run was not finished: its next piece is queued, and this result is not its outcome. */
  paused: boolean;
};

interface Options {
  /** Which message of the run this is: 0 for the first, one more each time it is passed on. */
  chunk: number;
  /** Queues the run's next message (the work item with `chunk` raised to the number given). A rejection fails this message, which the queue delivers again. */
  requeue: (nextChunk: number) => Promise<void>;
  /** Defaults to CHUNK_LIMITS when CHUNK_AGENT_RUNS is on, and to no chunking when it is off. */
  limits?: ChunkLimits | false;
  /** The signal that aborts a message once its seconds are up; a clock the caller controls, for a test. */
  deadline?: (seconds: number) => AbortSignal;
}

const timeout = (seconds: number) => AbortSignal.timeout(seconds * 1000);

/** What the run's earlier messages spent, so a run's cap holds over all of them and not for each. */
async function spentSoFar(run: AgentRun<unknown> & { unit: string }): Promise<number> {
  const row = await run.db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"))
    .where("stage", "=", run.stage)
    .where("unit", "=", run.unit)
    .where(sql<boolean>`settings->>'resume' = ${run.resumeKey}`)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/**
 * Runs the agent for this message only. Message n may reach step (n + 1) × limits.steps: the earlier steps are replayed from
 * checkpoints, so each message pays for new steps alone. When it stops on its own limit rather than on an answer, a failure
 * or the run's own cap, the next message is queued and the result says `paused`. A run made with `limits` needs `unit` and
 * `resumeKey` (it resumes from checkpoints); the caller also restores what the run depends on that is not in the work item,
 * such as the reader's scope.
 */
export async function runAgentChunked<O>(run: AgentRun<O>, { chunk, requeue, limits = CHUNK_AGENT_RUNS && CHUNK_LIMITS, deadline: startDeadline = timeout }: Options): Promise<ChunkedResult<O>> {
  if (!limits || chunk >= MAX_CHUNKS) return { ...(await runAgent(run)), paused: false };
  if (!run.unit || !run.resumeKey) throw new Error("A run passed from message to message resumes from its checkpoints, which are named by its unit and resume key.");

  const ceiling = Math.min(run.maxSteps, (chunk + 1) * limits.steps);
  const deadline = startDeadline(limits.seconds);
  const maxCostUsd = run.maxCostUsd === undefined ? undefined : Math.max(0, run.maxCostUsd - (await spentSoFar({ ...run, unit: run.unit })));
  const result = await runAgent({ ...run, reuse: true, maxSteps: ceiling, maxCostUsd, signal: run.signal ? AbortSignal.any([run.signal, deadline]) : deadline });

  const outOfSteps = result.outcome === "capped" && ceiling < run.maxSteps;
  const outOfTime = result.outcome === "aborted" && deadline.aborted && !run.signal?.aborted;
  if (!outOfSteps && !outOfTime) return { ...result, paused: false };
  await requeue(chunk + 1);
  return { ...result, paused: true };
}
