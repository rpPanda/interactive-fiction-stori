// The act-break work item of a story planned act by act (E5): one row for each (story, act) that has to be planned when the reader comes to it
// (db/migrations/0030_story_act_plan.sql). The row is what makes the work idempotent (a second trigger finds it), resumable (a lease says whether a
// run is alive), bounded (a cap on tries) and measurable (when it was queued, started, planned, chosen at and opened). The plan itself is an
// `act.plan` operation of the story's log; nothing here changes what a story is.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { awaitsAct, breakOf } from "../plan-acts";
import type { StoryState } from "../state";

/** The most tries an act's plan gets before it is given up on (and the story shows the failure instead of waiting for ever). */
export const ACT_TRIES = 3;
/** Of those, the tries that run the showrunner agent first; the later ones go straight to the part planner, which is quick, so a story never waits on an agent that keeps failing. */
export const ACT_AGENT_TRIES = 2;
/** The agent's whole budget for one try (acts.ts ACT_LIMITS.totalTimeoutMs). */
export const ACT_AGENT_SECONDS = 180;
/** One call of the part planner that stands in for the agent (strong, high effort): 94 seconds at the p95 in the bot runs. A try makes two, the plan and its repair. */
export const ACT_PLANNER_CALL_SECONDS = 100;
/** One spoiler check of the act (small model): 67 seconds at the p95 in the bot runs. A try makes at most two, before the repair and after it. */
export const ACT_SPOILER_CHECK_SECONDS = 75;
/** Slack for what is not a model call: loading the story, the writes that end the try. */
export const ACT_MARGIN_SECONDS = 30;
/**
 * The whole of one try (the agent, the part planner and its repair, the spoiler checks) has this long from the moment it holds the act, and no call of it is made or
 * waited on after: every call takes the try's abort signal (acts.ts), which the deadline fires. It is what the try can spend at most, so an agent that uses all its
 * budget still leaves the planner, the repair and the checks their time. The try runs inside one queue message, which Cloudflare stops after 15 minutes of wall
 * clock (cloudflare/worker.ts); the openings written after the plan share that message (service.ts planDueAct), about 5 minutes in one bot run.
 */
export const ACT_DEADLINE_SECONDS = ACT_AGENT_SECONDS + 2 * ACT_PLANNER_CALL_SECONDS + 2 * ACT_SPOILER_CHECK_SECONDS + ACT_MARGIN_SECONDS;
/** How long a run holds the act at a time: the lease, which a live run renews every ACT_HEARTBEAT_SECONDS, and only while the try is inside its deadline, so a dead run is taken over within it and a run past its deadline is not kept alive. */
export const ACT_LEASE_SECONDS = 90;
export const ACT_HEARTBEAT_SECONDS = 30;

export interface ActRow {
  act: number;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  queued_at: Date;
  started_at: Date | null;
  planned_at: Date | null;
  chosen_at: Date | null;
  opened_at: Date | null;
  lease_live: boolean;
  error: string | null;
}

/** The act (from 2) a story is waiting on, as its row reads it: the one whose plan the reader will need when they reach the end of the chapter they are in. */
export const awaitedAct = (state: StoryState): number | null => {
  const at = state.plan && !state.ending ? awaitsAct(state.plan, state.chapter) : null;
  return at === null ? null : at + 1;
};

/**
 * The act the reader's choice has just brought them to the last chapter of the act before, so that its plan is due: the next act, from 2, when
 * it is not planned yet. Null for any other chapter, and for a story with no spine.
 */
export const dueOnEntering = (state: StoryState): number | null => {
  const plan = state.plan;
  const at = plan && !state.ending ? breakOf(plan, state.chapter) : null;
  return at !== null && plan!.spine!.acts[at + 1].detail === null ? at + 2 : null;
};

/** Queues the plan of an act: a row, once. True when this call made it (the trigger fired now), false when it was there already. */
export async function queueAct(db: Db, storyId: string, act: number): Promise<boolean> {
  const made = await db.insertInto("story_act_plan").values({ story_id: storyId, act }).onConflict((oc) => oc.columns(["story_id", "act"]).doNothing()).returning("act").executeTakeFirst();
  return Boolean(made);
}

export async function actRow(db: Db, storyId: string, act: number): Promise<ActRow | null> {
  const row = await db
    .selectFrom("story_act_plan")
    .select(["act", "status", "attempts", "queued_at", "started_at", "planned_at", "chosen_at", "opened_at", "error", sql<boolean>`lease_until is not null and lease_until > clock_timestamp()`.as("lease_live")])
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .executeTakeFirst();
  return row ? { ...row, status: row.status as ActRow["status"] } : null;
}

/**
 * Whether a run could take the act now: its row is waiting (or was running and the lease ran out) with tries left. Makes the row if the story is at
 * the act's break and has none, so a story that missed its trigger (a restart) is picked up by the next poll.
 */
