import { sql } from "kysely";
import type { Db } from "@/src/db";
import { MILESTONE_RETENTION_DAYS, pruneMilestones } from "@/src/story/milestones";

const DAY_MS = 24 * 60 * 60 * 1000;

// Re-exported, not copied: this module sits in an import cycle, so reading the value at load time throws.
export { MILESTONE_RETENTION_DAYS as RETENTION_DAYS };
export const RETENTION_TEXT_REMOVED = "text removed by retention; re-running costs money";

export interface RetentionCounts {
  milestonesPruned: number;
  modelCallsScrubbed: number;
}

/** Deletes expired reading observations and scrubs expired call text atomically, preserving the model-call ledger. */
export async function applyPrivacyRetention(db: Db, now = new Date()): Promise<RetentionCounts> {
  const cutoff = new Date(now.getTime() - MILESTONE_RETENTION_DAYS * DAY_MS);
  return db.transaction().execute(async (trx) => {
    const milestonesPruned = await pruneMilestones(trx, { olderThanDays: MILESTONE_RETENTION_DAYS, now });
    const calls = await trx
      .updateTable("model_call")
      .set({ request: sql`'{}'::jsonb`, raw_output: null, parsed: null })
      .where("created_at", "<", cutoff)
      .where(sql<boolean>`(request is distinct from '{}'::jsonb or raw_output is not null or parsed is not null)`)
      .executeTakeFirst();
    return { milestonesPruned, modelCallsScrubbed: Number(calls.numUpdatedRows) };
  });
}
