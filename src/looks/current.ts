// The look a world wears on the reading page and in the look editor: the one its log records (look.set), else the
// published file. Server code only.
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkLook, type Look } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import { builderWorldFor } from "./world";

/** A request waits no longer than this for the whole read; the page then wears the published look. */
const LIMIT_MS = 2000;
// The pool limits free what a stalled read holds on the server; the race above them is what bounds the wait when a
// connection stops answering altogether.
export const READ_LIMITS = { max: 2, connectionTimeoutMillis: LIMIT_MS, statement_timeout: LIMIT_MS, keepAlive: true };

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
export async function currentLook(world: WorldId, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<Look> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = loggedLook(db, world).catch(() => null);
  const limit = new Promise<null>((resolve) => (timer = setTimeout(resolve, limitMs, null)));
  const look = await Promise.race([read, limit]);
  clearTimeout(timer);
  return look ?? PUBLISHED[world];
}

/** The look a built world's log has set, by the world's id, if it has one and it still passes the floor. */
async function loggedLookById(db: Db, worldId: string): Promise<Look | null> {
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirst();
  const { look, problems } = checkLook((row?.look as { look?: unknown } | null)?.look);
  return look && !problems.length ? look : null;
}

/**
 * The look of a title's world, which a title names by the builder's world id: the logged look, else the published look
 * of the sample world that was built from the same book, else the first published look. Waits no longer than the others.
 */
export async function currentLookForWorld(worldId: string, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<Look> {
  const published = async () => {
    for (const world of Object.keys(WORLDS) as WorldId[]) if ((await builderWorldFor(db, world, worldId))?.id === worldId) return PUBLISHED[world];
    return null;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = loggedLookById(db, worldId)
    .then((look) => look ?? published())
    .catch(() => null);
  const limit = new Promise<null>((resolve) => (timer = setTimeout(resolve, limitMs, null)));
  const look = await Promise.race([read, limit]);
  clearTimeout(timer);
  return look ?? Object.values(PUBLISHED)[0];
}
