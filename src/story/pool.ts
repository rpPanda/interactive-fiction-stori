// Plans made ahead: the planner takes minutes, so plans are made in the background with a placeholder for the
// protagonist. A free, complete plan is a title on the shelf (titles.ts); a reader opens one at once, and begin
// copies it, so the title stays free for the next reader (owner's decision, 9 December 2026).
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { validatePlan } from "./headless";
import { planStory } from "./planner";
import { StoryPlan } from "./plan";
import { recentPlans, repeatProblems } from "./recent";
import type { Settings } from "./state";
import { createStoryIn } from "./store";
import { loadWorldMaterial } from "./world";

/** Stands for the protagonist's name in a plan made ahead; replaced when a reader takes the plan. */
export const PROTAGONIST = "{{protagonist}}";

const AHEAD: Settings = { protagonist: { name: PROTAGONIST, about: "" }, tone: "tense", person: "third" };

/** Puts a name in place of the placeholder, everywhere in the plan: a title's own viewpoint character. Null if the result does not fit the schema. */
export function personalise(plan: unknown, name: string): StoryPlan | null {
  const swap = (v: unknown): unknown =>
    typeof v === "string" ? v.split(PROTAGONIST).join(name) : Array.isArray(v) ? v.map(swap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;
  const parsed = StoryPlan.safeParse(swap(plan));
  return parsed.success ? parsed.data : null;
}

/**
 * Plans made under the novel rules (endings are tones) that say how they are told and have a blurb and stakes: the
 * plans a reader can open. Older plans (the old game-like rules before 9 December 2026, or novel plans made before
 * telling, blurb and stakes) are retired: left in the pool table as they are, never counted or opened. A reader's
 * copy of a title is a row that holds a pointer instead of a plan, so it is not one either.
 */
export const titled = sql<boolean>`plan->'endings'->>'hopeful' is not null
  and jsonb_typeof(plan->'telling') = 'object' and jsonb_typeof(plan->'blurb') = 'string' and jsonb_typeof(plan->'stakes') = 'string'`;

/** A plan's viewpoint character, whose name stands for the placeholder once a story is begun. Null for a plan that does not say. */
export const protagonistOf = (plan: StoryPlan) => plan.telling?.viewpoints[0] ?? null;

/** Titles on the shelf for a world. */
export async function freePlans(db: Db, worldId: string): Promise<number> {
  const row = await db
    .selectFrom("story_plan_pool")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("world_id", "=", worldId)
    .where("taken_at", "is", null)
    .where(titled)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Plans one story ahead and keeps it if it passes every check. False if the planner could not produce one. */
export async function planAhead(db: Db, worldId: string): Promise<boolean> {
  const world = await loadWorldMaterial(db, worldId);
  const result = await planStory(db, { world, settings: AHEAD, recent: await recentPlans(db, worldId) }, `pool/${worldId}/${Date.now()}`);
  if (!result.ok) return false;
  // Plans made at the same moment (the service and plan-pool) were each compared with history that lacked the other, so
  // the last look is under a lock, just before the plan is kept.
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${`edition-of-one:plan-pool:${worldId}`}))`.execute(trx);
    if (repeatProblems(result.plan, await recentPlans(trx, worldId)).length) return false;
    await trx.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(result.plan) }).execute();
    return true;
  });
}

/** Tops the pool up to `target` free plans, one plan at a time, at most target × 2 attempts. */
export async function fillPool(db: Db, worldId: string, target: number, allowed: () => Promise<boolean> = async () => true): Promise<number> {
  let made = 0;
  for (let tries = 0; (await freePlans(db, worldId)) < target && tries < target * 2 && (await allowed()); tries++) {
    if (await planAhead(db, worldId)) made++;
  }
  return made;
}

export type Started = { storyId: string; fresh: boolean } | { none: "gone" | "busy" };

/** What a reader chooses when they open a title (S2 adds length, canon and a printed-for name). */
export interface Terms {
  tone: string;
}

/**
 * Starts a story from a copy of a title, all in one transaction: the plan is copied for the reader (the title's own row
 * stays free), the story is created and linked to a row that records it and the begin key, or nothing happens. The
 * same begin key always gives the same story. Otherwise says why not: the title is gone (taken off, or not a plan a
 * reader can open) or the hourly limit on begins is reached.
 */
export async function startFromTitle(db: Db, planId: string, terms: Terms, beginKey: string, beginsPerHour = Infinity): Promise<Started> {
  return db.transaction().execute(async (trx) => {
    // Begins go one at a time, so the hourly limit below holds under concurrent requests.
    await sql`select pg_advisory_xact_lock(hashtext('edition-of-one:story-begin'))`.execute(trx);
    const before = await trx.selectFrom("story_plan_pool").select("story_id").where("begin_key", "=", beginKey).executeTakeFirst();
    if (before?.story_id) return { storyId: before.story_id, fresh: false };
    const lastHour = await trx
      .selectFrom("story_plan_pool")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("taken_at", ">", sql<Date>`now() - interval '1 hour'`)
      .executeTakeFirstOrThrow();
    if (Number(lastHour.n) >= beginsPerHour) return { none: "busy" as const };
    const row = await trx.selectFrom("story_plan_pool").select(["world_id", "plan"]).where("id", "=", planId).where("taken_at", "is", null).where(titled).executeTakeFirst();
    const parsed = StoryPlan.safeParse(row?.plan);
    const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
    if (!row || !viewpoint) return { none: "gone" as const };
    const plan = personalise(row.plan, viewpoint.name);
    const settings: Settings = { protagonist: { name: viewpoint.name, about: viewpoint.about }, tone: terms.tone, person: plan?.telling?.person ?? "third" };
    if (!plan || validatePlan(plan, settings).length) return { none: "gone" as const };
    const storyId = await createStoryIn(trx, row.world_id, { kind: "story.start", plan, settings }, "reader");
    await trx
      .insertInto("story_plan_pool")
      .values({ id: randomUUID(), world_id: row.world_id, plan: JSON.stringify({ copyOf: planId }), taken_at: sql`now()`, story_id: storyId, begin_key: beginKey })
      .execute();
    return { storyId, fresh: true };
  });
}
