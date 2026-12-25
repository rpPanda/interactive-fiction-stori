// Runs a build job: the stages in order, the cap enforced, a failed stage tried once more at the end, every step
// resumable. One runner works a job at a time (the lease); a lost process only delays the build, and the next
// poll or run starts it again from what the stages already hold.
import { randomUUID } from "node:crypto";
import { sql, type UpdateQueryBuilder, type UpdateResult, type Updateable } from "kysely";
import type { Db } from "@/src/db";
import type { BuildJob, DB } from "@/src/db/types";
import { readerFlags } from "@/src/identity/reader";
import { payerFor, type Payer } from "@/src/keys/run";
import { BuildBudget, BuildHalt, withBudget } from "@/src/llm/budget";
import { safeMessage } from "@/src/llm/redact";
import { currentKeyScope } from "@/src/llm/scope";
import { limitFromEnv, reservedSpend, siteSpend } from "@/src/llm/spend";
import { STAGE_WORDS, type StageName } from "./names";
import { createWorldFor, type Fence, STAGE_DEFS, type StageContext, type StageDef } from "./stages";
import type { JobRecord, StageRecord } from "./types";

/** A runner works a job under a lease this long, extended every beat; a runner that stops beating has died. */
export const LEASE_SECONDS = 60;
const BEAT_MS = 5_000;
const MAX_ATTEMPTS = 2;
/** Cloudflare cuts a queue consumer off at 15 minutes (docs/DEPLOY.md, "Queue time limit"). No stage starts after this many seconds of a run, leaving the rest for the stage running. */
export const YIELD_AFTER_SECONDS = 600;
/** Unexpected errors in a row that fail a job. Each one before that leaves the job queued for another run. */
export const MAX_ERRORS_IN_A_ROW = 3;

