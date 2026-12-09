// What the pages and the CLI call to bring a book in, check it, build its world and follow the build. Server only.
//   const upload = await ingestUpload(db, { file, title, author, rights });   // the check page shows upload
//   const estimate = await estimateForWork(db, workId);                       // time and cost, before anything is spent
//   const job = await startBuild(db, { workId, capUsd, rights });             // then after(() => runJob(db, job.id))
//   const view = await jobProgress(db, job.id);                               // the building page's poll
//   await resumeIfIdle(db, job.id);                                           // ... which also starts a build nothing is working on
//   await carryOn(db, job.id, 0.5); await stopHere(db, job.id);               // the cap prompt's two answers
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { rightsBasisOf, type RightsAnswer } from "@/src/corpus/upload";
import { DEFAULT_CAP_USD, estimateBuild, type BuildEstimate } from "./estimate";
import { toSummary } from "./progress";
import { runJob } from "./runner";
import type { BuildJobSummary, JobRecord } from "./types";

export { describeWork, ingestUpload, isRightsAnswer, MAX_UPLOAD_BYTES, readUpload, RIGHTS_ANSWERS, suggestFromUpload } from "@/src/corpus/upload";
export type { ChapterLine, IngestedWork, Refused, RightsAnswer, UploadFile, UploadRefusal, UploadRequest } from "@/src/corpus/upload";
export { DEFAULT_CAP_USD, estimateBuild, estimateStage } from "./estimate";
export type { BuildEstimate, StageEstimate } from "./estimate";
export { CALL_STAGE, STAGE_WORDS, STAGES } from "./names";
export type { StageName } from "./names";
export { jobProgress } from "./progress";
export { runJob, spentOnWorld } from "./runner";
export type { BuildJobSummary, JobStatus, JobView, PersonFound, StageState, StageView } from "./types";

/** The most a cap can be set to: a typing mistake, not a choice. */
const MAX_CAP_USD = 1000;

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
}

/**
 * Makes the job for a book; nothing runs until runJob or resumeIfIdle. Asking again for a book that has a job under way
 * or done gives that job back, so a double click makes one build.
 */
export async function startBuild(db: Db, request: StartRequest): Promise<BuildJobSummary> {
  const capUsd = Math.round((request.capUsd ?? DEFAULT_CAP_USD) * 100) / 100;
  if (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > MAX_CAP_USD) throw new Error("The limit must be an amount of dollars above zero.");
  const work = await db.selectFrom("work").select(["id", "rights_basis"]).where("id", "=", request.workId).executeTakeFirst();
  if (!work) throw new Error("This book isn't brought in.");
  if (rightsBasisOf(request.rights) !== work.rights_basis) throw new Error("The rights answer does not match the one the book was brought in with.");
  const existing = await db
    .selectFrom("build_job")
    .selectAll()
    .where("work_id", "=", request.workId)
    .where("status", "in", ["queued", "running", "paused", "done"])
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (existing) return toSummary(existing);
  const row = await db
    .insertInto("build_job")
    .values({ id: randomUUID(), work_id: request.workId, status: "queued", cap_usd: capUsd, rights_answer: request.rights })
    .returningAll()
    .executeTakeFirstOrThrow();
  return toSummary(row);
}

export async function jobForWork(db: Db, workId: string): Promise<BuildJobSummary | null> {
  const row = await db.selectFrom("build_job").selectAll().where("work_id", "=", workId).orderBy("created_at", "desc").executeTakeFirst();
  return row ? toSummary(row) : null;
}

export async function jobForWorld(db: Db, worldId: string): Promise<BuildJobSummary | null> {
  const row = await db.selectFrom("build_job").selectAll().where("world_id", "=", worldId).orderBy("created_at", "desc").executeTakeFirst();
  return row ? toSummary(row) : null;
}

const running = () => ((globalThis as unknown as { buildJobsRunning?: Set<string> }).buildJobsRunning ??= new Set());

/**
 * Starts the job in this process if it is waiting or running and no runner holds it: the building page calls this on
 * every poll, so a build whose process was lost carries on. Returns whether it started one.
 */
export async function resumeIfIdle(db: Db, jobId: string): Promise<boolean> {
  if (running().has(jobId)) return false;
  const row = await db
    .selectFrom("build_job")
    .select(["status", "lease_until"])
    .where("id", "=", jobId)
    .where("status", "in", ["queued", "running"])
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", new Date())]))
    .executeTakeFirst();
  if (!row) return false;
  running().add(jobId);
  void runJob(db, jobId)
    .catch((e: unknown) => console.error(`build ${jobId} failed`, e))
    .finally(() => running().delete(jobId));
  return true;
}

/** Raises the cap by `extraUsd` and queues a paused or stopped build to go on; then call resumeIfIdle or runJob. Null when it is neither. */
export async function carryOn(db: Db, jobId: string, extraUsd: number): Promise<BuildJobSummary | null> {
  if (!Number.isFinite(extraUsd) || extraUsd < 0 || extraUsd > MAX_CAP_USD) throw new Error("The extra amount must be dollars, zero or more.");
  const row = await db
    .updateTable("build_job")
    .set((eb) => ({ cap_usd: eb("cap_usd", "+", extraUsd.toFixed(2)), status: "queued", error: null, finished_at: null }))
    .where("id", "=", jobId)
    .where("status", "in", ["paused", "stopped"])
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

/** Queues a failed build for another go: each stage that gave up gets its two tries again. Null when it had not failed. */
export async function tryAgain(db: Db, jobId: string): Promise<BuildJobSummary | null> {
  const job = await db.selectFrom("build_job").select("progress").where("id", "=", jobId).where("status", "=", "failed").executeTakeFirst();
  if (!job) return null;
  const progress = job.progress as JobRecord;
  for (const record of Object.values(progress)) {
    if (record && record.state !== "done") Object.assign(record, { state: "to_come", attempts: 0 });
  }
  const row = await db
    .updateTable("build_job")
    .set({ progress: JSON.stringify(progress), status: "queued", error: null, finished_at: null })
    .where("id", "=", jobId)
    .where("status", "=", "failed")
    .returningAll()
    .executeTakeFirst();
  return row ? toSummary(row) : null;
}
