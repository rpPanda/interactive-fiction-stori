// What the pages and the CLI call to bring a book in, check it, build its world and follow the build. Server only.
//   const upload = await ingestUpload(db, { file, title, author, rights });   // the check page shows upload
//   const estimate = await estimateForWork(db, workId);                       // time and cost, before anything is spent
//   const job = await startBuild(db, { workId, capUsd, rights });             // then after(() => runJob(db, job.id))
//   const view = await jobProgress(db, job.id);                               // the building page's poll
//   await resumeIfIdle(db, job.id);                                           // ... which also starts a build nothing is working on
//   await carryOn(db, job.id, 0.5); await stopHere(db, job.id);               // the cap prompt's two answers
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { hasReaderKey } from "@/src/keys/store";
import { safeMessage } from "@/src/llm/redact";
import { rightsBasisOf, type RightsAnswer } from "@/src/corpus/upload";
import { DEFAULT_CAP_USD, estimateBuild, MAX_CAP_USD, type BuildEstimate } from "./estimate";
import { toSummary } from "./progress";
import { refusalFor, runJob, spendLimit } from "./runner";
import type { BuildJobSummary, JobRecord } from "./types";

export { describeWork, ingestUpload, isRightsAnswer, MAX_UPLOAD_BYTES, readUpload, RIGHTS_ANSWERS, suggestFromUpload } from "@/src/corpus/upload";
export type { ChapterLine, IngestedWork, Refused, RightsAnswer, UploadFile, UploadRefusal, UploadRequest } from "@/src/corpus/upload";
export { DEFAULT_CAP_USD, estimateBuild, estimateStage, MAX_CAP_USD } from "./estimate";
export type { BuildEstimate, StageEstimate } from "./estimate";
export { CALL_STAGE, STAGE_WORDS, STAGES } from "./names";
export type { StageName } from "./names";
export { jobProgress } from "./progress";
export { runJob, spentOnWorld } from "./runner";
export type { BuildJobSummary, JobStatus, JobView, PersonFound, StageState, StageView } from "./types";

/** The estimate for a book already brought in, from its length. */
export async function estimateForWork(db: Db, workId: string): Promise<BuildEstimate> {
  const work = await db.selectFrom("work").select("report").where("id", "=", workId).executeTakeFirstOrThrow();
  return estimateBuild((work.report as { paragraphWords?: number }).paragraphWords ?? 0);
}

export interface StartRequest {
  workId: string;
  /** What the author will let the build spend; the default when absent. */
  capUsd?: number;
  /** The author's answer, which must be the one the book was brought in with. */
  rights: RightsAnswer;
  /** The reader who started the build, and the one whose own key pays for it if they have a key (the site's keys otherwise). Fixed at the first start: going on after a stop, a pause or a failure never changes who pays. */
  readerId?: string | null;
  keyOwner?: string | null;
}

/**
 * Makes the job for a book, or finds the one it has: a book has one job. A job under way, paused or done is given back,
 * so a double click makes one build; a stopped or failed one is queued to go on (a cap raised in the request is kept).
 * Nothing runs until runJob or resumeIfIdle. The book's row is locked while the job is looked up and made, so two starts
 * at once cannot each make one.
 */