export interface RunnerOptions {
  /** The stages to run; the builder's own when absent. */
  stages?: StageDef[];
  leaseSeconds?: number;
  log?: (message: string) => void;
  /** Seconds into the run after which no further stage starts. */
  yieldAfterSeconds?: number;
  /** Milliseconds on the clock the run measures its stages by; a fake one in a test. */
  now?: () => number;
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

/** Who may run the build now, and whose key pays for it. `refusal` is why it may not, in the author's words. */
export async function refusalFor(db: Db, job: { key_owner: string | null; reader_id: string | null }): Promise<{ payer: Payer; refusal: string | null }> {
  const payer = await payerFor(db, job.key_owner, { cap: false, readerId: job.reader_id });
  const who = job.reader_id ? await readerFlags(db, job.reader_id) : null;
  const refusal = who && !who.isAuthor
    ? NOT_AUTHOR
    : job.key_owner
      ? payer.readerPaid ? null : KEY_GONE
      : who && !who.canBuildOnSiteKeys ? SITE_NOT_OPEN : null;
  return { payer, refusal };
}

/** What the build may still spend: its cap, held on the site's keys to what is left of the month. */
export async function spendLimit(db: Db, worldId: string | null, capUsd: number, readerPaid: boolean) {
  const spentUsd = worldId ? await spentOnWorld(db, worldId) : 0;
  const monthly = readerPaid ? null : limitFromEnv("STORY_MONTHLY_USD");
  const held = monthly === null ? capUsd : Math.min(capUsd, spentUsd + (monthly - (await siteSpend(db, "month")) - (await reservedSpend(db))));
  return { spentUsd, capUsd: held, heldByMonth: held < capUsd };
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
const money = (n: number) => (n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

/** The runner's lease was taken over: nothing more of this runner may be written. */
export class LeaseLost extends Error {}

/**
 * Works the job until it is done, paused at the cap, failed, stopped, or queued again at its time allowance. Returns at once
 * when another runner holds it. Safe to call from anywhere, any number of times. A run that throws (an unexpected error) leaves
 * the job queued, counted in its report, until the count reaches MAX_ERRORS_IN_A_ROW and it fails.
 */
export async function runJob(db: Db, jobId: string, options: RunnerOptions = {}): Promise<void> {
  const leaseSeconds = options.leaseSeconds ?? LEASE_SECONDS;
  const now = options.now ?? (() => performance.now());
  const yieldAt = now() + (options.yieldAfterSeconds ?? YIELD_AFTER_SECONDS) * 1000;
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
  /** Checked inside a stage's committing transaction. The job's row stays share-locked until it ends, so a takeover waits for it. */
  const fence: Fence = async (trx) => {
    const held = await trx.selectFrom("build_job").select("id").where("id", "=", jobId).where(mine).forShare().executeTakeFirst();
    if (!held) throw new LeaseLost();
  };
  const beat = setInterval(() => {
    void owned()
      .set({ lease_until: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'` })
      .where("status", "=", "running")
      .execute()
      .catch(() => undefined);
  }, BEAT_MS);
  beat.unref();
  let errored = false;

  try {
    // Who pays was fixed when the job was started (key_owner; null is the site) and is never switched here: a key that
    // is gone or cannot be read, or a site build the account is no longer allowed, pauses the job instead.
    const { payer, refusal } = await refusalFor(db, claimed);
    if (refusal) {
      await owned().set({ status: "paused", error: refusal }).where("status", "=", "running").execute();
      return;
    }
    // The world and the run are made only while this runner holds the job, in the transaction that records them.
    const worldId = claimed.world_id ?? (await createWorldFor(db, claimed.work_id, async (trx, id) => {
      const done = await trx.updateTable("build_job").set({ world_id: id }).where("id", "=", jobId).where(mine).executeTakeFirst();
      if (!done.numUpdatedRows) throw new LeaseLost();
    }));
    const buildRunId = await buildRun(db, jobId, token, worldId);
    let heldByMonth = false;
    const budget = new BuildBudget({
      fallbackRunId: buildRunId,
      check: async () => {
        const job = await db
          .selectFrom("build_job")
          .select(["cap_usd", "status", sql<string | null>`report ->> 'leaseToken'`.as("token")])
          .where("id", "=", jobId)
          .executeTakeFirstOrThrow();
        const limit = await spendLimit(db, worldId, Number(job.cap_usd), payer.readerPaid);
        // A runner that lost the job is told to stop the way one the author stopped is.
        const stopped = job.status === "stopped" || job.token !== token;
        heldByMonth = limit.heldByMonth;
        return { spentUsd: limit.spentUsd, capUsd: limit.capUsd, stopped };
      },
    });
    const keep = async (key: string, value: unknown) => {
      const done = await owned().set({ report: sql`report || jsonb_build_object(${key}::text, ${JSON.stringify(value)}::jsonb)` }).executeTakeFirst();
      if (!done.numUpdatedRows) throw new LeaseLost();
    };
    const ctx: StageContext = { db, worldId, jobId, log, keep, fence };
    const save = (stage: StageName | null) => write({ progress: JSON.stringify(progress), stage });
    const record = (name: StageName) => (progress[name] ??= fresh());
    const usable = (name: StageName) => record(name).state === "done" || record(name).state === "partial";

    let yielded = false;
    const halted = await payer.run(() => withBudget(budget, async () => {
      for (;;) {
        let ran = false;
        for (const def of defs) {
          const r = record(def.name);
          const retrying = r.state === "partial" ? def.retryUnread : r.state !== "done";
          if (!retrying || r.attempts >= MAX_ATTEMPTS || !def.needs.every(usable)) continue;
          // Nothing is in flight between stages, so a run that yields here has every write saved and the next stage left to do.
          if (now() >= yieldAt) {
            yielded = true;
            return null;
          }
          ran = true;
          r.state = "running";
          r.startedAt = new Date().toISOString();
          await save(def.name);
          const started = now();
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
          r.seconds += Math.round((now() - started) / 1000);
          await save(def.name);
          if (halt) return halt;
        }
        if (!ran) return null;
      }
    }));

    // A yield is not a failure and changes nothing of the budget: the spend stays in the calls recorded, and the cap is the same.
    if (yielded) await owned().set({ status: "queued", progress: JSON.stringify(progress) }).where("status", "=", "running").execute();
    else await settle(owned, progress, halted, defs, { ...(await budget.source.check()), heldByMonth });
  } catch (e) {
    if (e instanceof LeaseLost) {
      log(`build ${jobId}: another runner took the job over; this one stopped`);
      return;
    }
    errored = true;
    const message = safeMessage(e);
    log(`build ${jobId} stopped on an error: ${message}`);
    const counted = await owned()
      .set({ report: sql`jsonb_set(report, '{consecutiveErrors}', to_jsonb(coalesce((report ->> 'consecutiveErrors')::int, 0) + 1))` })
      .where("status", "=", "running")
      .returning(sql<number>`(report ->> 'consecutiveErrors')::int`.as("errors"))
      .executeTakeFirst();
    if (!counted) return;
    if (Number(counted.errors) >= MAX_ERRORS_IN_A_ROW) {
      await owned()
        .set({ status: "failed", finished_at: sql<Date>`now()`, error: "Reading stopped because of a problem on our side. Everything read so far is kept." })
        .where("status", "=", "running")
        .execute();
      return;
    }
    await owned().set({ status: "queued", error: null }).where("status", "=", "running").execute();
    throw e;
  } finally {
    clearInterval(beat);
    await owned()
      .set({ lease_until: null, ...(errored ? {} : { report: sql`report - 'consecutiveErrors'` }) })
      .execute()
      .catch(() => undefined);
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

/** The run that every call of the build with no run of its own is recorded under, so none goes unattributed. Made only while the runner holds the job. */
async function buildRun(db: Db, jobId: string, token: string, worldId: string): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const held = await trx.selectFrom("build_job").select("id").where("id", "=", jobId).where(sql<boolean>`report ->> 'leaseToken' = ${token}`).forShare().executeTakeFirst();
    if (!held) throw new LeaseLost();
    const existing = await trx.selectFrom("builder_run").select("id").where("world_id", "=", worldId).where("stage", "=", "build").executeTakeFirst();
    if (existing) return existing.id;
    const id = randomUUID();
    await trx.insertInto("builder_run").values({ id, world_id: worldId, stage: "build", params: JSON.stringify({ jobId }) }).execute();
    return id;
  });
}

type Owned = () => UpdateQueryBuilder<DB, "build_job", "build_job", UpdateResult>;

/** Writes how the job ended. A job the author stopped stays stopped, and a runner that lost the job writes nothing. */
async function settle(owned: Owned, progress: JobRecord, halted: BuildHalt | null, defs: StageDef[], limits: { capUsd: number; spentUsd: number; heldByMonth: boolean }) {
  if (halted?.reason === "stopped") return;
  const ending = () => owned().where("status", "=", "running");
  const finished = (name: StageName) => ["done", "partial"].includes(progress[name]?.state ?? "");
  if (halted) {
    const why = limits.heldByMonth
      ? "The site's monthly budget is spent."
      : `Paused with ${money(limits.spentUsd)} spent of the ${money(limits.capUsd)} you set for this book. The build holds money back for each call it has running, so it can stop before the spend reaches the limit, when there is no room left to start the next calls. A higher limit lets it carry on.`;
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
