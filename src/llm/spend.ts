import { sql } from "kysely";
import type { Db } from "@/src/db";

/** The start of the calendar month (UTC) that `now` falls in. */
export const monthStartUtc = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const nextMonthStartUtc = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

/**
 * What a reader's own key has spent this UTC month, estimated from our prices. A call with no cost recorded was refused
 * by the provider or never priced, so it counts as nothing here.
 */
export async function readerMonthSpend(db: Db, readerId: string, now = new Date()): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"))
    .where("key_owner", "=", readerId)
    .where("created_at", ">=", monthStartUtc(now))
    .where("created_at", "<", nextMonthStartUtc(now))
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}
