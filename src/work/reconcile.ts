// Recovers the paid work that durable state still owes and nothing is running. The scheduled tick (cloudflare/worker.ts) calls
// this and sends each piece with env.WORK.send, so no browser, request or after() is needed. A piece is sent only when the
// request path's own gates allow it. Ask, write, build and author are recovered; refill, plates and pictures are best-effort
// and are not. Each kind sends at most RECONCILE_LIMIT pieces a tick. It reads its candidates oldest first, a page at a time,
// and passes over those that cannot be sent, so a backlog of them does not hold back the rest; the next tick takes what is left.
// A picture is never sent again here; the one thing done for one is holding a claim whose worker died (memory-store.ts).
import { sql } from "kysely";
import { holdExpiredMemoryArt, MEMORY_ART_STALE_AFTER_MS } from "@/src/art/memory-store";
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
import { askBudgetBlock, budgetBlockFor, COST, needsWriting, pausedBy, planReserve } from "@/src/story/service";
import { storyView } from "@/src/story/view";
import type { Work } from "./index";

/** The most pieces of one kind a tick sends. */
export const RECONCILE_LIMIT = 20;
/** Rows are read this many at a time, and a tick reads at most SCAN_LIMIT rows of a kind, so its work stays bounded. */
const PAGE_SIZE = 50;
const SCAN_LIMIT = 500;

export type Recovered = { write: number; ask: number; author: number; build: number };

/** Work begun or asked for in the last day is looked at. Older work waits for a visit to its page, which starts it again. */
const since = () => sql<Date>`now() - interval '24 hours'`;

/** Sends what each kind owes and returns how many pieces went. One row's failure is logged and passed over. */
export async function reconcileWork(db: Db, queue: WorkQueue): Promise<Recovered> {
  // Oldest first. The obvious no-ops (a closed world, a failed request, a build a runner holds) are left out in SQL.
  const storiesPage = (offset: number) =>
    db
      .selectFrom("story_operation")
      .innerJoin("story", "story.id", "story_operation.story_id")
      .innerJoin("world", "world.id", "story.world_id")
      .select("story_operation.story_id")
      .where("story_operation.created_at", ">", since())
      .where("world.visibility", "<>", "private")
      .where("world.removed_at", "is", null)
      .groupBy("story_operation.story_id")
      .orderBy(sql`max(story_operation.created_at)`)
      .orderBy("story_operation.story_id")
      .offset(offset)
      .limit(PAGE_SIZE)
      .execute();
  const asksPage = (offset: number) =>
    db
      .selectFrom("story_plan_pool")
      .innerJoin("world", "world.id", "story_plan_pool.world_id")
      .select("story_plan_pool.begin_key")
      .where("story_plan_pool.begin_key", "like", `${ASK_PREFIX}%`)
      .where("story_plan_pool.ask_failed_at", "is", null)
      .where(sql<boolean>`(story_plan_pool.plan ->> 'ask') is distinct from 'failed'`)
      .where("story_plan_pool.created_at", ">", since())
      .where("world.visibility", "<>", "private")
      .where("world.removed_at", "is", null)
      .orderBy("story_plan_pool.created_at")
      .orderBy("story_plan_pool.begin_key")
      .offset(offset)
      .limit(PAGE_SIZE)
      .execute();
  const worldsPage = (offset: number) =>
    db
      .selectFrom("author_story")
      .innerJoin("world", "world.id", "author_story.world_id")
      .select("author_story.world_id")
      .where("author_story.state", "in", ["planning", "writing"])
      .where("author_story.created_at", ">", since())
      .where("world.visibility", "<>", "private")
      .where("world.removed_at", "is", null)
      .groupBy("author_story.world_id")
      .orderBy(sql`min(author_story.created_at)`)
      .orderBy("author_story.world_id")
      .offset(offset)
      .limit(PAGE_SIZE)
      .execute();
  const jobsPage = (offset: number) =>
    db
      .selectFrom("build_job")
      .select(["id", "status"])
      .where("status", "in", ["queued", "running"])
      .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
      .orderBy("created_at")
      .orderBy("id")
      .offset(offset)
      .limit(PAGE_SIZE)
      .execute();

  // An author's candidate is paid by the author: their own key when it opens, else the site's, held to the author's access and budget.
  const mayPay = async (authorId: string, planning: boolean) => {
    const payer = await payerFor(db, authorId, { readerId: authorId });
    if (!payer.readerPaid && !(await readerFlags(db, authorId)).canBuildOnSiteKeys) return false;
    return !(await budgetBlockFor(db, { readerId: authorId, keyOwner: authorId }, planning ? planReserve("short") : COST.unwatchedFirst));
  };

  // A picture claimed by a worker that died is held here, so no later picture job has to end the claim (memory-store.ts).
  await holdExpiredMemoryArt(db, MEMORY_ART_STALE_AFTER_MS).catch((e: unknown) => console.error("memory art recovery skipped", safeMessage(e)));

  return {
    write: await sendEach("write", storiesPage, queue, async ({ story_id: storyId }) => {
      const gate = await storyWorldGate(db, storyId);
      if (!gate || !worldOpenToOthers(gate)) return [];
      if (!(await needsWriting(storyId))) return [];
      // Passive: the tick only asks whether the story is paused, so it does not mend acts or mark an opening as read.
      const view = await storyView(db, storyId, { passive: true });
      if (!view || (await pausedBy(storyId, view))) return [];
      return [{ kind: "write", storyId }];
    }),
    ask: await sendEach("ask", asksPage, queue, async ({ begin_key: key }) => {
      if (!key) return [];
      const askKey = key.slice(ASK_PREFIX.length);
      return (await askRecoveryEligible(db, askKey, askBudgetBlock)) ? [{ kind: "ask", askKey }] : [];
    }),
    author: await sendEach("author", worldsPage, queue, async ({ world_id: worldId }) => {
      const stalled = await stalledCandidates(db, worldId);
      // Only those asked for in the last day are owed now.
      const fresh = stalled.length
        ? await db.selectFrom("author_story").select("id").where("id", "in", stalled).where("created_at", ">", since()).orderBy("created_at").execute()
        : [];
      const works: Work[] = [];
      for (const { id } of fresh) {
        if (await authorRecoveryEligible(db, id, mayPay)) works.push({ kind: "author", authorStoryId: id });
      }
      return works;
    }),
    build: await sendEach("build", jobsPage, queue, async ({ id, status }) => {
      if (!(await buildIsRunnable(db, id))) return [];
      if (status === "running" && (await countLapsedRun(db, id))) return [];
      return [{ kind: "build", jobId: id }];
    }),
  };
}

