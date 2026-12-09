// The look a world wears on the reading page and in the look editor: the one its log records (look.set), else the
// published file. Server code only.
import type { WorldId } from "@/lib/catalogue";
import { checkLook, type Look } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import { builderWorldFor } from "./world";

/** A request waits no longer than this for a connection or an answer; the page then wears the published look. */
const LIMIT_MS = 2000;
export const READ_LIMITS = { max: 2, connectionTimeoutMillis: LIMIT_MS, statement_timeout: LIMIT_MS };

// Its own small pool, so a database that stalls cannot hold the connections the rest of the app uses.
const globalForDb = globalThis as unknown as { lookDb?: Db };
const lookDb = () => (globalForDb.lookDb ??= createDb(undefined, READ_LIMITS));

/** The look the world's log has set, if the built world exists, has one, and it still passes the floor. */
export async function loggedLook(db: Db, world: WorldId): Promise<Look | null> {
  const built = await builderWorldFor(db, world);
  if (!built) return null;
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", built.id).executeTakeFirst();
  const { look, problems } = checkLook((row?.look as { look?: unknown } | null)?.look);
  return look && !problems.length ? look : null;
}

/** The logged look, or the published one when none applies or the database cannot answer in time. */
export async function currentLook(world: WorldId, db: Db = lookDb()): Promise<Look> {
  try {
    return (await loggedLook(db, world)) ?? PUBLISHED[world];
  } catch {
    return PUBLISHED[world];
  }
}
