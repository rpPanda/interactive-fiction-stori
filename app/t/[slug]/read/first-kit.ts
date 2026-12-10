// The kit the reading page first paints in. A story is read in the kit its world's log records as of the version it pinned, but
// only the reader's browser knows which story is theirs; a cookie (lib/comfort-cookie.ts) carries it to the server, so the
// first paint is already the story's own and a kit the author set since never shows for a moment. Server code only.
import { storyOfCookie } from "@/lib/comfort-cookie";
import type { Kit } from "@/lib/kit";
import type { Db } from "@/src/db";
import { currentKitForWorld } from "@/src/looks/current";

/** The kit a story is read in; with `worldId`, only if the story is in that world. Null for no such story. */
export async function storyKit(db: Db, storyId: string, worldId?: string): Promise<Kit | null> {
  const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", storyId).executeTakeFirst();
  if (!story || (worldId && story.world_id !== worldId)) return null;
  return currentKitForWorld(story.world_id, { seq: story.world_seq === null ? null : Number(story.world_seq) });
}

/** The kit for a title's first paint: the one the reader's story pinned where their cookie names it, else the one a new story would pin. */
export async function kitForFirstPaint(db: Db, worldId: string, slug: string, read: (name: string) => string | undefined): Promise<Kit> {
  const id = storyOfCookie(read, slug);
  return (id && (await storyKit(db, id, worldId))) || currentKitForWorld(worldId);
}
