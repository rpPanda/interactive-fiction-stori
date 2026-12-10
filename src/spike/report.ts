// A7 spike: what the heartbeats of the queue job say about the consumer's wall-clock limit (npm run spike:report).
export interface BeatRow {
  run_id: string;
  attempt: string;
  step: number;
  beat_at: Date;
  requested_ms: number;
  step_ms: number;
  done: boolean;
}

export interface AttemptSummary {
  attempt: string;
  beats: number;
  startedAt: Date;
  lastBeatAt: Date;
  /** From the first heartbeat to the last, by the database's clock. */
  heldMs: number;
  lastStep: number;
  /** The job ended on its own; otherwise the consumer was cut off after the last heartbeat. */
  finished: boolean;
}

export interface RunSummary {
  runId: string;
  requestedMs: number;
  stepMs: number;
  attempts: AttemptSummary[];
}

/** One summary per run, the run that began last first; a run's attempts are in the order they began. */
export function summarize(rows: BeatRow[]): RunSummary[] {
  const runs = new Map<string, Map<string, BeatRow[]>>();
  for (const row of rows) {
    const attempts = runs.get(row.run_id) ?? new Map<string, BeatRow[]>();
    attempts.set(row.attempt, [...(attempts.get(row.attempt) ?? []), row]);
    runs.set(row.run_id, attempts);
  }
  const summaries = [...runs].map(([runId, attempts]): RunSummary => {
    const list = [...attempts].map(([attempt, beats]): AttemptSummary => {
      const times = beats.map((b) => b.beat_at.getTime());
      const startedAt = new Date(Math.min(...times));
      const lastBeatAt = new Date(Math.max(...times));
      return {
        attempt,
        beats: beats.length,
        startedAt,
        lastBeatAt,
        heldMs: lastBeatAt.getTime() - startedAt.getTime(),
        lastStep: Math.max(...beats.map((b) => b.step)),
        finished: beats.some((b) => b.done),
      };
    });
    list.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    const first = rows.find((r) => r.run_id === runId)!;
    return { runId, requestedMs: first.requested_ms, stepMs: first.step_ms, attempts: list };
  });
  return summaries.sort((a, b) => b.attempts[0].startedAt.getTime() - a.attempts[0].startedAt.getTime());
}

const minutes = (ms: number) => `${(ms / 60_000).toFixed(1)} min`;

/** The run in plain lines: what was asked, what each attempt reached, and what that says about the limit. */
export function describeRun(run: RunSummary): string[] {
  const lines = [`run ${run.runId}: asked for ${minutes(run.requestedMs)}, a heartbeat every ${run.stepMs / 1000} s`];
  for (const a of run.attempts) {
    const reached = `${a.beats} heartbeats from ${a.startedAt.toISOString()} to ${a.lastBeatAt.toISOString()}, held ${minutes(a.heldMs)}`;
    lines.push(
      a.finished
        ? `  attempt ${a.attempt}: ${reached}; it ended on its own, so the limit is at least ${minutes(a.heldMs)}`
        : `  attempt ${a.attempt}: ${reached}; it stopped without finishing: cut off after ${minutes(a.heldMs)} to ${minutes(a.heldMs + run.stepMs)} (or still running)`,
    );
  }
  return lines;
}
