// The look a world wears on the reading page and in the look editor: the one its log records (look.set), else the
// published file. Server code only.
import type { WorldId } from "@/lib/catalogue";
import { checkLook, type Look } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { viewerDb } from "@/src/viewer/queries";
import { builderWorldFor } from "./world";

const READ_LIMIT_MS = 2000;

/** The look the world's log has set, if the built world exists, has one, and it still passes the floor. */
export async function loggedLook(db: Db, world: WorldId): Promise<Look | null> {
  const built = await builderWorldFor(db, world);
  if (!built) return null;
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", built.id).executeTakeFirst();
  const { look, problems } = checkLook((row?.look as { look?: unknown } | null)?.look);
  return look && !problems.length ? look : null;
}

/** The logged look, or the published one when none applies or the database cannot answer in time. */
export async function currentLook(world: WorldId, db: Db = viewerDb()): Promise<Look> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = loggedLook(db, world).catch(() => null);
  const limit = new Promise<null>((resolve) => (timer = setTimeout(resolve, READ_LIMIT_MS, null)));
  const look = await Promise.race([read, limit]);
  clearTimeout(timer);
  return look ?? PUBLISHED[world];
}
