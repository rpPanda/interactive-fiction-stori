// The world gate (src/publishing/visibility.ts) of the world a story or an ask belongs to. Server only.
import type { Db } from "@/src/db";
import { ASK_PREFIX } from "@/src/story/pool";
import { storyWorldOpen, visibilityOf, worldOpenToOthers, type WorldGate } from "./visibility";
import { currentViewer } from "@/src/auth/access";

const columns = ["world.owner_id", "world.visibility", "world.share_key", "world.removed_at"] as const;
const gate = (row: { owner_id: string | null; visibility: string; share_key: string | null; removed_at: Date | null }): WorldGate => ({ ...row, visibility: visibilityOf(row.visibility) });

/** The gate of a story's world, or null when there is no such story. */
export async function storyWorldGate(db: Db, storyId: string): Promise<WorldGate | null> {
  const row = await db.selectFrom("story").innerJoin("world", "world.id", "story.world_id").select(columns).where("story.id", "=", storyId).executeTakeFirst();
  return row ? gate(row) : null;
}

/** The gate of the world an ask was made in, or null when there is no such ask. */
export async function askedWorldGate(db: Db, askKey: string): Promise<WorldGate | null> {
  const row = await db
    .selectFrom("story_plan_pool")
    .innerJoin("world", "world.id", "story_plan_pool.world_id")
    .select(columns)
    .where("story_plan_pool.begin_key", "=", `${ASK_PREFIX}${askKey}`)
    .executeTakeFirst();
  return row ? gate(row) : null;
}

/** Whether the current visitor may go on with what they began in a world: it is open to others, or they own it or are an admin. */
export async function mayGoOn(world: WorldGate): Promise<boolean> {
  return worldOpenToOthers(world) || storyWorldOpen(await currentViewer(), world);
}