/**
 * Reads a kind's rows a page at a time, and sends the pieces `owed` gives for each one, until RECONCILE_LIMIT are sent or
 * SCAN_LIMIT rows have been read. Returns how many pieces went.
 */
async function sendEach<T>(kind: keyof Recovered, page: (offset: number) => Promise<T[]>, queue: WorkQueue, owed: (item: T) => Promise<Work[]>): Promise<number> {
  let count = 0;
  for (let offset = 0; offset < SCAN_LIMIT && count < RECONCILE_LIMIT; offset += PAGE_SIZE) {
    const rows = await page(offset);
    for (const row of rows) {
      if (count >= RECONCILE_LIMIT) break;
      try {
        for (const work of await owed(row)) {
          if (count >= RECONCILE_LIMIT) break;
          await queue.send(work);
          count += 1;
        }
      } catch (e) {
        console.error(`work recovery skipped a ${kind}`, safeMessage(e));
      }
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return count;
}

/**
 * A run whose lease lapsed while it was running stopped without a word (its consumer was cut off), so it counts as an error in a
 * row, as a run that throws does (runner.ts). Each lapse counts once: the lease that lapsed (or 'none') is kept with the count, so a
 * duplicate tick that sees the same lapse counts nothing more. A lapse that paid for a unit no earlier lapse had paid for made
 * progress, so it starts the count again. Returns true when the count ends the job, which is then failed for good.
 */
export async function countLapsedRun(db: Db, jobId: string): Promise<boolean> {
  const paid = await paidUnits(db, jobId);
  const counted = await db
    .updateTable("build_job")
    .set({
      report: sql`jsonb_set(jsonb_set(jsonb_set(report, '{consecutiveErrors}', to_jsonb(case when ${paid}::int > coalesce((report ->> 'paidUnits')::int, 0) then 0 else coalesce((report ->> 'consecutiveErrors')::int, 0) + 1 end)), '{lapsedLease}', to_jsonb(coalesce(lease_until::text, 'none'))), '{paidUnits}', to_jsonb(${paid}::int))`,
    })
    .where("id", "=", jobId)
    .where("status", "=", "running")
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
    .where(sql<boolean>`coalesce(report ->> 'lapsedLease', '') is distinct from coalesce(lease_until::text, 'none')`)
    .returning([sql<number>`(report ->> 'consecutiveErrors')::int`.as("errors"), sql<string>`coalesce(lease_until::text, 'none')`.as("lease")])
    .executeTakeFirst();
  if (!counted || Number(counted.errors) < MAX_ERRORS_IN_A_ROW) return false;
  // Failed only while the lease is still the one counted: a duplicate delivery that has taken the job since holds a fresh lease, and keeps it.
  const failed = await db
    .updateTable("build_job")
    .set({ status: "failed", lease_until: null, finished_at: sql<Date>`now()`, error: "Reading stopped because of a problem on our side. Everything read so far is kept." })
    .where("id", "=", jobId)
    .where("status", "=", "running")
    .where(sql<boolean>`coalesce(lease_until::text, 'none') = ${counted.lease}`)
    .executeTakeFirst();
  return Number(failed.numUpdatedRows) > 0;
}

/**
 * The distinct (stage, unit) pairs the build has paid for: successful calls made by a run of their own stage, which a rerun of
 * that stage reuses. A rerun that repays the same units adds none.
 */
async function paidUnits(db: Db, jobId: string): Promise<number> {
  const units = db
    .selectFrom("model_call")
    .innerJoin("builder_run", "builder_run.id", "model_call.run_id")
    .innerJoin("build_job", "build_job.world_id", "builder_run.world_id")
    .select(["model_call.stage", "model_call.unit"])
    .distinct()
    .where("build_job.id", "=", jobId)
    .where("model_call.error", "is", null)
    .where(sql<boolean>`builder_run.stage = model_call.stage`);
  const row = await db.selectFrom(units.as("units")).select(sql<string>`count(*)`.as("n")).executeTakeFirstOrThrow();
  return Number(row.n);
}
