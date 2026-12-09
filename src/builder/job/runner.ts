// Runs a build job: the stages in order, the cap enforced, a failed stage tried once more at the end, every step
// resumable. One runner works a job at a time (the lease); a lost process only delays the build, and the next
// poll or run starts it again from what the stages already hold.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { BuildBudget, BuildHalt, withBudget } from "@/src/llm/budget";
import { STAGE_WORDS, type StageName } from "./names";
import { createWorldFor, STAGE_DEFS, type StageContext, type StageDef } from "./stages";
import type { JobRecord, StageRecord } from "./types";

/** A runner works a job under a lease this long, extended every beat; a runner that stops beating has died. */
export const LEASE_SECONDS = 60;
const BEAT_MS = 5_000;
const MAX_ATTEMPTS = 2;

export interface RunnerOptions {
  /** The stages to run; the builder's own when absent. */
  stages?: StageDef[];
  leaseSeconds?: number;
  log?: (message: string) => void;
}

/** What the model calls of a world have cost so far: every call a run of this world made, the build's own included. */
export async function spentOnWorld(db: Db, worldId: string): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .innerJoin("builder_run", "builder_run.id", "model_call.run_id")
    .select(sql<string>`coalesce(sum(model_call.cost_usd), 0)`.as("usd"))
    .where("builder_run.world_id", "=", worldId)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

const fresh = (): StageRecord => ({ state: "to_come", attempts: 0, seconds: 0, unread: [] });

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One sentence naming what could not be read. */
export function unreadSentence(unread: string[], twoTries = true): string {
  const shown = unread.slice(0, 3).join(", ").replace(/, ([^,]*)$/, " and $1");
  return `We couldn't read ${shown}${unread.length > 3 ? ` and ${unread.length - 3} more` : ""}${twoTries ? " after two tries" : ""}.`;
}

