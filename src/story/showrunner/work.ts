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
/** How long a run holds the act: longer than the run's own deadline and its fallback, so a live run is never run twice, and a dead one is taken over soon. */
export const ACT_LEASE_SECONDS = 420;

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

/** Takes the lease on an act's plan for a run, counting the try; the try's number, or null when another run holds it, it is planned or its tries are spent. */
export async function claimAct(db: Db, storyId: string, act: number): Promise<number | null> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: "running", attempts: sql<number>`attempts + 1`, started_at: sql<Date>`now()`, lease_until: sql<Date>`now() + ${sql.lit(ACT_LEASE_SECONDS)} * interval '1 second'`, error: null })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where("status", "in", ["queued", "running"])
    .where("attempts", "<", ACT_TRIES)
    .where(sql<boolean>`lease_until is null or lease_until <= clock_timestamp()`)
    .returning("attempts")
    .executeTakeFirst();
  return row?.attempts ?? null;
}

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

/** The act is planned: its row is done, with the run's record and the time it landed. */
export async function finishAct(db: Db, storyId: string, act: number, record: ActRecord): Promise<void> {
  await db
    .updateTable("story_act_plan")
    .set({ status: "done", planned_at: sql<Date>`coalesce(planned_at, now())`, lease_until: null, error: null, by: record.by, role: record.role, effort: record.effort, model: record.model, outcome: record.outcome, steps: record.steps, cost_usd: record.costUsd })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .execute();
}

/** A try did not plan the act: the row waits for the next try, or, when the tries are spent, is failed for good (the story then says so). */
export async function failAct(db: Db, storyId: string, act: number, error: string): Promise<void> {
  await db
    .updateTable("story_act_plan")
    .set({ status: sql<string>`case when attempts >= ${ACT_TRIES} then 'failed' else 'queued' end`, lease_until: null, error: error.slice(0, 500) })
    .where("story_id", "=", storyId)
    .where("act", "=", act)
    .where("status", "=", "running")
    .execute();
}

/** The run could not start (the budget is spent, or the act turned out not to be due): the try is not counted, and the act waits. */
export async function releaseAct(db: Db, storyId: string, act: number): Promise<void> {
  await db.updateTable("story_act_plan").set({ status: "queued", attempts: sql<number>`greatest(attempts - 1, 0)`, lease_until: null }).where("story_id", "=", storyId).where("act", "=", act).where("status", "=", "running").execute();
}

/** The act turned out to be planned already (by another run): its row is done. */
export async function settleAct(db: Db, storyId: string, act: number): Promise<void> {
  await db.updateTable("story_act_plan").set({ status: "done", planned_at: sql<Date>`coalesce(planned_at, now())`, lease_until: null }).where("story_id", "=", storyId).where("act", "=", act).where("status", "<>", "done").execute();
}

/** Whether an act's plan has been given up on: failed, or a run that died on its last try. */
export const gaveUp = (row: Pick<ActRow, "status" | "attempts" | "lease_live"> | null): boolean => Boolean(row && (row.status === "failed" || (row.status === "running" && !row.lease_live && row.attempts >= ACT_TRIES)));

/** A reader's explicit retry of an act whose tries are spent: the row begins again. True when there was one to begin again. */
export async function retryAct(db: Db, storyId: string, act: number): Promise<boolean> {
  const row = await db
    .updateTable("story_act_plan")
    .set({ status: "queued", attempts: 0, error: null, lease_until: null })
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
