// The look a world's page is set in. Server code only.
import { checkLook, type Look } from "@/lib/look";
import type { Db } from "@/src/db";

/** The look the world's log records, if it still passes the readability floor; null if there is none. */
export async function worldLook(db: Db, worldId: string): Promise<Look | null> {
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirst();
  const { look, problems } = checkLook((row?.look as { look?: unknown } | null)?.look);
  return look && !problems.length ? look : null;
}
