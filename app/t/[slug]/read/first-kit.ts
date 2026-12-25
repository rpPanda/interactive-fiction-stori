// The kit the reading page first paints in. A story is read in the kit its edition pinned (for a story begun before pinning, the kit its
// world's log records as of the version it pinned), but only the reader's browser knows which story is theirs; a cookie (lib/comfort-cookie.ts)
// carries it to the server, so the first paint is already the story's own and a kit the author set since never shows for a moment. The cookie
// is a hint: it counts only for a copy of the title the page names. Server code only.
import { sql } from "kysely";
import { storyOfCookie } from "@/lib/comfort-cookie";
import type { Kit } from "@/lib/kit";
import type { Db } from "@/src/db";
import { currentKitForWorld } from "@/src/looks/current";

/** The kit a story is read in; with `worldId`, only if the story is in that world. Null for no such story. */
export async function storyKit(db: Db, storyId: string, worldId?: string): Promise<Kit | null> {
  const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", storyId).executeTakeFirst();
  if (!story || (worldId && story.world_id !== worldId)) return null;
  const pinned = await db.selectFrom("story_reading_experience").select("experience").where("story_id", "=", storyId).executeTakeFirst();
  const kit = (pinned?.experience as { kit?: Kit } | undefined)?.kit;
  return kit ?? currentKitForWorld(story.world_id, { seq: story.world_seq === null ? null : Number(story.world_seq) });
}

/** The kit for a title's first paint: the one the reader's story wears where their cookie names a story of this title, else the one a new story would pin. */
export async function kitForFirstPaint(db: Db, worldId: string, slug: string, read: (name: string) => string | undefined): Promise<Kit> {
  const id = storyOfCookie(read, slug);
  const named = id && (await copyOfTitle(db, id, slug)) ? id : null;
  return (named && (await storyKit(db, named, worldId))) || currentKitForWorld(worldId);
}

/** Whether a story is a copy of the title the slug names: the server does not believe a cookie's story until it is. */
async function copyOfTitle(db: Db, storyId: string, slug: string): Promise<boolean> {
  const id = /-([0-9a-f]{8})$/.exec(slug)?.[1];
  if (!id) return false;
  const copy = await db
    .selectFrom("story_plan_pool")
    .select("id")
    .where("story_id", "=", storyId)
    .where(sql<boolean>`plan->>'copyOf' like ${`${id}%`}`)
    .executeTakeFirst();
  return copy !== undefined;
}