async function claim(db: Db, jobId: string, leaseSeconds: number) {
  return db
    .updateTable("build_job")
    .set({ status: "running", lease_until: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'` })
    .where("id", "=", jobId)
    .where("status", "in", ["queued", "running"])
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
    .returning(["id", "work_id", "world_id", "cap_usd", "progress"])
    .executeTakeFirst();
}

/**
 * Works the job until it is done, paused at the cap, failed, or stopped. Returns at once when another runner holds it.
 * Safe to call from anywhere, any number of times.
 */
export async function runJob(db: Db, jobId: string, options: RunnerOptions = {}): Promise<void> {
  const leaseSeconds = options.leaseSeconds ?? LEASE_SECONDS;
  const claimed = await claim(db, jobId, leaseSeconds);
  if (!claimed) return;
  const log = options.log ?? (() => {});
  const defs = options.stages ?? STAGE_DEFS;
  const progress: JobRecord = claimed.progress as JobRecord;
  const beat = setInterval(() => {
    void db
      .updateTable("build_job")
      .set({ lease_until: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'` })
      .where("id", "=", jobId)
      .where("status", "=", "running")
      .execute()
      .catch(() => undefined);
  }, BEAT_MS);
  beat.unref();

  try {
    const worldId = claimed.world_id ?? (await createWorld(db, jobId, claimed.work_id));
    const buildRunId = await buildRun(db, jobId, worldId);
    const budget = new BuildBudget({
      fallbackRunId: buildRunId,
      check: async () => {
        const job = await db.selectFrom("build_job").select(["cap_usd", "status"]).where("id", "=", jobId).executeTakeFirstOrThrow();
        return { spentUsd: await spentOnWorld(db, worldId), capUsd: Number(job.cap_usd), stopped: job.status === "stopped" };
      },
    });
    const keep = async (key: string, value: unknown) => {
      await db
        .updateTable("build_job")
        .set({ report: sql`report || jsonb_build_object(${key}::text, ${JSON.stringify(value)}::jsonb)` })
        .where("id", "=", jobId)
        .execute();
    };
    const ctx: StageContext = { db, worldId, jobId, log, keep };
    const save = (stage: StageName | null) =>
      db.updateTable("build_job").set({ progress: JSON.stringify(progress), stage }).where("id", "=", jobId).execute();
    const record = (name: StageName) => (progress[name] ??= fresh());
    const usable = (name: StageName) => record(name).state === "done" || record(name).state === "partial";

    const halted = await withBudget(budget, async () => {
      for (;;) {
        let ran = false;
        for (const def of defs) {
          const r = record(def.name);
          const retrying = r.state === "partial" ? def.retryUnread : r.state !== "done";
          if (!retrying || r.attempts >= MAX_ATTEMPTS || !def.needs.every(usable)) continue;
          ran = true;
          r.state = "running";
          r.startedAt = new Date().toISOString();
          await save(def.name);
          const started = performance.now();
          let halt: BuildHalt | null = null;
          try {
            const result = (await def.finished?.(ctx)) ? { unread: [] } : await def.run(ctx);
            r.unread = result.unread;
            r.state = result.unread.length ? "partial" : "done";
            delete r.error;
          } catch (e) {
            if (e instanceof BuildHalt) halt = e;
            else {
              r.state = "failed";
              r.error = e instanceof Error ? e.message : String(e);
              log(`${def.name} failed: ${r.error}`);
            }
          }
          halt ??= budget.halt;
          if (halt) {
            // Not an attempt: the stage did not get to finish. What it read is kept, and a later run reuses it.
            r.state = "to_come";
            await budget.drain();
          } else r.attempts += 1;
          r.seconds += Math.round((performance.now() - started) / 1000);
          await save(def.name);
          if (halt) return halt;
        }
        if (!ran) return null;
      }
    });

    await settle(db, jobId, progress, halted, defs, await budget.source.check());
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log(`build ${jobId} stopped on an error: ${message}`);
    await db
      .updateTable("build_job")
      .set({ status: "failed", finished_at: sql<Date>`now()`, error: "Reading stopped because of a problem on our side. Everything read so far is kept." })
      .where("id", "=", jobId)
      .where("status", "=", "running")
      .execute()
      .catch(() => undefined);
  } finally {
    clearInterval(beat);
    await db.updateTable("build_job").set({ lease_until: null }).where("id", "=", jobId).execute();
  }
}

async function createWorld(db: Db, jobId: string, workId: string): Promise<string> {
  const worldId = await createWorldFor(db, workId);
  await db.updateTable("build_job").set({ world_id: worldId }).where("id", "=", jobId).execute();
  return worldId;
}

/** The run that every call of the build with no run of its own is recorded under, so none goes unattributed. */
async function buildRun(db: Db, jobId: string, worldId: string): Promise<string> {
  const existing = await db.selectFrom("builder_run").select("id").where("world_id", "=", worldId).where("stage", "=", "build").executeTakeFirst();
  if (existing) return existing.id;
  const id = randomUUID();
  await db.insertInto("builder_run").values({ id, world_id: worldId, stage: "build", params: JSON.stringify({ jobId }) }).execute();
  return id;
}

/** Writes how the job ended. A job the author stopped stays stopped. */
async function settle(db: Db, jobId: string, progress: JobRecord, halted: BuildHalt | null, defs: StageDef[], limits: { capUsd: number }) {
  if (halted?.reason === "stopped") return;
  const ending = () => db.updateTable("build_job").where("id", "=", jobId).where("status", "=", "running");
  const finished = (name: StageName) => ["done", "partial"].includes(progress[name]?.state ?? "");
  if (halted) {
    const left = defs.filter((d) => !finished(d.name)).length;
    await ending()
      .set({ status: "paused", error: `We've reached the $${limits.capUsd.toFixed(2)} you set for this book${left ? ` with ${left} of ${defs.length} steps left` : ""}. Everything read so far is kept.` })
      .execute();
    return;
  }
  const stuck = defs.find((d) => !finished(d.name));
  if (stuck) {
    const tried = progress[stuck.name]?.state === "failed";
    const doing = lower(STAGE_WORDS[stuck.name].doing);
    await ending()
      .set({
        status: "failed",
        finished_at: sql<Date>`now()`,
        error: `${tried ? `We couldn't finish ${doing} after two tries.` : `We couldn't start ${doing}, because a step before it didn't finish.`} Everything read so far is kept.`,
      })
      .execute();
    return;
  }
  const unread = defs.flatMap((d) => progress[d.name]?.unread ?? []);
  const twoTries = defs.every((d) => !progress[d.name]?.unread.length || (progress[d.name]?.attempts ?? 0) >= MAX_ATTEMPTS);
  await ending()
    .set({ status: "done", finished_at: sql<Date>`now()`, error: unread.length ? `${unreadSentence(unread, twoTries)} Everything else is read.` : null })
    .execute();
}
