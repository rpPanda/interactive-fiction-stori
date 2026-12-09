// "Ask for another": a title planned for one reader who asked. The request is a row in story_plan_pool (no schema
// change) that is never on the shelf: it is taken from the start (taken_at), so it is not free, not counted, not in
// tonight's three, and it counts against the hourly limit like a begin. Its begin key is `ask/<the reader's key>`, so
// the same key is the same request. The row's plan says where it stands: {"ask":"planning"}, {"ask":"failed",
// "problems":[…]}, or, once planned, the plan itself. Like any title it opens by its slug (titles.ts findTitle).
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { readiness } from "@/src/world/ready";
import { ASK_PREFIX, planAsked, titled } from "./pool";
import { titleFromRow, type Row, type Title } from "./titles";

export type AskStatus = "planning" | "ready" | "failed";

const keyOf = (askKey: string) => `${ASK_PREFIX}${askKey}`;
const PLANNING = { ask: "planning" };

/**
 * Starts a request for a title in a ready world, for this reader alone. The same key is the same request. Refused when
 * the world is not ready, or when the hourly limit on begins and asks is reached.
 */
export async function askForTitle(
  db: Db,
  worldId: string,
  askKey: string,
  perHour = Infinity,
): Promise<{ ok: true; fresh: boolean } | { ok: false; reason: "not-ready" | "busy" }> {
  return db.transaction().execute(async (trx) => {
    // The same lock as begins, so the hourly limit holds across both.
    await sql`select pg_advisory_xact_lock(hashtext('edition-of-one:story-begin'))`.execute(trx);
    if (await trx.selectFrom("story_plan_pool").select("id").where("begin_key", "=", keyOf(askKey)).executeTakeFirst()) return { ok: true as const, fresh: false };
    const { rating, readyAt } = await readiness(trx, worldId);
    if (!rating || !readyAt) return { ok: false as const, reason: "not-ready" as const };
    const lastHour = await trx
      .selectFrom("story_plan_pool")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("taken_at", ">", sql<Date>`now() - interval '1 hour'`)
      .executeTakeFirstOrThrow();
    if (Number(lastHour.n) >= perHour) return { ok: false as const, reason: "busy" as const };
    await trx
      .insertInto("story_plan_pool")
      .values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(PLANNING), taken_at: sql`now()`, begin_key: keyOf(askKey) })
      .execute();
    return { ok: true as const, fresh: true };
  });
}

async function requestRow(db: Db, askKey: string): Promise<Row | null> {
  return (await db.selectFrom("story_plan_pool").select(["id", "world_id", "plan", "created_at", "story_id"]).where("begin_key", "=", keyOf(askKey)).executeTakeFirst()) ?? null;
}

const stateOf = (plan: unknown): { ask?: string; problems?: string[] } => (plan && typeof plan === "object" ? (plan as { ask?: string; problems?: string[] }) : {});

/** Where a request stands, with its title once planned, or null if there is no such request. */
export async function askedTitle(db: Db, askKey: string): Promise<{ status: AskStatus; title?: Title; startedAt: Date } | null> {
  const row = await requestRow(db, askKey);
  if (!row) return null;
  const { ask } = stateOf(row.plan);
  if (ask === "planning") return { status: "planning", startedAt: row.created_at };
  if (ask === "failed") return { status: "failed", startedAt: row.created_at };
  const title = await titleFromRow(db, row);
  return title ? { status: "ready", title, startedAt: row.created_at } : { status: "failed", startedAt: row.created_at };
}

/** The request's row id and world while it is still waiting to be planned; null once planned, failed or unknown. */
export async function waitingRequest(db: Db, askKey: string): Promise<{ id: string; worldId: string } | null> {
  const row = await requestRow(db, askKey);
  return row && stateOf(row.plan).ask === "planning" ? { id: row.id, worldId: row.world_id } : null;
}

/** Records that a request could not be planned, and why. */
export async function failRequest(db: Db, rowId: string, problems: string[]): Promise<void> {
  await db.updateTable("story_plan_pool").set({ plan: JSON.stringify({ ask: "failed", problems }) }).where("id", "=", rowId).where(sql<boolean>`plan->>'ask' = 'planning'`).execute();
}

/** Plans a waiting request (paid: the caller holds the budget). Returns the row's id when it is now a title. */
export async function planRequest(db: Db, rowId: string, worldId: string): Promise<string | null> {
  const planned = await planAsked(db, rowId, worldId);
  if (!planned.ok) {
    await failRequest(db, rowId, planned.problems);
    return null;
  }
  const kept = await db.selectFrom("story_plan_pool").select("id").where("id", "=", rowId).where(titled).executeTakeFirst();
  return kept?.id ?? null;
}
