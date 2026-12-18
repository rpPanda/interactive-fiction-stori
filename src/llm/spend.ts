import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { withAdvisoryLock } from "@/src/db/lock";

/** The start of the calendar month (UTC) that `now` falls in. */
export const monthStartUtc = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const nextMonthStartUtc = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

/**
 * What a reader's own key has spent this UTC month, from the cost each call recorded. A row with no cost (only rows from
 * before migration 0044) counts as nothing here.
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

/** The stages of the agents that plan and keep a story (plan/book-engine): counted as story spend like the calls they replace. */
export const STORY_AGENT_STAGES = ["agent-showrunner", "agent-research", "agent-continuity", "agent-casting", "agent-chronicler", "agent-art"];

/** The stages of a story's own model calls. */
export const STORY_STAGES = ["story-plan", "story-chapter", "story-polish", "story-choices", "story-memory", "story-grade", "story-review", ...STORY_AGENT_STAGES];

/** Site-wide daily spend includes kit drafts; a reader's daily share deliberately does not. */
const SITE_DAILY_STAGES = [...STORY_STAGES, "look.draft"];

/**
 * What any one capped story call can cost at most (a plan request at both caps, about $0.18). Counts for a row with no cost
 * recorded (from before migration 0044, or copied from another database), since it may have been billed.
 */
export const UNKNOWN_CALL_USD = 0.2;

/** The world index's stage, and the worst case of one of its requests whose cost was not recorded (embed.ts EMBED_MAX_USD; a test checks they agree). */
export const INDEX_STAGE = "world-index";
export const INDEX_UNKNOWN_CALL_USD = 0.008;
/** The lock every monthly admission takes, story and index alike, so each counts the other's holds. */
export const SITE_SPEND_LOCK = "edition-of-one:site-spend";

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

/** The site spend limits story work and site-paid drafting share. */
export function siteStorySpendLimits() {
  const monthlyUsd = limitFromEnv("STORY_MONTHLY_USD");
  return {
    dailyUsd: limitFromEnv("STORY_DAILY_USD") ?? (monthlyUsd === null ? 5 : null),
    monthlyUsd,
  };
}

/**
 * What the site's own keys have spent (calls with no key owner). "day": story and kit-draft stages in the last 24 hours. "month":
 * every stage in the UTC calendar month of `now`, only calls made by this site when SPEND_SITE is set (read per call;
 * unset means no filter), so rows copied from another database never count. A row with no cost recorded (only rows from
 * before migration 0044) counts UNKNOWN_CALL_USD for a story stage, and the index's own for the world index.
 */
