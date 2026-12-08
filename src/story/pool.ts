// Plans made ahead: the planner takes minutes, so plans are made in the background with a placeholder for the
// protagonist, and a reader takes one at once (owner's decision, 9 December 2026).
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { validatePlan } from "./headless";
import { planStory } from "./planner";
import { StoryPlan } from "./plan";
import type { Settings } from "./state";
import { loadWorldMaterial } from "./world";

/** Stands for the protagonist's name in a plan made ahead; replaced when a reader takes the plan. */
export const PROTAGONIST = "{{protagonist}}";

const AHEAD: Settings = { protagonist: { name: PROTAGONIST, about: "" }, tone: "tense", person: "third" };

/** Puts the reader's name in place of the placeholder, everywhere in the plan. */
export function personalise(plan: StoryPlan, name: string): StoryPlan {
  const swap = (v: unknown): unknown =>
    typeof v === "string" ? v.split(PROTAGONIST).join(name) : Array.isArray(v) ? v.map(swap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;
  return StoryPlan.parse(swap(plan));
}

export async function freePlans(db: Db, worldId: string): Promise<number> {
  const row = await db
    .selectFrom("story_plan_pool")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("world_id", "=", worldId)
    .where("taken_at", "is", null)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Plans one story ahead and keeps it if it passes every check. False if the planner could not produce one. */
export async function planAhead(db: Db, worldId: string): Promise<boolean> {
  const world = await loadWorldMaterial(db, worldId);
  const result = await planStory(db, { world, settings: AHEAD }, `pool/${worldId}/${Date.now()}`);
  if (!result.ok) return false;
  await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(result.plan) }).execute();
  return true;
}

/** Tops the pool up to `target` free plans, one plan at a time. */
export async function fillPool(db: Db, worldId: string, target: number): Promise<number> {
  let made = 0;
  for (let tries = 0; (await freePlans(db, worldId)) < target && tries < target * 2; tries++) {
    if (await planAhead(db, worldId)) made++;
  }
  return made;
}

/**
 * Takes the oldest free plan that still passes its checks for this reader, or null when none is free. A plan that
 * fails for this reader's name (for instance, a cast member already has it) is left for another reader.
 */
export async function takePlan(db: Db, worldId: string, settings: Settings): Promise<{ id: string; plan: StoryPlan } | null> {
  return db.transaction().execute(async (trx) => {
    const free = await trx
      .selectFrom("story_plan_pool")
      .select(["id", "plan"])
      .where("world_id", "=", worldId)
      .where("taken_at", "is", null)
      .orderBy("created_at")
      .forUpdate()
      .skipLocked()
      .limit(5)
      .execute();
    for (const row of free) {
      const plan = personalise(StoryPlan.parse(row.plan), settings.protagonist.name);
      if (validatePlan(plan, settings).length) continue;
      await trx.updateTable("story_plan_pool").set({ taken_at: sql`now()` }).where("id", "=", row.id).execute();
      return { id: row.id, plan };
    }
    return null;
  });
}

export async function linkPlan(db: Db, poolId: string, storyId: string) {
  await db.updateTable("story_plan_pool").set({ story_id: storyId }).where("id", "=", poolId).execute();
}