export async function dueAct(db: Db, storyId: string, state: StoryState): Promise<number | null> {
  const act = awaitedAct(state);
  if (act === null) return null;
  await queueAct(db, storyId, act);
  const row = await actRow(db, storyId, act);
  return row && (row.status === "queued" || row.status === "running") && !row.lease_live && row.attempts < ACT_TRIES ? act : null;
}

/** What holding an act's plan is: the try's number, the token that is the holder's alone (every later write of the run is fenced by it), and how long the try has. */
export interface ActClaim {
  attempt: number;
  token: string;
  deadlineMs: number;
}

/**
 * Takes the lease on an act's plan for a run, counting the try, under a new token: null when another run holds it, it is planned or its tries are spent. A run that held the
 * act before and is late finds its token gone from the row, and every write it then makes is a no-op (the fenced writes below).
 */
export async function claimAct(db: Db, storyId: string, act: number): Promise<ActClaim | null> {
  const row = await db
    .updateTable("story_act_plan")
    .set({
      status: "running",
      attempts: sql<number>`attempts + 1`,
      started_at: sql<Date>`now()`,
      lease_until: sql<Date>`now() + ${sql.lit(ACT_LEASE_SECONDS)} * interval '1 second'`,
      deadline_at: sql<Date>`now() + ${sql.lit(ACT_DEADLINE_SECONDS)} * interval '1 second'`,
      lease_token: sql<string>`gen_random_uuid()`,
      error: null,
    })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where("status", "in", ["queued", "running"])
    .where("attempts", "<", ACT_TRIES)
    .where(sql<boolean>`(lease_until is null or lease_until <= clock_timestamp())`)
    .returning(["attempts", "lease_token"])
    .executeTakeFirst();
  return row?.lease_token ? { attempt: row.attempts, token: row.lease_token, deadlineMs: ACT_DEADLINE_SECONDS * 1000 } : null;
}

/** The run's own row: the one the token names while its status is running. A write to any other row, or to this one after another run took it, changes nothing. */
const held = (token: string) => sql<boolean>`lease_token = ${token}::uuid and status = 'running'`;

/**
 * Renews the lease of the run that holds it, while its try is inside its deadline. Past the deadline the lease is left to run out and the hold stands: the try's own
 * deadline stops the run, and says it ran past. False when the lease is another run's, or the act is no longer running.
 */
export async function extendAct(db: Db, storyId: string, act: number, token: string): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ lease_until: sql<Date>`case when deadline_at is not null and now() < deadline_at then now() + ${sql.lit(ACT_LEASE_SECONDS)} * interval '1 second' else lease_until end` })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where(held(token))
    .returning("act")
    .executeTakeFirst();
  return Boolean(row);
}

/** Keeps a run's lease while it works: renews it every `everyMs`, and when the run no longer holds the act stops and tells the run, once. */
export function heartbeat(db: Db, storyId: string, act: number, token: string, { onLost, everyMs = ACT_HEARTBEAT_SECONDS * 1000 }: { onLost: () => void; everyMs?: number }) {
  let stopped = false;
  const timer = setInterval(() => {
    extendAct(db, storyId, act, token).then(
      (alive) => {
        if (alive || stopped) return;
        stopped = true;
        clearInterval(timer);
        onLost();
      },
      // A renewal that could not be made (the database was away) is tried again at the next beat; the lease runs out on its own if none can.
      () => undefined,
    );
  }, everyMs);
  timer.unref?.();
  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}

/** The write of a run that does not hold the act any more (its lease is another run's, or it is planned): nothing is written, and it is not an error. */
export class LeaseLost extends Error {}

/** What a finished run leaves in the row: who planned the act, how, and what it cost. */
export interface ActRecord {
  by: "showrunner" | "planner";
  role: string | null;
  effort: string | null;
  model: string | null;
  outcome: string;
  steps: number;
  costUsd: number | null;
}

/**
 * Every write that ends a run's hold is fenced by its token (`held`): the row is touched only while it is still the run's. They return whether it was; a run that finds it
 * was not (its lease ran out and another run took the act) stops silently and never touches the row, whatever it was about to write.
 */

/**
 * The act is planned: its row is done, with the run's record and the time it landed, and the hold is let go (the token with it). Called in the transaction that appends the act's
 * plan (acts.ts), so the two commit together; a caller that finds it false was not the holder, and writes nothing.
 */
export async function finishAct(db: Db, storyId: string, act: number, token: string, record: ActRecord): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: "done", planned_at: sql<Date>`coalesce(planned_at, now())`, lease_until: null, lease_token: null, deadline_at: null, error: null, by: record.by, role: record.role, effort: record.effort, model: record.model, outcome: record.outcome, steps: record.steps, cost_usd: record.costUsd })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where(held(token))
    .returning("act")
    .executeTakeFirst();
  return Boolean(row);
}

/** A try did not plan the act: the row waits for the next try, or, when the tries are spent, is failed for good (the story then says so). */
export async function failAct(db: Db, storyId: string, act: number, token: string, error: string): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: sql<string>`case when attempts >= ${ACT_TRIES} then 'failed' else 'queued' end`, lease_until: null, error: error.slice(0, 500) })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where(held(token))
    .returning("act")
    .executeTakeFirst();
  return Boolean(row);
}