export async function startBuild(db: Db, request: StartRequest): Promise<BuildJobSummary> {
  const capUsd = Math.round((request.capUsd ?? DEFAULT_CAP_USD) * 100) / 100;
  if (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > MAX_CAP_USD) throw new Error("The limit must be an amount of dollars above zero.");
  return db.transaction().execute(async (trx) => {
    const work = await trx.selectFrom("work").select(["id", "rights_basis"]).where("id", "=", request.workId).forUpdate().executeTakeFirst();
    if (!work) throw new Error("This book isn't brought in.");
    if (rightsBasisOf(request.rights) !== work.rights_basis) throw new Error("The rights answer does not match the one the book was brought in with.");
    const existing = await trx.selectFrom("build_job").selectAll().where("work_id", "=", request.workId).orderBy("created_at", "desc").executeTakeFirst();
    if (existing?.status === "stopped" || existing?.status === "failed") {
      const progress = existing.status === "failed" ? giveUpsAnotherGo(existing.progress as JobRecord) : (existing.progress as JobRecord);
      const resumed = await trx
        .updateTable("build_job")
        .set((eb) => ({
          progress: JSON.stringify(progress),
          cap_usd: eb.fn<string>("greatest", ["cap_usd", eb.val(capUsd.toFixed(2))]),
          status: "queued",
          error: null,
          finished_at: null,
          report: sql`report - 'consecutiveErrors'`,
        }))
        .where("id", "=", existing.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      return toSummary(resumed);
    }
    if (existing) return toSummary(existing);
    const row = await trx
      .insertInto("build_job")
      .values({ id: randomUUID(), work_id: request.workId, status: "queued", cap_usd: capUsd, rights_answer: request.rights, key_owner: request.keyOwner ?? null, reader_id: request.readerId ?? null })
      .returningAll()
      .executeTakeFirstOrThrow();
    return toSummary(row);
  });
}

export async function jobForWork(db: Db, workId: string): Promise<BuildJobSummary | null> {
  const row = await db.selectFrom("build_job").selectAll().where("work_id", "=", workId).orderBy("created_at", "desc").executeTakeFirst();
  return row ? toSummary(row) : null;
}

export async function jobForWorld(db: Db, worldId: string): Promise<BuildJobSummary | null> {
  const row = await db.selectFrom("build_job").selectAll().where("world_id", "=", worldId).orderBy("created_at", "desc").executeTakeFirst();
  return row ? toSummary(row) : null;
}

/** Waiting or running, with no runner holding its lease (by the database's clock): a build that wants a runner. */
export async function buildIsIdle(db: Db, jobId: string): Promise<boolean> {
  const row = await db
    .selectFrom("build_job")
    .select("status")
    .where("id", "=", jobId)
    .where("status", "in", ["queued", "running"])
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
    .executeTakeFirst();
  return Boolean(row);
}

/** Idle (see buildIsIdle), for an owner who still has access, and with money left under its cap: what recovery may run. */
export async function buildIsRunnable(db: Db, jobId: string): Promise<boolean> {
  if (!(await buildIsIdle(db, jobId))) return false;
  const job = await db.selectFrom("build_job").select(["cap_usd", "world_id", "key_owner", "reader_id"]).where("id", "=", jobId).executeTakeFirstOrThrow();
  const { payer, refusal } = await refusalFor(db, job);
  if (refusal) return false;
  const limit = await spendLimit(db, job.world_id, Number(job.cap_usd), payer.readerPaid);
  return limit.spentUsd < limit.capUsd;
}

const running = () => ((globalThis as unknown as { buildJobsRunning?: Set<string> }).buildJobsRunning ??= new Set());

/**
 * Starts the job in this process if it is waiting or running and no runner holds it: the building page calls this on
 * every poll, so a build whose process was lost carries on. Returns whether it started one.
 */
export async function resumeIfIdle(db: Db, jobId: string): Promise<boolean> {
  if (running().has(jobId) || !(await buildIsIdle(db, jobId))) return false;
  running().add(jobId);
  void runJob(db, jobId)
    .catch((e: unknown) => console.error(`build ${jobId} failed`, safeMessage(e)))
    .finally(() => running().delete(jobId));
  return true;
}

/** What the author was shown on the cap prompt: the state the build was in, the cap it had and the one offered in its place. */
export interface CapOffer {
  status: "paused" | "stopped";
  fromCapUsd: number;
  toCapUsd: number;
}

/**
 * What to set key_owner to when a reader answers a paused or failed job: a site-paid job (null) goes on their own key if
 * they are the reader it was started for and have a key this server can open. One way only: a job that already has an
 * owner is never changed, and never goes back to the site. Atomic with the update it joins.
 */
async function ownKeyFor(db: Db, actingReaderId: string | null | undefined) {
  if (!actingReaderId || !(await hasReaderKey(db, actingReaderId))) return {};
  return { key_owner: sql<string | null>`coalesce(key_owner, case when reader_id = ${actingReaderId} then ${actingReaderId} end)` };
}

/**
 * Sets the cap to exactly the offered one and queues the build to go on, but only if it is in the state the offer was
 * shown in (paused, or stopped) at the cap it was made for: an answer to an old prompt, a second submit, or a paused
 * offer after the author stopped the build, does nothing. Then call resumeIfIdle or
 * runJob. Null when the offer no longer holds. `actingReaderId` is the reader answering: see ownKeyFor.
 */
export async function carryOn(db: Db, jobId: string, offer: CapOffer, actingReaderId?: string | null): Promise<BuildJobSummary | null> {
  const cents = (usd: number) => Math.round(usd * 100) / 100;
  const from = cents(offer.fromCapUsd);
  const to = cents(offer.toCapUsd);
  if (![from, to].every(Number.isFinite) || to < from || to > MAX_CAP_USD) throw new Error("The new limit must be dollars, no less than the old one.");
  const row = await db
    .updateTable("build_job")
    .set({ cap_usd: to.toFixed(2), status: "queued", error: null, finished_at: null, ...(await ownKeyFor(db, actingReaderId)) })
    .where("id", "=", jobId)
    .where("status", "=", offer.status)
    .where("cap_usd", "=", from.toFixed(2))
    .returningAll()
    .executeTakeFirst();
  return row ? toSummary(row) : null;
}

/** Ends the build, keeping everything read. A runner at work notices before its next model call. Null when it had already ended. */
export async function stopHere(db: Db, jobId: string): Promise<BuildJobSummary | null> {
  const row = await db
    .updateTable("build_job")
    .set({ status: "stopped", error: null, finished_at: new Date() })
    .where("id", "=", jobId)
    .where("status", "in", ["queued", "running", "paused", "failed"])
    .returningAll()
    .executeTakeFirst();
  return row ? toSummary(row) : null;
}

/** Each stage that gave up gets its two tries again. */
function giveUpsAnotherGo(progress: JobRecord): JobRecord {
  for (const record of Object.values(progress)) {
    if (record && record.state !== "done") Object.assign(record, { state: "to_come", attempts: 0 });
  }
  return progress;
}

/** Queues a failed build for another go. Null when it had not failed. `actingReaderId` is the reader answering: see ownKeyFor. */
export async function tryAgain(db: Db, jobId: string, actingReaderId?: string | null): Promise<BuildJobSummary | null> {
  const job = await db.selectFrom("build_job").select("progress").where("id", "=", jobId).where("status", "=", "failed").executeTakeFirst();
  if (!job) return null;
  const row = await db
    .updateTable("build_job")
    .set({ progress: JSON.stringify(giveUpsAnotherGo(job.progress as JobRecord)), status: "queued", error: null, finished_at: null, report: sql`report - 'consecutiveErrors'`, ...(await ownKeyFor(db, actingReaderId)) })
    .where("id", "=", jobId)
    .where("status", "=", "failed")
    .returningAll()
    .executeTakeFirst();
  return row ? toSummary(row) : null;
}
