// The look a world wears on the reading page and in the look editor: the one its log records (look.set, kit.set), else the
// published file. The reading page wears a kit (currentKitForWorld): the kit the log records as the story pins it, with
// every variable and lock the author set. Server code only.
import { isDeepStrictEqual } from "node:util";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkKit, kitFromLook, type Kit } from "@/lib/kit";
import { checkLook, type Look } from "@/lib/look";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import { storedLook } from "@/src/plates/style";
import { publishedPin } from "@/src/world/snapshot";
import { builderWorldFor } from "./world";

/** A request waits no longer than this for the whole read; the page then wears the published look. */
export const LIMIT_MS = 2000;
// The pool limits free what a stalled read holds on the server; the race above them is what bounds the wait when a
// connection stops answering altogether.
export const READ_LIMITS = { max: 2, connectionTimeoutMillis: LIMIT_MS, statement_timeout: LIMIT_MS, keepAlive: true };

// Its own small pool, so a database that stalls cannot hold the connections the rest of the app uses.
const globalForDb = globalThis as unknown as { lookDb?: Db };
export const lookDb = () => (globalForDb.lookDb ??= createDb(undefined, READ_LIMITS));

/** The look the world's log has set, if the built world exists, has one, and it still passes the floor. */
export async function loggedLook(db: Db, world: WorldId): Promise<Look | null> {
  const built = await builderWorldFor(db, world);
  if (!built) return null;
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", built.id).executeTakeFirst();
  const { look, problems } = checkLook((row?.look as { look?: unknown } | null)?.look);
  return look && !problems.length ? look : null;
}

/** What the read gives, or null when it fails or has not answered within the limit. */
export async function within<T>(read: Promise<T | null>, limitMs: number): Promise<T | null> {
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

/**
 * The kit a look is worn as: the published kit when it is the published look (whichever module read it), so its variables and
 * its night variant come with it; any other look wears every new variable at its default.
 */
export function kitWorn(look: Look): Kit {
  const world = (Object.keys(PUBLISHED) as WorldId[]).find((w) => isDeepStrictEqual(PUBLISHED[w], look));
  return world ? PUBLISHED_KITS[world] : kitFromLook(look);
}

/** What a world with no look of its own, and none known, wears, as a kit: plain paper at every default. */
export const NEUTRAL_KIT: Kit = kitFromLook(NEUTRAL_LOOK);

/**
 * The kit a world's log holds, read as stored: a kit whole (kit.set, with its locks and night variant), or a look (look.set)
 * worn as kitWorn has it. Null when there is none or it fails the floor (checkKit, or checkLook for a look): a stored look
 * that fails is never worn.
 */
export function loggedKit(stored: unknown): Kit | null {
  if (typeof stored !== "object" || stored === null) return null;
  if ("kit" in stored) {
    const { kit, problems } = checkKit(stored);
    return kit && !problems.length ? kit : null;
  }
  const { look, problems } = checkLook(stored);
  return look && !problems.length ? kitWorn(look) : null;
}

/** The kit the world's log records as it stood at `seq` (the pin of a story), or live when there is none; null when it holds none or it fails the floor. */
export const loggedKitAt = async (db: Db, worldId: string, seq: number | null): Promise<Kit | null> => loggedKit(await storedLook(db, worldId, seq));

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

/** The published kit of the sample world a built world was made from, when it is that world's book. */
async function publishedKitFor(db: Db, worldId: string): Promise<Kit | null> {
  for (const world of Object.keys(WORLDS) as WorldId[]) if ((await builderWorldFor(db, world, worldId))?.id === worldId) return PUBLISHED_KITS[world];
  return null;
}

// The kit each built world last wore, by the version it was read at; and by the world alone, from the reads of its current
// kit (live, or the version a new story pins), which is what a version never read here falls back to. Learned on every answer, bounded.
const knownKits = new Map<string, Kit>();

function rememberKit(worldId: string, key: string, kit: Kit, current: boolean) {
  for (const k of current ? [key, worldId] : [key]) {
    knownKits.delete(k);
    knownKits.set(k, kit);
  }
  while (knownKits.size > KNOWN_MAX * 2) knownKits.delete(knownKits.keys().next().value!);
}

/**
 * The kit the reading page wears for a title's world: the one the world's log records (kit.set, kit.lock, look.set) as of
 * `seq`, which is the pin of the story being read (story.world_seq), or live when the story has none; "new" is the version a new
 * story would pin, the world's published one. It must pass checkKit (a look, checkLook). A world whose log holds none, or one that
 * fails, wears the published kit of the sample world built from the same book, else neutral paper. Waits no longer than the other
 * reads: when the database does not answer in time it wears the kit it last had at that version here, else its last current
 * kit, else neutral; never another world's.
 */
export async function currentKitForWorld(worldId: string, { seq = "new", db = lookDb(), limitMs = LIMIT_MS }: { seq?: number | null | "new"; db?: Db; limitMs?: number } = {}): Promise<Kit> {
  const key = `${worldId}@${seq ?? "live"}`;
  const read = (async () => {
    const at = seq === "new" ? await publishedPin(db, worldId) : seq;
    return (await loggedKitAt(db, worldId, at)) ?? (await publishedKitFor(db, worldId));
  })();
  const kit = await within(read, limitMs);
  if (kit) rememberKit(worldId, key, kit, seq === null || seq === "new");
  return kit ?? knownKits.get(key) ?? knownKits.get(worldId) ?? NEUTRAL_KIT;
}

/** The kit a catalogue world wears on its sample pages: its built world's logged kit, else the published kit. */
export async function currentKit(world: WorldId, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<Kit> {
  const logged = async () => {
    const built = await builderWorldFor(db, world);
    return built ? loggedKitAt(db, built.id, null) : null;
  };
  return (await within(logged(), limitMs)) ?? PUBLISHED_KITS[world];
}
