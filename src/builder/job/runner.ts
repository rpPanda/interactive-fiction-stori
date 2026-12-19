// Runs a build job: the stages in order, the cap enforced, a failed stage tried once more at the end, every step
// resumable. One runner works a job at a time (the lease); a lost process only delays the build, and the next
// poll or run starts it again from what the stages already hold.
import { randomUUID } from "node:crypto";
import { sql, type UpdateQueryBuilder, type UpdateResult, type Updateable } from "kysely";
import type { Db } from "@/src/db";
import type { BuildJob, DB } from "@/src/db/types";
import { readerFlags } from "@/src/identity/reader";
import { payerFor } from "@/src/keys/run";
import { BUILD_MAX_OUTPUT_TOKENS, BuildBudget, BuildHalt, reserveFor, withBudget } from "@/src/llm/budget";
import { siteModelFor } from "@/src/llm/providers";
import { safeMessage } from "@/src/llm/redact";
import { currentKeyScope } from "@/src/llm/scope";
import { limitFromEnv, reservedSpend, siteSpend } from "@/src/llm/spend";
import { estimateBuild } from "./estimate";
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

/**
 * Takes the job if nothing holds it. The claim writes a new token into the job, and every later write of the runner
 * names it: a runner that was replaced (its lease ran out and another took the job) finds its writes refused and stops.
 */
async function claim(db: Db, jobId: string, leaseSeconds: number, token: string) {
  return db
    .updateTable("build_job")
    .set({
      status: "running",
      lease_until: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'`,
      report: sql`report || jsonb_build_object('leaseToken', ${token}::text)`,
    })
    .where("id", "=", jobId)
    .where("status", "in", ["queued", "running"])
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
    .returning(["id", "work_id", "world_id", "cap_usd", "progress", "key_owner", "reader_id"])
    .executeTakeFirst();
}

