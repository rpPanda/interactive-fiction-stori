// The look a world wears on the reading page and in the look editor: the one its log records (look.set), else the
// published file. Server code only.
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkLook, type Look } from "@/lib/look";
import { eraOf, type Era } from "@/lib/plate-prompt";
import { PUBLISHED } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import type { Rating } from "@/src/world/operations";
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

/** What the read gives, or null when it fails or has not answered within the limit. */
async function within<T>(read: Promise<T | null>, limitMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => (timer = setTimeout(resolve, limitMs, null)));
  try {
    return await Promise.race([read.catch(() => null), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The logged look, or the published one when none applies or the database cannot answer in time. */
export async function currentLook(world: WorldId, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<Look> {
  return (await within(loggedLook(db, world), limitMs)) ?? PUBLISHED[world];
}

/** The look a built world's log has set, by the world's id, if it has one and it still passes the floor. */
async function loggedLookById(db: Db, worldId: string): Promise<Look | null> {
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirst();
  const { look, problems } = checkLook((row?.look as { look?: unknown } | null)?.look);
  return look && !problems.length ? look : null;
}

/** What a world with no look of its own, and none known, wears: plain paper and one brown ink, which passes checkLook. */
export const NEUTRAL_LOOK: Look = {
  name: "Plain paper",
  colors: { ground: "#f4efe4", leaf: "#ebe3d2", ink: "#1f1b16", ink2: "#4a4036", hair: "#cfc6b4" },
  heading: { family: "Zilla Slab", weight: 700, tracking: 0 },
  body: { family: "Literata", size: 1.125, leading: 1.6, measure: 30 },
  marks: { choice: "rule", close: "rule", plateFrame: "bare" },
  plate: {
    direction:
      "A one-ink wash drawing, used as a book illustration. Soft brush washes in a single dark brown ink (#2b241c) on plain warm paper (#f4efe4) that shows through as the lightest tone. Fine paper grain, generous empty space. No other colours. Wide landscape format.",
    blend: "multiply",
  },
};

// The look each built world last had, learned on every answer, so that a stalled database never shows a world another
// book's look: this world's own, else NEUTRAL_LOOK. Oldest first, bounded.
const KNOWN_MAX = 100;
const known = new Map<string, Look>();

function remember(worldId: string, look: Look) {
  known.delete(worldId);
  known.set(worldId, look);
  if (known.size > KNOWN_MAX) known.delete(known.keys().next().value!);
}

/**
 * The look of a title's world, which a title names by the builder's world id: the logged look, else the published look
 * of the sample world that was built from the same book. Waits no longer than the others. When the database does not
 * answer in time, or the world has neither, it wears the look it last had here, else a neutral one; never another
 * world's.
 */
export async function currentLookForWorld(worldId: string, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<Look> {
  const published = async () => {
    for (const world of Object.keys(WORLDS) as WorldId[]) if ((await builderWorldFor(db, world, worldId))?.id === worldId) return PUBLISHED[world];
    return null;
  };
  const read = loggedLookById(db, worldId)
    .then((look) => look ?? published())
    .then((look) => {
      if (look) remember(worldId, look);
      return look;
    });
  return (await within(read, limitMs)) ?? known.get(worldId) ?? NEUTRAL_LOOK;
}

/**
 * What the look editor's prompts are drawn under, as the world's real pictures are: the rating its built world's log last
 * set and its period and setting. "Teens" and no era when the world has none or the database does not answer in time.
 */
export async function plateContext(world: WorldId, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<{ rating: Rating; era: Era }> {
  const read = async () => {
    const built = await builderWorldFor(db, world);
    if (!built) return null;
    const rated = await db.selectFrom("operation").select("payload").where("world_id", "=", built.id).where("kind", "=", "world.rating.set").orderBy("seq", "desc").executeTakeFirst();
    const profile = (await db.selectFrom("world_profile").select("profile").where("world_id", "=", built.id).executeTakeFirst())?.profile;
    return { rating: (rated?.payload as { rating?: Rating } | undefined)?.rating ?? "teens", era: eraOf((profile ?? {}) as Record<string, { text?: string } | undefined>) };
  };
  return (await within(read(), limitMs)) ?? { rating: "teens", era: { period: null, setting: null } };
}
