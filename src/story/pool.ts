// Plans made ahead: the planner takes minutes, so plans are made in the background with a placeholder for the
// protagonist, and a reader takes one at once (owner's decision, 9 December 2026).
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

/** Puts the reader's name in place of the placeholder, everywhere in the plan. Null if the result does not fit the schema. */
export function personalise(plan: unknown, name: string): StoryPlan | null {
  const swap = (v: unknown): unknown =>
    typeof v === "string" ? v.split(PROTAGONIST).join(name) : Array.isArray(v) ? v.map(swap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;
  const parsed = StoryPlan.safeParse(swap(plan));
  return parsed.success ? parsed.data : null;
}

/**
 * Plans made under the novel rules, whose endings are tones. Plans made before 9 December 2026 under the old,
 * game-like rules (solved, caught and the rest) are retired: left in the pool table as they are, never counted or taken.
 */
const novelRules = sql<boolean>`plan->'endings'->>'hopeful' is not null`;

export async function freePlans(db: Db, worldId: string): Promise<number> {
  const row = await db
    .selectFrom("story_plan_pool")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("world_id", "=", worldId)
    .where("taken_at", "is", null)
    .where(novelRules)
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

export type Started = { storyId: string; fresh: boolean } | { none: "empty" | "none-fit" | "busy" };

/**
 * Starts a story for a reader on a free plan, all in one transaction: the plan is claimed, the story created and the
 * two linked, or nothing happens. The same begin key always gives the same story. Otherwise says why not: the pool is
 * empty, no free plan fits this reader, or the hourly limit on begins is reached.
 */
export async function startFromPool(db: Db, worldId: string, settings: Settings, beginKey: string, beginsPerHour = Infinity): Promise<Started> {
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
    const tried: string[] = [];
    // Every free plan is a candidate, as fitsSomeFreePlan sees them; the pool is a handful of plans per world.
    for (;;) {
      // One candidate at a time, so other readers can take the rest meanwhile.
      const row = await trx
        .selectFrom("story_plan_pool")
        .select(["id", "plan"])
        .where("world_id", "=", worldId)
        .where("taken_at", "is", null)
        .where(novelRules)
        .$if(tried.length > 0, (q) => q.where("id", "not in", tried))
        .orderBy("created_at")
        .forUpdate()
        .skipLocked()
        .limit(1)
        .executeTakeFirst();
      if (!row) return { none: tried.length ? ("none-fit" as const) : ("empty" as const) };
      tried.push(row.id);
      const plan = personalise(row.plan, settings.protagonist.name);
      // A plan that does not fit this reader (a cast member already has their name) is left for another reader.
      if (!plan || validatePlan(plan, settings).length) continue;
      const storyId = await createStoryIn(trx, worldId, { kind: "story.start", plan, settings }, "reader");
      await trx.updateTable("story_plan_pool").set({ taken_at: sql`now()`, story_id: storyId, begin_key: beginKey }).where("id", "=", row.id).execute();
      return { storyId, fresh: true };
    }
  });
}

/** Whether some free plan would fit this reader, without taking it. */
export async function fitsSomeFreePlan(db: Db, worldId: string, settings: Settings): Promise<boolean> {
  const free = await db.selectFrom("story_plan_pool").select("plan").where("world_id", "=", worldId).where("taken_at", "is", null).where(novelRules).execute();
  return free.some((row) => {
    const plan = personalise(row.plan, settings.protagonist.name);
    return plan !== null && validatePlan(plan, settings).length === 0;
  });
}