const KEY_GONE = "Your own key was removed or can no longer be read. Add it again in Settings to carry on.";
const SITE_NOT_OPEN = "Building on the site's keys is not open to this account. Add your own key in Settings to carry on.";
const NOT_AUTHOR = "Building a world is for authors, and this account is no longer one.";
/** What a call the build makes holds back until it ends: its output ceiling priced on the site's small model, for a request of 40,000 bytes (about one 6,000-word unit). */
const CALL_HOLD_USD = reserveFor(siteModelFor("small"), 40_000, BUILD_MAX_OUTPUT_TOKENS) ?? 0;
/** The most calls held at once (the facts step runs two for each of six units), plus the next one. */
const ROOM_USD = (12 + 1) * CALL_HOLD_USD;
const roomFor = (expectedUsd: number) => Math.ceil(Number(((expectedUsd + ROOM_USD) * 10).toFixed(6))) / 10;
const money = (n: number) => (n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

/** The runner's lease was taken over: nothing more of this runner may be written. */
class LeaseLost extends Error {}

/**
 * Works the job until it is done, paused at the cap, failed, or stopped. Returns at once when another runner holds it.
 * Safe to call from anywhere, any number of times.
 */
export async function runJob(db: Db, jobId: string, options: RunnerOptions = {}): Promise<void> {
  const leaseSeconds = options.leaseSeconds ?? LEASE_SECONDS;
  const token = randomUUID();
  const claimed = await claim(db, jobId, leaseSeconds, token);
  if (!claimed) return;
  const log = options.log ?? (() => {});
  const defs = options.stages ?? STAGE_DEFS;
  const progress: JobRecord = claimed.progress as JobRecord;
  const mine = sql<boolean>`report ->> 'leaseToken' = ${token}`;
  const owned = () => db.updateTable("build_job").where("id", "=", jobId).where(mine);
  /** A write of this runner's: refused, and the runner stopped, once another holds the lease. */
  const write = async (values: Updateable<BuildJob>) => {
    const done = await owned().set(values).executeTakeFirst();
    if (!done.numUpdatedRows) throw new LeaseLost();
  };
  const beat = setInterval(() => {
    void owned()
      .set({ lease_until: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'` })
      .where("status", "=", "running")
      .execute()
      .catch(() => undefined);
  }, BEAT_MS);
  beat.unref();

  try {
    // Who pays was fixed when the job was started (key_owner; null is the site) and is never switched here: a key that
    // is gone or cannot be read, or a site build the account is no longer allowed, pauses the job instead.
    const payer = await payerFor(db, claimed.key_owner, { cap: false, readerId: claimed.reader_id });
    const who = claimed.reader_id ? await readerFlags(db, claimed.reader_id) : null;
    const refusal = who && !who.isAuthor
      ? NOT_AUTHOR
      : claimed.key_owner
        ? payer.readerPaid ? null : KEY_GONE
        : who && !who.canBuildOnSiteKeys ? SITE_NOT_OPEN : null;
    if (refusal) {
      await owned().set({ status: "paused", error: refusal }).where("status", "=", "running").execute();
      return;
    }
    const worldId = claimed.world_id ?? (await createWorld(write, db, claimed.work_id));
    const buildRunId = await buildRun(db, jobId, worldId);
    let heldByMonth = false;
    const budget = new BuildBudget({
      fallbackRunId: buildRunId,
      check: async () => {
        const job = await db
          .selectFrom("build_job")
          .select(["cap_usd", "status", sql<string | null>`report ->> 'leaseToken'`.as("token")])
          .where("id", "=", jobId)
          .executeTakeFirstOrThrow();
        // A runner that lost the job is told to stop the way one the author stopped is.
        const spentUsd = await spentOnWorld(db, worldId);
        const stopped = job.status === "stopped" || job.token !== token;
        // On the site's keys a build is also held to what is left of the month.
        const monthly = payer.readerPaid ? null : limitFromEnv("STORY_MONTHLY_USD");
        const capUsd = monthly === null ? Number(job.cap_usd) : Math.min(Number(job.cap_usd), spentUsd + (monthly - (await siteSpend(db, "month")) - (await reservedSpend(db))));
        heldByMonth = capUsd < Number(job.cap_usd);
        return { spentUsd, capUsd, stopped };
      },
    });
    const keep = async (key: string, value: unknown) => {
      const done = await owned().set({ report: sql`report || jsonb_build_object(${key}::text, ${JSON.stringify(value)}::jsonb)` }).executeTakeFirst();
      if (!done.numUpdatedRows) throw new LeaseLost();
    };
    const ctx: StageContext = { db, worldId, jobId, log, keep };
    const save = (stage: StageName | null) => write({ progress: JSON.stringify(progress), stage });
    const record = (name: StageName) => (progress[name] ??= fresh());
    const usable = (name: StageName) => record(name).state === "done" || record(name).state === "partial";

    const halted = await payer.run(() => withBudget(budget, async () => {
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
            const result = await def.run(ctx);
            r.unread = result.unread;
            r.state = result.unread.length ? "partial" : "done";
            delete r.error;
            // Records added to a stage the stages after it already read: they read again.
            if (result.changed) for (const later of dependents(defs, def.name)) if (progress[later]) Object.assign(progress[later], { state: "to_come", attempts: 0, unread: [] });
          } catch (e) {
            if (e instanceof LeaseLost) throw e;
            if (e instanceof BuildHalt) halt = e;
            else {
              r.state = "failed";
              r.error = safeMessage(e, currentKeyScope()?.apiKey);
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
    }));

    await settle(owned, progress, halted, defs, { ...(await budget.source.check()), heldByMonth, expectedUsd: halted?.reason === "cap" ? await bookUsd(db, claimed.work_id) : 0 });
  } catch (e) {
    if (e instanceof LeaseLost) {
      log(`build ${jobId}: another runner took the job over; this one stopped`);
      return;
    }
    const message = safeMessage(e);
    log(`build ${jobId} stopped on an error: ${message}`);
    await owned()
      .set({ status: "failed", finished_at: sql<Date>`now()`, error: "Reading stopped because of a problem on our side. Everything read so far is kept." })
      .where("status", "=", "running")
      .execute()
      .catch(() => undefined);
  } finally {
    clearInterval(beat);
    await owned().set({ lease_until: null }).execute().catch(() => undefined);
  }
}

/** The stages that read what `name` makes, directly or through others. */
function dependents(defs: StageDef[], name: StageName): StageName[] {
  const out = new Set<StageName>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const d of defs) {
      if (!out.has(d.name) && d.needs.some((n) => n === name || out.has(n))) {
        out.add(d.name);
        grew = true;
      }
    }
  }
  return [...out];
}

async function createWorld(write: (values: Updateable<BuildJob>) => Promise<void>, db: Db, workId: string): Promise<string> {
  const worldId = await createWorldFor(db, workId);
  await write({ world_id: worldId });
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

type Owned = () => UpdateQueryBuilder<DB, "build_job", "build_job", UpdateResult>;

/** The book's estimated cost, from its length: the figure the start page shows. */
async function bookUsd(db: Db, workId: string): Promise<number> {
  const work = await db.selectFrom("work").select("report").where("id", "=", workId).executeTakeFirstOrThrow();
  return estimateBuild((work.report as { paragraphWords?: number }).paragraphWords ?? 0).usd;
}

/** Writes how the job ended. A job the author stopped stays stopped, and a runner that lost the job writes nothing. */
async function settle(owned: Owned, progress: JobRecord, halted: BuildHalt | null, defs: StageDef[], limits: { capUsd: number; spentUsd: number; heldByMonth: boolean; expectedUsd: number }) {
  if (halted?.reason === "stopped") return;
  const ending = () => owned().where("status", "=", "running");
  const finished = (name: StageName) => ["done", "partial"].includes(progress[name]?.state ?? "");
  if (halted) {
    const why = limits.heldByMonth
      ? "The site's monthly budget is spent."
      : `Paused with ${money(limits.spentUsd)} spent of the ${money(limits.capUsd)} you set for this book. The build holds back about ${money(CALL_HOLD_USD)} for each call it has running, so it stops before the spend reaches the limit, with no room to start the next calls. A limit of about ${money(roomFor(limits.expectedUsd))} would leave room for those calls, as a rough guide and not a promise.`;
    await ending().set({ status: "paused", error: `${why} Everything read so far is kept.` }).execute();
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
