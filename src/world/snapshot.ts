// A world as it stood at one seq of its log, replayed once and kept. Stories and agents read this, never the live projection.
import { sql, type RawBuilder } from "kysely";
import type { Db } from "@/src/db";
import type { InteractionRow } from "@/src/viewer/relationships";
import { loadColumns } from "@/src/viewer/map";
import { loadOperations } from "./log";
import { locator, mentionsFor } from "./projection";
import { replay, resolveEntity, type EntityState, type WorldState } from "./reducer";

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
const SNAPSHOT_FORMAT = 1;

const REQUIRED_RECORDS = [
  "entities",
  "profile",
  "voice",
  "devices",
  "interactions",
  "links",
  "facts",
  "events",
  "knowledge",
  "rules",
  "sheets",
  "seats",
  "tensions",
  "invariants",
  "look",
] as const;
const OPTIONAL_RECORDS = ["brief", "checked", "situations", "seeds", "standings", "names", "controls", "desk"] as const;

/** The seq of the world's latest published version, or null if it never was published. A rollback (`of`) names the earlier version's seq. */
export async function publishedPin(db: Db, worldId: string): Promise<number | null> {
  return (await publishedPins(db, [worldId])).get(worldId) ?? null;
}

/** publishedPin for many worlds at once, from one query: each world's pin, or null where it was never published. */
export async function publishedPins(db: Db, worldIds: string[]): Promise<Map<string, number | null>> {
  const pins = new Map<string, number | null>(worldIds.map((id) => [id, null]));
  if (!worldIds.length) return pins;
  const published = await db.selectFrom("operation").select(["world_id", "seq", "payload"]).distinctOn("world_id").where("world_id", "in", worldIds).where("kind", "=", "version.publish").orderBy("world_id").orderBy("seq", "desc").execute();
  for (const row of published) pins.set(row.world_id, (row.payload as { of?: number }).of ?? Number(row.seq));
  return pins;
}

/** The seq a new story pins: the world's latest published version, or its current seq if it never was published. */
export async function pinFor(db: Db, worldId: string): Promise<number> {
  const published = await publishedPin(db, worldId);
  if (published !== null) return published;
  const latest = await db.selectFrom("operation").select((eb) => eb.fn.max("seq").as("seq")).where("world_id", "=", worldId).executeTakeFirst();
  return Number(latest?.seq ?? 0);
}

export interface PublishedVersion {
  /** The operation that published it, which is also the seq a story pins to. */
  seq: number;
  label: string;
  at: Date;
  /** Whether stories begun now pin to it. */
  inUse: boolean;
}

/** The versions an author published, newest first. A rollback publishes an earlier version again; it makes no version of its own, only changes which one is in use. */
export async function publishedVersions(db: Db, worldId: string): Promise<PublishedVersion[]> {
  const rows = await db.selectFrom("operation").select(["seq", "payload", "created_at"]).where("world_id", "=", worldId).where("kind", "=", "version.publish").orderBy("seq", "desc").execute();
  const bodies = rows.map((r) => ({ seq: Number(r.seq), at: r.created_at, ...(r.payload as { label: string; of?: number }) }));
  const pin = bodies[0] ? (bodies[0].of ?? bodies[0].seq) : null;
  return bodies.flatMap((b) => (b.of === undefined ? [{ seq: b.seq, label: b.label, at: b.at, inUse: b.seq === pin }] : []));
}

