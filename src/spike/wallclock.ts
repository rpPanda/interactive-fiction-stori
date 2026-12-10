// A7 spike: a piece of queue work that only waits, and writes a heartbeat row at each step, so that after a deploy the rows show
// how long a queue consumer may run (wrangler.jsonc sets cpu_ms only; waiting costs none). Started by app/internal/spike/route.ts,
// by the owner alone. Steps in docs/DEPLOY.md, "Queue time limit (A7)".
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/src/db";
import { safeMessage } from "@/src/llm/redact";

export const SPIKE_KIND = "spike.wallclock";
/** Queue consumers are documented to run up to 15 minutes of wall-clock time; the spike asks for no more than that. */
export const SPIKE_MAX_MINUTES = 15;
export const SPIKE_STEP_SECONDS = 30;

export const SpikeWork = z.object({
  kind: z.literal(SPIKE_KIND),
  runId: z.uuid(),
  minutes: z.number().min(0.1).max(SPIKE_MAX_MINUTES),
  /** How long between heartbeats; SPIKE_STEP_SECONDS when absent. */
  stepSeconds: z.number().int().min(1).max(120).optional(),
});
export type SpikeWork = z.infer<typeof SpikeWork>;

export interface Beat {
  runId: string;
  /** One run of the job: a redelivery after a cut-off is another attempt of the same run. */
  attempt: string;
  step: number;
  requestedMs: number;
  stepMs: number;
  /** The job ended on its own: it was not cut off. */
  done: boolean;
}
export type RecordBeat = (beat: Beat) => Promise<void>;

/** Heartbeats into queue_spike_beat; the row's time is the database's, not the Worker's clock. */
export const beatsInto =
  (db: Db): RecordBeat =>
  async (beat) => {
    await db
      .insertInto("queue_spike_beat")
      .values({ run_id: beat.runId, attempt: beat.attempt, step: beat.step, requested_ms: beat.requestedMs, step_ms: beat.stepMs, done: beat.done })
      .execute();
  };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Waits `minutes` in steps of `stepSeconds`, with a heartbeat at the start and after each step; the last one says `done`.
 * A heartbeat that cannot be written is logged and the wait goes on: the rows already there still show how far it got.
 */
export async function runWallclockSpike(work: SpikeWork, record: RecordBeat, wait: (ms: number) => Promise<void> = sleep): Promise<{ attempt: string; steps: number }> {
  const stepMs = (work.stepSeconds ?? SPIKE_STEP_SECONDS) * 1000;
  const requestedMs = Math.round(work.minutes * 60_000);
  const steps = Math.ceil(requestedMs / stepMs);
  const attempt = randomUUID();
  const beat = (step: number, done: boolean) =>
    record({ runId: work.runId, attempt, step, requestedMs, stepMs, done }).catch((e: unknown) => console.error(`spike ${work.runId} step ${step}: heartbeat not written`, safeMessage(e)));

  await beat(0, false);
  for (let step = 1; step <= steps; step++) {
    await wait(Math.min(stepMs, requestedMs - (step - 1) * stepMs));
    await beat(step, step === steps);
  }
  return { attempt, steps };
}