/** The run could not start (the budget is spent, or the act turned out not to be due): the try is not counted, and the act waits. */
export async function releaseAct(db: Db, storyId: string, act: number, token: string): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: "queued", attempts: sql<number>`greatest(attempts - 1, 0)`, lease_until: null })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where(held(token))
    .returning("act")
    .executeTakeFirst();
  return Boolean(row);
}

/** The act turned out to be planned already (by another run): its row is done. */
export async function settleAct(db: Db, storyId: string, act: number, token: string): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: "done", planned_at: sql<Date>`coalesce(planned_at, now())`, lease_until: null, lease_token: null, deadline_at: null })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where(held(token))
    .returning("act")
    .executeTakeFirst();
  return Boolean(row);
}

/**
 * Makes every act row of a story say what its log says: an act whose `act.plan` operation is in the log is done, whatever its row was left as. Plans and their rows are finished in
 * one transaction (finishAct), so a row left running or failed for a planned act is one from before that (or from a plan appended outside a work item); the page would read it as an act
 * given up on, and a retry could not mend it. Quiet and idempotent: run where the rows are read (the story's view, its next due act, a retry). The time it was planned is the operation's.
 * Returns the acts it mended.
 */
export async function reconcileActs(db: Db, storyId: string): Promise<number[]> {
  const rows = await db
    .updateTable("story_act_plan as p")
    .from("story_operation as o")
    .set({ status: "done", planned_at: sql<Date>`coalesce(p.planned_at, o.created_at)`, lease_until: null, lease_token: null, deadline_at: null, error: null })
    .where("p.story_id", "=", storyId)
    .where("p.status", "<>", "done")
    .whereRef("o.story_id", "=", "p.story_id")
    .where("o.kind", "=", "act.plan")
    .where(sql<boolean>`(o.payload->>'act')::int = p.act`)
    .returning("p.act")
    .execute();
  return rows.map((r) => r.act);
}

/** Whether an act's plan has been given up on: failed, or a run that died on its last try. */
export const gaveUp = (row: Pick<ActRow, "status" | "attempts" | "lease_live"> | null): boolean => Boolean(row && (row.status === "failed" || (row.status === "running" && !row.lease_live && row.attempts >= ACT_TRIES)));

/** A reader's explicit retry of an act whose tries are spent: the row begins again. True when there was one to begin again. */
export async function retryAct(db: Db, storyId: string, act: number): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: "queued", attempts: 0, error: null, lease_until: null, lease_token: null, deadline_at: null })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where(sql<boolean>`attempts >= ${ACT_TRIES} and (status = 'failed' or (status = 'running' and (lease_until is null or lease_until <= clock_timestamp())))`)
    .returning("act")
    .executeTakeFirst();
  return Boolean(row);
}

/** The reader chose at the break before the act: the time they did, once. Run in the choice's own transaction. */
export async function markChosen(trx: Db, storyId: string, act: number): Promise<void> {
  await trx.updateTable("story_act_plan").set({ chosen_at: sql<Date>`now()` }).where("story_id", "=", storyId).where("act", "=", act).where("chosen_at", "is", null).execute();
}

/** The opening chapter of the act has a paragraph the reader's page can show: the time it first had, once. */
export async function markOpened(db: Db, storyId: string, act: number): Promise<void> {
  await db.updateTable("story_act_plan").set({ opened_at: sql<Date>`now()` }).where("story_id", "=", storyId).where("act", "=", act).where("opened_at", "is", null).execute();
}

/** Seconds from the trigger to the plan, and from the reader's choice at the break to the first paragraph of the opening, of each act planned at a break: what the gates script reads. */
export async function actBreakTimings(db: Db, storyId?: string) {
  const rows = await db
    .selectFrom("story_act_plan")
    .select([
      "story_id",
      "act",
      "status",
      "attempts",
      "by",
      "role",
      "effort",
      "model",
      "outcome",
      "steps",
      "cost_usd",
      sql<number | null>`extract(epoch from (planned_at - queued_at))`.as("seconds_to_plan"),
      sql<number | null>`extract(epoch from (opened_at - chosen_at))`.as("seconds_to_first_paragraph"),
      sql<number | null>`extract(epoch from (opened_at - queued_at))`.as("seconds_to_opening"),
    ])
    .$if(Boolean(storyId), (q) => q.where("story_id", "=", storyId!))
    .orderBy("queued_at")
    .execute();
  return rows.map((r) => ({ ...r, seconds_to_plan: r.seconds_to_plan === null ? null : Number(r.seconds_to_plan), seconds_to_first_paragraph: r.seconds_to_first_paragraph === null ? null : Number(r.seconds_to_first_paragraph), seconds_to_opening: r.seconds_to_opening === null ? null : Number(r.seconds_to_opening) }));
}
