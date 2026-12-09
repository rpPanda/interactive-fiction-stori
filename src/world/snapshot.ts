// A world as it stood at one seq of its log, replayed once and kept. Stories and agents read this, never the live projection.
import type { Db } from "@/src/db";
import { loadOperations } from "./log";
import { mentionsFor } from "./projection";
import { replay, type WorldState } from "./reducer";

export interface WorldSnapshot {
  worldId: string;
  seq: number;
  state: WorldState;
  /** Mentions in the corpus of each active entity: what the projection computes outside the reducer. */
  mentions: Record<string, number>;
}

/** Snapshots kept per isolate; the least recently used goes first. A large world's is a few MB. */
const CACHE_MAX = 6;
const cache = new Map<string, WorldSnapshot>();
/** Reads and builds under way, so callers that miss together wait for one. */
const loading = new Map<string, Promise<WorldSnapshot>>();

/** The seq a new story pins: the world's latest published version, or its current seq if it never was published. */
export async function pinFor(db: Db, worldId: string): Promise<number> {
  const max = (kind?: string) => {
    let query = db.selectFrom("operation").select((eb) => eb.fn.max("seq").as("seq")).where("world_id", "=", worldId);
    if (kind) query = query.where("kind", "=", kind);
    return query.executeTakeFirst();
  };
  const published = (await max("version.publish"))?.seq;
  return Number(published ?? (await max())?.seq ?? 0);
}

/**
 * The world's state replayed to `seq`, written to world_snapshot the first time and read from there afterwards. Every
 * read, the first included, comes from the stored row: its JSONB form is the one form callers see, and when two builds
 * race, both get the row that was written first.
 */
export async function snapshotAt(db: Db, worldId: string, seq: number): Promise<WorldSnapshot> {
  const key = `${worldId}:${seq}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  let pending = loading.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        const snapshot = (await stored(db, worldId, seq)) ?? (await build(db, worldId, seq));
        cache.set(key, snapshot);
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
        return snapshot;
      } finally {
        loading.delete(key);
      }
    })();
    loading.set(key, pending);
  }
  return pending;
}

async function stored(db: Db, worldId: string, seq: number): Promise<WorldSnapshot | null> {
  const row = await db.selectFrom("world_snapshot").select("state").where("world_id", "=", worldId).where("seq", "=", String(seq)).executeTakeFirst();
  if (!row) return null;
  const { state, mentions } = row.state as unknown as Pick<WorldSnapshot, "state" | "mentions">;
  return { worldId, seq, state, mentions };
}

async function build(db: Db, worldId: string, seq: number): Promise<WorldSnapshot> {
  const state = replay((await loadOperations(db, worldId)).filter((op) => op.seq <= seq));
  if (state.seq !== seq) throw new Error(`world ${worldId} has no operation ${seq}; its log ends at ${state.seq}`);
  const found = await mentionsFor(db, worldId, state);
  const mentions = Object.fromEntries([...found.byEntity].map(([id, m]) => [id, m.count]));
  await db
    .insertInto("world_snapshot")
    .values({ world_id: worldId, seq, state: JSON.stringify({ state, mentions }) })
    .onConflict((oc) => oc.columns(["world_id", "seq"]).doNothing())
    .execute();
  return (await stored(db, worldId, seq))!;
}