export async function siteSpend(db: Db, window: "day" | "month", now = new Date()): Promise<number> {
  let query = db.selectFrom("model_call").where("key_owner", "is", null);
  if (window === "day") {
    query = query
      .where("stage", "in", SITE_DAILY_STAGES)
      .where("created_at", ">", sql<Date>`now() - interval '24 hours'`);
    const row = await query.select(sql<string>`coalesce(sum(coalesce(cost_usd, ${UNKNOWN_CALL_USD})), 0)`.as("usd")).executeTakeFirstOrThrow();
    return Number(row.usd);
  }
  query = query.where("created_at", ">=", monthStartUtc(now)).where("created_at", "<", nextMonthStartUtc(now));
  const site = process.env.SPEND_SITE;
  if (site) query = query.where("site", "=", site);
  const row = await query
    .select(sql<string>`coalesce(sum(coalesce(cost_usd, case when stage in (${sql.join(STORY_STAGES)}) then ${UNKNOWN_CALL_USD}::numeric when stage = ${INDEX_STAGE} then ${INDEX_UNKNOWN_CALL_USD}::numeric else 0 end)), 0)`.as("usd"))
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** What one reader may spend of the site's keys in 24 hours, from SITE_USER_DAILY_USD (read per call); null, no per-reader limit, when unset. */
export const siteUserDailyUsd = () => limitFromEnv("SITE_USER_DAILY_USD");

/**
 * What the site's keys have spent in the 24 hours before `now` on story work and covers one reader caused (their own
 * key's spend is not the site's; builds and key tests are not story work). A call with no cost recorded counts
 * UNKNOWN_CALL_USD, as the site's daily window does. With no `now`, the window is the database's own: the database writes
 * created_at, and an app clock behind it would leave out the calls just made.
 */
export async function readerSiteSpend24h(db: Db, readerId: string, now?: Date): Promise<number> {
  const from = now ? new Date(now.getTime() - 24 * 60 * 60 * 1000) : sql<Date>`now() - interval '24 hours'`;
  const to = now ?? sql<Date>`now()`;
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(coalesce(cost_usd, ${UNKNOWN_CALL_USD})), 0)`.as("usd"))
    .where("key_owner", "is", null)
    .where("stage", "in", [...STORY_STAGES, "plate"])
    .where("reader_id", "=", readerId)
    .where("created_at", ">", from)
    .where("created_at", "<=", to)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** How long a reservation counts if its work never releases it: longer than any lease on a piece of story work. */
export const RESERVATION_MINUTES = 30;

const siteOfThisServer = () => process.env.SPEND_SITE || null;

/**
 * What the unexpired reservations of this site (SPEND_SITE; none set means the rows with no site) hold of its budget: story
 * reservations, and the world index's requests not yet released (which never expire until released or a restart leaves them).
 */
export async function reservedSpend(db: Db): Promise<number> {
  const site = siteOfThisServer();
  const row = await db
    .selectFrom("spend_reservation")
    .select(sql<string>`coalesce(sum(usd), 0)`.as("usd"))
    .where("expires_at", ">", sql<Date>`now()`)
    .where("site", site === null ? "is" : "=", site)
    .executeTakeFirstOrThrow();
  const index = await db
    .selectFrom("world_index_reservation")
    .select(sql<string>`coalesce(sum(usd), 0)`.as("usd"))
    .where("site", site === null ? "is" : "=", site)
    .executeTakeFirstOrThrow();
  return Number(row.usd) + Number(index.usd);
}

/**
 * Reserves what a piece of site-paid work may cost against the site's limits (each one set; none set reserves nothing),
 * counting what every process has reserved and not yet released. One reservation is decided at a time, across processes,
 * so concurrent work cannot all pass the check. Returns the release to call once the work has ended and its real cost is
 * in model_call, or null when a limit would be passed. A reservation never released stops counting after RESERVATION_MINUTES.
 */
export async function reserveSiteSpend(
  db: Db,
  usd: number,
  limits: { dailyUsd: number | null; monthlyUsd: number | null },
  readerId: string | null = null,
): Promise<(() => Promise<void>) | null> {
  if (limits.dailyUsd === null && limits.monthlyUsd === null) return async () => {};
  // Everything runs in the lock's own transaction: no second connection is needed while others wait for the lock.
  return withAdvisoryLock(db, SITE_SPEND_LOCK, { wait: true }, async (trx) => {
    // Reservations first: work that ends in between has recorded its cost before it releases, so it is counted twice at worst, never not at all.
    const held = await reservedSpend(trx);
    const day = limits.dailyUsd === null ? 0 : await siteSpend(trx, "day");
    const month = limits.monthlyUsd === null ? 0 : await siteSpend(trx, "month");
    const over = (spent: number, limit: number | null) => limit !== null && spent + held + usd > limit;
    if (over(day, limits.dailyUsd) || over(month, limits.monthlyUsd)) return null;
    const id = randomUUID();
    await trx.deleteFrom("spend_reservation").where("expires_at", "<=", sql<Date>`now()`).execute();
    await trx
      .insertInto("spend_reservation")
      .values({ id, site: siteOfThisServer(), usd: usd.toFixed(6), reader_id: readerId, expires_at: sql<Date>`now() + ${RESERVATION_MINUTES} * interval '1 minute'` })
      .execute();
    // A release that fails leaves the row to expire; it must not turn finished work into a failure.
    return () => db.deleteFrom("spend_reservation").where("id", "=", id).execute().then(() => undefined, () => undefined);
  });
}