/** A snapshot's active entities of one kind, the most named first (then by name and id): the order the projection's `entity` rows give. */
export function topEntities(snapshot: { state: Pick<WorldState, "entities">; mentions: Record<string, number> }, kind: string, limit: number): EntityState[] {
  const { state, mentions } = snapshot;
  return Object.values(state.entities)
    .filter((e) => e.status === "active" && e.kind === kind)
    .sort((a, b) => (mentions[b.id] ?? 0) - (mentions[a.id] ?? 0) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
    .slice(0, limit);
}

/**
 * A snapshot's interactions in book order, as the projection stores them (loadInteractions reads those rows for the live
 * world): each between the active entities its two ends now stand for, placed in a part of the book, and left out
 * when it cannot be. Reads the book's structure, which the log does not change, and the log up to the snapshot for ties.
 */
export async function interactionsAt(db: Db, snapshot: WorldSnapshot): Promise<InteractionRow[]> {
  const { worldId, state } = snapshot;
  const firstSeq = new Map<string, number>();
  for (const op of await loadOperations(db, worldId)) {
    if (op.seq > snapshot.seq) break;
    if ("interactionId" in op.body && !firstSeq.has(op.body.interactionId)) firstSeq.set(op.body.interactionId, op.seq);
  }
  const records = Object.entries(state.interactions).map(([id, i]) => ({ id, ...i }));
  const place = await locator(db, worldId, records.flatMap((i) => i.passages.slice(0, 1)), firstSeq);
  const { columnOf } = await loadColumns(db, worldId);
  const order = place.rank(records);
  return records
    .flatMap((i): InteractionRow[] => {
      const fromId = resolveEntity(state, i.fromId);
      const towardId = resolveEntity(state, i.towardId);
      const division = place.division(i.at);
      const columnId = division ? columnOf.get(division) : undefined;
      if (!fromId || !towardId || fromId === towardId || !columnId) return [];
      return [{ id: i.id, fromId, towardId, columnId, at: i.at, summary: i.summary, standings: i.standings, passages: i.passages, quote: i.quote, certainty: i.certainty }];
    })
    .sort((a, b) => order.get(a.id)! - order.get(b.id)!);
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

/** Parts kept per isolate, the oldest going first. A stored snapshot never changes, so neither does a part of it. */
const PARTS_MAX = 60;
const parts = new Map<string, unknown>();

/**
 * One part of a world at a seq, cut out by the database: a snapshot is up to a few MB, and a page that prints one line of it must not
 * fetch it whole. `cut` reads the stored row (its `state` column holds `state` and `mentions`), and `name` names the part. A snapshot
 * never built is built first.
 */
export async function snapshotPart<T>(db: Db, worldId: string, seq: number, name: string, cut: RawBuilder<T>): Promise<T> {
  const key = `${worldId}:${seq}:${name}`;
  if (parts.has(key)) return parts.get(key) as T;
  const read = () => db.selectFrom("world_snapshot").select(cut.as("part")).where("world_id", "=", worldId).where("seq", "=", String(seq)).executeTakeFirst();
  let row = await read();
  if (!row) {
    await snapshotAt(db, worldId, seq);
    row = await read();
  }
  const part = row!.part as T;
  parts.set(key, part);
  while (parts.size > PARTS_MAX) parts.delete(parts.keys().next().value!);
  return part;
}

/** The world's profile at a seq: its summary, setting and period lines. */
export const snapshotProfile = (db: Db, worldId: string, seq: number) =>
  snapshotPart(db, worldId, seq, "profile", sql<WorldState["profile"]>`state->'state'->'profile'`);

/** The world's recorded look, or kit, at a seq; undefined when it has none. */
export const snapshotLook = async (db: Db, worldId: string, seq: number): Promise<unknown> =>
  (await snapshotPart(db, worldId, seq, "look", sql<unknown>`state->'state'->'look'->'look'->'look'`)) ?? undefined;

async function stored(db: Db, worldId: string, seq: number): Promise<WorldSnapshot | null> {
  const row = await db.selectFrom("world_snapshot").select("state").where("world_id", "=", worldId).where("seq", "=", String(seq)).executeTakeFirst();
  if (!row) return null;
  const envelope = row.state;
  if (!isObject(envelope)) throw new Error(`invalid world snapshot at ${worldId}:${seq}`);
  const marked = Object.prototype.hasOwnProperty.call(envelope, "format");
  if (marked && envelope.format !== SNAPSHOT_FORMAT) throw new Error(`unsupported world snapshot format at ${worldId}:${seq}`);
  const expectedKeys = marked ? ["format", "state", "mentions"] : ["state", "mentions"];
  if (!hasOnlyKeys(envelope, expectedKeys) || !validState(envelope.state, seq) || !validMentions(envelope.mentions)) {
    throw new Error(`invalid world snapshot at ${worldId}:${seq}`);
  }
  return { worldId, seq, state: envelope.state as unknown as WorldState, mentions: envelope.mentions as Record<string, number> };
}

async function build(db: Db, worldId: string, seq: number): Promise<WorldSnapshot> {
  const state = replay((await loadOperations(db, worldId)).filter((op) => op.seq <= seq));
  if (state.seq !== seq) throw new Error(`world ${worldId} has no operation ${seq}; its log ends at ${state.seq}`);
  const found = await mentionsFor(db, worldId, state);
  const mentions = Object.fromEntries([...found.byEntity].map(([id, m]) => [id, m.count]));
  await db
    .insertInto("world_snapshot")
    .values({ world_id: worldId, seq, state: JSON.stringify({ format: SNAPSHOT_FORMAT, state, mentions }) })
    .onConflict((oc) => oc.columns(["world_id", "seq"]).doNothing())
    .execute();
  return (await stored(db, worldId, seq))!;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function hasOnlyKeys(value: Record<string, unknown>, expected: string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function validState(value: unknown, seq: number): value is WorldState {
  if (!isObject(value) || typeof value.seq !== "number" || !Number.isSafeInteger(value.seq) || value.seq !== seq || value.seq < 0) return false;
  if (!REQUIRED_RECORDS.every((key) => isObjectMap(value[key]))) return false;
  if (!isObject(value.dependencies) || !Object.values(value.dependencies).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string"))) return false;
  if (!isObject(value.personas) || !Object.values(value.personas).every((id) => typeof id === "string")) return false;
  if (OPTIONAL_RECORDS.some((key) => key in value && !isObject(value[key]))) return false;
  if (["brief", "situations", "seeds", "standings", "desk"].some((key) => key in value && !isObjectMap(value[key]))) return false;
  if (value.checked !== undefined && (!isObject(value.checked) || !Object.values(value.checked).every((checked) => checked === true))) return false;
  if (value.rating !== undefined && value.rating !== "everyone" && value.rating !== "teens" && value.rating !== "adults") return false;
  if (value.ready !== undefined && value.ready !== true) return false;
  if (!Array.isArray(value.versions) || !value.versions.every(validVersion)) return false;
  return true;
}

function isObjectMap(value: unknown): value is Record<string, Record<string, unknown>> {
  return isObject(value) && Object.values(value).every(isObject);
}

function validVersion(value: unknown): boolean {
  if (!isObject(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.every((key) => key === "label" || key === "seq" || key === "of") &&
    typeof value.label === "string" &&
    typeof value.seq === "number" &&
    Number.isSafeInteger(value.seq) &&
    Number(value.seq) > 0 &&
    (value.of === undefined || (typeof value.of === "number" && Number.isSafeInteger(value.of) && value.of > 0))
  );
}

function validMentions(value: unknown): value is Record<string, number> {
  return isObject(value) && Object.values(value).every((count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0);
}
