// Recovers the paid work that durable state still owes and nothing is running. The scheduled tick (cloudflare/worker.ts) calls
// this and sends each piece with env.WORK.send, so no browser, request or after() is needed. A piece is sent only when the
// request path's own gates allow it. Ask, write, build and author are recovered; refill, plates and pictures are best-effort
// and are not. Each kind sends at most RECONCILE_LIMIT pieces a tick; the next tick takes the rest.
import { sql } from "kysely";
import { buildIsRunnable } from "@/src/builder/job";
import { MAX_ERRORS_IN_A_ROW } from "@/src/builder/job/runner";
import type { WorkQueue } from "@/src/cloudflare/env";
import type { Db } from "@/src/db";
import { payerFor } from "@/src/keys/run";
import { safeMessage } from "@/src/llm/redact";
import { readerFlags } from "@/src/identity/reader";
import { storyWorldGate } from "@/src/publishing/gates";
import { worldOpenToOthers } from "@/src/publishing/visibility";
import { askRecoveryEligible } from "@/src/story/ask";
import { authorRecoveryEligible, stalledCandidates } from "@/src/story/author-story";
import { ASK_PREFIX } from "@/src/story/pool";
import { askBudgetBlock, budgetBlockFor, COST, needsWriting, pausedBy, planReserve, read } from "@/src/story/service";
import type { Work } from "./index";

/** The most pieces of one kind a tick sends. */
export const RECONCILE_LIMIT = 20;

export type Recovered = { write: number; ask: number; author: number; build: number };

/** Work begun or asked for in the last day is looked at. Older work waits for a visit to its page, which starts it again. */
const since = () => sql<Date>`now() - interval '24 hours'`;

/** Sends what each kind owes and returns how many pieces went. One piece's failure is logged and passed over. */
export async function reconcileWork(db: Db, queue: WorkQueue): Promise<Recovered> {
  const stories = await db.selectFrom("story_operation").select("story_id").where("created_at", ">", since()).groupBy("story_id").orderBy(sql`max(created_at)`, "desc").limit(RECONCILE_LIMIT).execute();
  const asks = await db
    .selectFrom("story_plan_pool")
    .select("begin_key")
    .where("begin_key", "like", `${ASK_PREFIX}%`)
    .where("ask_failed_at", "is", null)
    .where("created_at", ">", since())
    .orderBy("created_at", "desc")
    .limit(RECONCILE_LIMIT)
    .execute();
  const worlds = await db.selectFrom("author_story").select("world_id").distinct().where("state", "in", ["planning", "writing"]).where("created_at", ">", since()).limit(RECONCILE_LIMIT).execute();
  const stalled = (await Promise.all(worlds.map((w) => stalledCandidates(db, w.world_id)))).flat();
  // stalledCandidates sweeps every stalled candidate of a world: only those asked for in the last day, in a world open to others, are owed now.
  const candidates = stalled.length
    ? (await db.selectFrom("author_story").innerJoin("world", "world.id", "author_story.world_id").select("author_story.id").where("author_story.id", "in", stalled).where("author_story.created_at", ">", since()).where("world.visibility", "<>", "private").where("world.removed_at", "is", null).execute()).map((r) => r.id)
    : [];
  const jobs = await db.selectFrom("build_job").select(["id", "status"]).where("status", "in", ["queued", "running"]).orderBy("created_at").limit(RECONCILE_LIMIT).execute();

  // An author's candidate is paid by the author: their own key when it opens, else the site's, held to the author's access and budget.
  const mayPay = async (authorId: string, planning: boolean) => {
    const payer = await payerFor(db, authorId, { readerId: authorId });
    if (!payer.readerPaid && !(await readerFlags(db, authorId)).canBuildOnSiteKeys) return false;
    return !(await budgetBlockFor(db, { readerId: authorId, keyOwner: authorId }, planning ? planReserve("short") : COST.first));
  };

  return {
    write: await sendEach("write", stories, queue, async ({ story_id: storyId }) => {
      const gate = await storyWorldGate(db, storyId);
      if (!gate || !worldOpenToOthers(gate)) return null;
      const view = await read(storyId);
      if (!view || (await pausedBy(storyId, view)) || !(await needsWriting(storyId))) return null;
      return { kind: "write", storyId };
    }),
    ask: await sendEach("ask", asks, queue, async ({ begin_key: key }) => {
      if (!key) return null;
      const askKey = key.slice(ASK_PREFIX.length);
      return (await askRecoveryEligible(db, askKey, askBudgetBlock)) ? { kind: "ask", askKey } : null;
    }),
    author: await sendEach("author", candidates, queue, async (id) => ((await authorRecoveryEligible(db, id, mayPay)) ? { kind: "author", authorStoryId: id } : null)),
    build: await sendEach("build", jobs, queue, async ({ id, status }) => {
      if (!(await buildIsRunnable(db, id))) return null;
      if (status === "running" && (await countLapsedRun(db, id))) return null;
      return { kind: "build", jobId: id };
    }),
  };
}

/** Sends the piece `owed` gives for each item, up to the kind's limit. Returns how many were sent. */
async function sendEach<T>(kind: keyof Recovered, items: T[], queue: WorkQueue, owed: (item: T) => Promise<Work | null>): Promise<number> {
  let count = 0;
  for (const item of items) {
    if (count >= RECONCILE_LIMIT) break;
    try {
      const work = await owed(item);
      if (!work) continue;
      await queue.send(work);
      count += 1;
    } catch (e) {
      console.error(`work recovery skipped a ${kind}`, safeMessage(e));
    }
  }
  return count;
}

/**
 * A run whose lease lapsed while it was running stopped without a word (its consumer was cut off), so it counts as an error in a
 * row, as a run that throws does (runner.ts). Each lapse counts once: the lease that lapsed (or 'none') is kept with the count, so a
 * duplicate tick that sees the same lapse counts nothing more. Returns true when the count ends the job, which is then failed for good.
 */
async function countLapsedRun(db: Db, jobId: string): Promise<boolean> {
  const counted = await db
    .updateTable("build_job")
    .set({
      report: sql`jsonb_set(jsonb_set(report, '{consecutiveErrors}', to_jsonb(coalesce((report ->> 'consecutiveErrors')::int, 0) + 1)), '{lapsedLease}', to_jsonb(coalesce(lease_until::text, 'none')))`,
    })
    .where("id", "=", jobId)
    .where("status", "=", "running")
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
    .where(sql<boolean>`coalesce(report ->> 'lapsedLease', '') is distinct from coalesce(lease_until::text, 'none')`)
    .returning(sql<number>`(report ->> 'consecutiveErrors')::int`.as("errors"))
    .executeTakeFirst();
  if (!counted || Number(counted.errors) < MAX_ERRORS_IN_A_ROW) return false;
  await db
    .updateTable("build_job")
    .set({ status: "failed", lease_until: null, finished_at: sql<Date>`now()`, error: "Reading stopped because of a problem on our side. Everything read so far is kept." })
    .where("id", "=", jobId)
    .where("status", "=", "running")
    .execute();
  return true;
}
