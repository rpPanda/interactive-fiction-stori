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

/** The stages of a story's own model calls. */
export const STORY_STAGES = ["story-plan", "story-chapter", "story-choices", "story-memory"];

/**
 * What any one capped story call can cost at most (a plan request at both caps, about $0.18). A call that was sent but
 * never reported its usage (a timeout, a dropped connection) is charged this, since it may still have been billed.
 */
export const UNKNOWN_CALL_USD = 0.2;

/**
 * A dollar limit from the environment, read when asked: null when unset or empty. A value that is not a number is a
 * limit of nothing, so a typo stops spending instead of lifting the limit.
 */
export function limitFromEnv(name: string): number | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const usd = Number(raw);
  return Number.isFinite(usd) ? usd : 0;
}

/**
 * What the site's own keys have spent (calls with no key owner). "day": story stages in the last 24 hours. "month":
 * every stage in the UTC calendar month of `now`, only calls made by this site when SPEND_SITE is set (read per call;
 * unset means no filter), so rows copied from another database never count. A story call with no cost recorded may
 * still have been billed, so it counts UNKNOWN_CALL_USD; any other stage records its own charge.
 */
export async function siteSpend(db: Db, window: "day" | "month", now = new Date()): Promise<number> {
  let query = db.selectFrom("model_call").where("key_owner", "is", null);
  if (window === "day") {
    query = query
      .where("stage", "in", STORY_STAGES)
      .where("created_at", ">", sql<Date>`now() - interval '24 hours'`);
    const row = await query.select(sql<string>`coalesce(sum(coalesce(cost_usd, ${UNKNOWN_CALL_USD})), 0)`.as("usd")).executeTakeFirstOrThrow();
    return Number(row.usd);
  }
  query = query.where("created_at", ">=", monthStartUtc(now)).where("created_at", "<", nextMonthStartUtc(now));
  const site = process.env.SPEND_SITE;
  if (site) query = query.where("site", "=", site);
  const row = await query
    .select(sql<string>`coalesce(sum(coalesce(cost_usd, case when stage in (${sql.join(STORY_STAGES)}) then ${UNKNOWN_CALL_USD}::numeric else 0 end)), 0)`.as("usd"))
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** What one reader may spend of the site's keys in 24 hours, from SITE_USER_DAILY_USD (read per call; $0.50 when unset). */
export const siteUserDailyUsd = () => limitFromEnv("SITE_USER_DAILY_USD") ?? 0.5;

/**
 * What the site's keys have spent in the 24 hours before `now` on story work and covers one reader caused (their own
 * key's spend is not the site's; builds and key tests are not story work). A call with no cost recorded counts
 * UNKNOWN_CALL_USD, as the site's daily window does.
 */
export async function readerSiteSpend24h(db: Db, readerId: string, now = new Date()): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(coalesce(cost_usd, ${UNKNOWN_CALL_USD})), 0)`.as("usd"))
    .where("key_owner", "is", null)
    .where("stage", "in", [...STORY_STAGES, "plate"])
    .where("reader_id", "=", readerId)
    .where("created_at", ">", new Date(now.getTime() - 24 * 60 * 60 * 1000))
    .where("created_at", "<=", now)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}
