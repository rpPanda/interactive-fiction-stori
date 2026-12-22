// A reader's own layer on a world (plan/book-engine/f-per-reader-world.md, F1, F2, F8). The shared world stays as its
// author published it; what a reader's stories establish is kept per reader and per world, and the reader's view is the
// world's base snapshot with the reader's operations replayed on top, through the same reducer. Only a few kinds of
// change may sit in the layer, and a new record in it always lies after the book: its `at` is the book's last part and it
// cites no paragraph (the story's own words are its quote).
import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { loadColumns } from "@/src/viewer/map";
import { CORE_LINKS, OperationBody, QUOTE_MAX } from "./operations";
import { apply, OperationRejected, type WorldState } from "./reducer";
import { pinFor, snapshotAt, type WorldSnapshot } from "./snapshot";

type Body = OperationBody;

/** What a reader's layer takes: the rest of the reducer's kinds are the author's. */
export const READER_KINDS = ["fact.state", "fact.revise", "relationship.interact", "knowledge.record", "event.add", "entity.add", "sheet.set"] as const;
export type ReaderKind = (typeof READER_KINDS)[number];
/** The one field of a character's sheet a story may change. */
export const READER_SHEET_FIELD = "status";
/** Who wrote a change: the chronicler (a story's text), the characters' reflection between stories, or a finished story's hero joining the world. */
export const READER_ACTORS = ["chronicler", "reflection", "legacy"] as const;
export type ReaderActor = (typeof READER_ACTORS)[number];

/** What an update to a new edition could not take: listed for the reader. */
export interface Dropped {
  kind: string;
  text: string;
  reason: string;
  storyId: string;
  chapter: number;
}

/** A title the reader's world suggests they read next: shown to them with a one-click ask, never planned by itself. */
export interface NextRead {
  /** The story whose ending the suggestion was made at. */
  storyId: string;
  title: string;
  premise: string;
  /** Characters of the reader's world the story would feature, by entity id. */
  featured: string[];
  /** The id of the story seed the author approved (Engine I3) that it grows from, when it does. */
  seedId?: string;
  madeAt: string;
}

export interface ReaderWorld {
  id: string;
  readerId: string;
  worldId: string;
  baseSeq: number;
  parentId: string | null;
  dropped: Dropped[];
  nextRead: NextRead | null;
  createdAt: Date;
  endedAt: Date | null;
}

export interface ReaderOperation {
  seq: number;
  body: Body;
  actor: ReaderActor;
  storyId: string;
  chapter: number;
  /** For a belief: the events (by id) it was rebuilt from. */
  cites: string[];
  createdAt: Date;
}

export interface NewReaderOperation {
  body: Body;
  actor: ReaderActor;
  storyId: string;
  chapter: number;
  cites?: string[];
}

/** The world's snapshot with the reader's operations on top. `seq` stays the base's, so it still names an edition. */
export interface ReaderSnapshot extends WorldSnapshot {
  readerWorldId: string;
  /** The characters (and any other entity) the layer added: people a story invented, and legacy heroes. */
  invented: string[];
}

const rowOf = (r: {
  id: string;
  reader_id: string;
  world_id: string;
  base_seq: string;
  parent_id: string | null;
  dropped: unknown;
  next_read: unknown;
  created_at: Date;
  ended_at: Date | null;
}): ReaderWorld => ({
  id: r.id,
  readerId: r.reader_id,
  worldId: r.world_id,
  baseSeq: Number(r.base_seq),
  parentId: r.parent_id,
  dropped: (r.dropped as Dropped[]) ?? [],
  nextRead: (r.next_read as NextRead | null) ?? null,
  createdAt: r.created_at,
  endedAt: r.ended_at,
});

export async function getReaderWorld(db: Db, id: string): Promise<ReaderWorld | null> {
  const row = await db.selectFrom("reader_world").selectAll().where("id", "=", id).executeTakeFirst();
  return row ? rowOf(row) : null;
}

/** The reader's world now: the one not ended, or null before they have begun a story in this world. */
export async function currentReaderWorld(db: Db, readerId: string, worldId: string): Promise<ReaderWorld | null> {
  const row = await db.selectFrom("reader_world").selectAll().where("reader_id", "=", readerId).where("world_id", "=", worldId).where("ended_at", "is", null).executeTakeFirst();
  return row ? rowOf(row) : null;
}

/** The reader's world, begun on the edition new stories read when they have none yet. */
export async function ensureReaderWorld(db: Db, readerId: string, worldId: string): Promise<ReaderWorld> {
  const have = await currentReaderWorld(db, readerId, worldId);
  if (have) return have;
  await db
    .insertInto("reader_world")
    .values({ id: randomUUID(), reader_id: readerId, world_id: worldId, base_seq: await pinFor(db, worldId), parent_id: null })
    .onConflict((oc) => oc.columns(["reader_id", "world_id"]).where("ended_at", "is", null).doNothing())
    .execute();
  return (await currentReaderWorld(db, readerId, worldId))!;
}

/**
 * The reader's current world, with its row locked for the caller's transaction (begun now if they have none): the lock an update to a
 * new edition and "Start fresh" also take, so a story begun while one of them is under way either attaches before it, and is moved with
 * the others, or waits for it and attaches to the world that replaced the old one. One that finds its world ended when the lock is
 * granted looks again, at the world that is now the reader's.
 */
export async function lockReaderWorld(trx: Db, readerId: string, worldId: string): Promise<ReaderWorld> {
  for (let tries = 0; tries < 5; tries++) {
    await ensureReaderWorld(trx, readerId, worldId);
    const row = await trx.selectFrom("reader_world").selectAll().where("reader_id", "=", readerId).where("world_id", "=", worldId).where("ended_at", "is", null).forUpdate().executeTakeFirst();
    if (row) return rowOf(row);
  }
  throw new Error(`no current world of ${readerId} to lock`);
}

/** The part of the book a reader's new records lie in: its last, so the reader's story comes after the book. Null for a world with no text. */
export async function endOfBook(db: Db, worldId: string): Promise<string | null> {
  const { columns } = await loadColumns(db, worldId);
  return columns.at(-1)?.address ?? null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Why a change may not sit in a reader's layer, or null. The reducer then holds it to the world's own rules. A new record
 * lies after the book and cites no paragraph; a fact may be revised only in what a story can change of it (that it ended,
 * is disputed, was confirmed, its note and quote), never what it joins or where.
 */
export function readerRefusal(body: Body, state: WorldState, end: string | null): string | null {
  switch (body.kind) {
    case "entity.add":
      if (body.entityKind !== "character") return "a reader's world adds only invented characters";
      if (body.sourceDivisions.length) return "an invented character is not found in a part of the book";
      return null;
    case "sheet.set":
      if (body.field !== READER_SHEET_FIELD) return `a reader's world sets only a character's ${READER_SHEET_FIELD}`;
      if (!body.text) return `a ${READER_SHEET_FIELD} line is not taken away`;
      return body.passages.length ? "a story's status line cites no paragraph of the book" : null;
    case "fact.revise": {
      const was = state.facts[body.factId];
      if (!was) return null;
      if (was.subjectId !== body.subjectId || was.objectId !== body.objectId || was.link !== body.link || was.at !== body.at || !same(was.passages, body.passages)) return "a story cannot change what a fact joins or where it stands";
      if (was.says !== body.says && !(was.says !== null && body.says === null)) return "a claim becomes a fact only when it is confirmed, and no fact becomes a claim";
      return null;
    }
    case "fact.state":
    case "event.add":
    case "knowledge.record":
    case "relationship.interact":
      if (!end) return "this world has no text for a story to come after";
      if (body.at !== end) return "a reader's records lie after the book";
      if (body.passages.length) return "a reader's records cite no paragraph of the book";
      return null;
    default:
      return `a reader's world does not take ${body.kind}`;
  }
}

/** The reader's operations in order, optionally only through a pinned sequence. */
export async function loadReaderOperations(db: Db, readerWorldId: string, upTo?: number): Promise<ReaderOperation[]> {
  let query = db.selectFrom("reader_world_operation").selectAll().where("reader_world_id", "=", readerWorldId);
  if (upTo !== undefined) query = query.where("seq", "<=", String(upTo));
  const rows = await query.orderBy("seq").execute();
  return rows.map((r) => ({ seq: Number(r.seq), body: r.payload as Body, actor: r.actor as ReaderActor, storyId: r.story_id, chapter: r.chapter, cites: r.cites as string[], createdAt: r.created_at }));
}

const asOperation = (state: WorldState, body: Body, actor: string): Parameters<typeof apply>[1] => ({ id: randomUUID(), seq: state.seq + 1, body, layer: "curator", actor, proposalId: null });

/** The base state with each stored operation replayed on it; an operation the reducer no longer takes is skipped, so a page never breaks on it. */
function replayOver(base: WorldState, ops: ReaderOperation[]): WorldState {
  let state = base;
  for (const op of ops) {
    try {
      state = apply(state, asOperation(state, op.body, op.actor));
    } catch (e) {
      if (!(e instanceof OperationRejected)) throw e;
    }
  }
  return state;
}

const CACHE_MAX = 6;
const cache = new Map<string, ReaderSnapshot>();

/** How many operations a reader's world holds now: the cutoff a story that begins in it reads it at. */
export async function readerOpsNow(db: Db, readerWorldId: string): Promise<number> {
  const row = await db.selectFrom("reader_world_operation").select((eb) => eb.fn.max("seq").as("seq")).where("reader_world_id", "=", readerWorldId).executeTakeFirst();
  return Number(row?.seq ?? 0);
}

/**
 * The reader's view of their world: the base at their edition, with their operations on top. Cached per isolate by how many
 * operations it holds. With `ops`, the view as the world stood when it held that many, which is how a story that began then reads it.
 * A caller that already loaded the operation list may pass it to avoid a second read.
 */
export async function readerSnapshot(db: Db, readerWorldId: string, ops?: number | null, loadedOperations?: ReaderOperation[]): Promise<ReaderSnapshot> {
  const rw = await getReaderWorld(db, readerWorldId);
  if (!rw) throw new Error(`no reader world ${readerWorldId}`);
  const all = loadedOperations ?? (await loadReaderOperations(db, readerWorldId, ops ?? undefined));
  const upTo = ops === undefined || ops === null ? all : all.filter((o) => o.seq <= ops);
  return snapshotOf(db, rw, upTo);
}

async function snapshotOf(db: Db, rw: ReaderWorld, ops: ReaderOperation[]): Promise<ReaderSnapshot> {
  const readerWorldId = rw.id;
  const key = `${readerWorldId}:${ops.length}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const base = await snapshotAt(db, rw.worldId, rw.baseSeq);
  const state = replayOver(base.state, ops);
  const snapshot: ReaderSnapshot = {
    worldId: rw.worldId,
    seq: rw.baseSeq,
    state,
    mentions: base.mentions,
    readerWorldId,
    invented: Object.keys(state.entities).filter((id) => !base.state.entities[id]),
  };
  cache.set(key, snapshot);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return snapshot;
}

export interface Appended {
  applied: { seq: number; body: Body }[];
  rejected: { index: number; reason: string }[];
  /** True when nothing was written because the world had ended, or `guard` said no: the caller must not go on as if it had been. */
  skipped?: boolean;
}

export interface AppendOptions {
  /** Asked once the world's row is locked and the world is current, before anything is written; false writes nothing. */
  guard?: (trx: Db, rw: ReaderWorld) => Promise<boolean>;
  /** Run in the same transaction after the last write, so what the caller records beside the changes commits or fails with them. */
  then?: (trx: Db) => Promise<void>;
}

/**
 * Validates each change against the reader's view as it now stands (the layer's own rules, then the reducer's) and appends
 * the valid ones in order. The reader's world row is locked for the transaction, so appends to one world are serial.
 */
export async function appendReaderOperations(db: Db, readerWorldId: string, ops: NewReaderOperation[], options: AppendOptions = {}): Promise<Appended> {
  return db.transaction().execute(async (trx) => {
    const row = await trx.selectFrom("reader_world").selectAll().where("id", "=", readerWorldId).forUpdate().executeTakeFirstOrThrow();
    const rw = rowOf(row);
    if (rw.endedAt) return { applied: [], rejected: ops.map((_, index) => ({ index, reason: "this world was replaced by a later one" })), skipped: true };
    if (options.guard && !(await options.guard(trx, rw))) return { applied: [], rejected: [], skipped: true };
    const stored = await loadReaderOperations(trx, readerWorldId);
    let state = replayOver((await snapshotAt(trx, rw.worldId, rw.baseSeq)).state, stored);
    const end = await endOfBook(trx, rw.worldId);
    const applied: Appended["applied"] = [];
    const rejected: Appended["rejected"] = [];
    for (const [index, op] of ops.entries()) {
      const parsed = OperationBody.safeParse(op.body);
      if (!parsed.success) {
        rejected.push({ index, reason: `invalid operation: ${parsed.error.message.slice(0, 200)}` });
        continue;
      }
      const refusal = readerRefusal(parsed.data, state, end);
      if (refusal) {
        rejected.push({ index, reason: refusal });
        continue;
      }
      try {
        state = apply(state, asOperation(state, parsed.data, op.actor));
      } catch (e) {
        if (!(e instanceof OperationRejected)) throw e;
        rejected.push({ index, reason: e.message });
        continue;
      }
      const seq = stored.length + applied.length + 1;
      applied.push({ seq, body: parsed.data });
      await trx
        .insertInto("reader_world_operation")
        .values({ reader_world_id: readerWorldId, seq, kind: parsed.data.kind, payload: JSON.stringify(parsed.data), actor: op.actor, story_id: op.storyId, chapter: op.chapter, cites: JSON.stringify(op.cites ?? []) })
        .execute();
    }
    await options.then?.(trx);
    return { applied, rejected };
  });
}

/** A UUID made from words, so the same change in the same world and story has the same id and cannot be recorded twice. */
export function stableId(...parts: string[]): string {
  const h = createHash("sha256").update(parts.join("\u0000")).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The operations of a world's log that change nothing a story reads. */
const NOT_CONTENT = ["world.ready", "world.unready", "world.discovery.set", "version.publish"];

/** Whether the world's log holds a change a story reads between two seqs, in either order. */
async function contentBetween(db: Db, worldId: string, a: number, b: number): Promise<boolean> {
  if (a === b) return false;
  const [from, to] = [Math.min(a, b), Math.max(a, b)];
  const changed = await db.selectFrom("operation").select("seq").where("world_id", "=", worldId).where("seq", ">", String(from)).where("seq", "<=", String(to)).where("kind", "not in", NOT_CONTENT).limit(1).executeTakeFirst();
  return Boolean(changed);
}

/** Whether the edition new stories read holds something the reader's world has not been built on: a different pin with content between. */
export async function newerEdition(db: Db, rw: Pick<ReaderWorld, "worldId" | "baseSeq">): Promise<number | null> {
  const pin = await pinFor(db, rw.worldId);
  return (await contentBetween(db, rw.worldId, pin, rw.baseSeq)) ? pin : null;
}

/** Whether a plan made on the current edition may read this reader's world: it is built on content the current edition holds. */
export const readsCurrentEdition = async (db: Db, rw: Pick<ReaderWorld, "worldId" | "baseSeq">): Promise<boolean> => (await newerEdition(db, rw)) === null;

/**
 * The reader's world a story may be written from: the one it was begun in, in this world, built on the content the story's
 * own pin holds (the view its plan and casting read), else null and the story reads the world as the author has it. A world the
 * reader has since started fresh is still the one the story in progress was begun in. Null for a story that pinned nothing.
 */
export async function readerWorldAtPin(db: Db, readerWorldId: string | null, worldId: string, pin: number | string | null): Promise<string | null> {
  const rw = readerWorldId && pin !== null ? await getReaderWorld(db, readerWorldId) : null;
  return rw && rw.worldId === worldId && !(await contentBetween(db, worldId, Number(pin), rw.baseSeq)) ? rw.id : null;
}

/** The people and places a change names: who it is about. */
export function partiesOf(body: Body): string[] {
  switch (body.kind) {
    case "fact.state":
    case "fact.revise":
      return [body.subjectId, body.objectId, ...(body.says ? [body.says] : [])];
    case "event.add":
      return body.participants;
    case "knowledge.record":
      return [body.whoId, ...(body.otherId ? [body.otherId] : [])];
    case "relationship.interact":
      return [body.fromId, body.towardId];
    case "sheet.set":
      return [body.entityId];
    default:
      return [];
  }
}

const lineOf = (body: Body): string => {
  switch (body.kind) {
    case "fact.state":
    case "fact.revise":
      return body.note || body.quote || body.link;
    case "event.add":
    case "relationship.interact":
      return body.summary;
    case "knowledge.record":
      return body.what;
    case "entity.add":
      return body.name;
    case "sheet.set":
      return body.text;
    default:
      return body.kind;
  }
};

/**
 * "Update to the new edition": a new world on the edition new stories read, with this reader's operations replayed onto it in
 * order. Each goes through the same checks and the reducer again, so one that no longer applies (a fact the author took away, a
 * character who is gone) is dropped and listed; the rest keep their story and chapter. The old world is ended, kept as the new
 * one's parent, and the stories it held move to the new one. Null when there is nothing newer to update to.
 */
export async function rebaseReaderWorld(db: Db, readerWorldId: string): Promise<{ id: string; kept: number; dropped: Dropped[] } | null> {
  return db.transaction().execute(async (trx) => {
    const row = await trx.selectFrom("reader_world").selectAll().where("id", "=", readerWorldId).forUpdate().executeTakeFirstOrThrow();
    const old = rowOf(row);
    if (old.endedAt) return null;
    const base = await newerEdition(trx, old);
    if (base === null) return null;
    const end = await endOfBook(trx, old.worldId);
    let state = (await snapshotAt(trx, old.worldId, base)).state;
    const kept: { op: ReaderOperation; body: Body }[] = [];
    const dropped: Dropped[] = [];
    for (const op of await loadReaderOperations(trx, old.id)) {
      // A record the reader's stories made lies after the book, wherever the book now ends; a revision keeps the place of the fact it revises.
      const body = op.body.kind === "fact.revise" ? { ...op.body, at: state.facts[op.body.factId]?.at ?? op.body.at } : "at" in op.body ? ({ ...op.body, at: end ?? op.body.at } as Body) : op.body;
      const refusal = readerRefusal(body, state, end);
      try {
        if (refusal) throw new OperationRejected(refusal);
        state = apply(state, asOperation(state, body, op.actor));
        kept.push({ op, body });
      } catch (e) {
        if (!(e instanceof OperationRejected)) throw e;
        dropped.push({ kind: op.body.kind, text: lineOf(op.body).slice(0, 200), reason: e.message, storyId: op.storyId, chapter: op.chapter });
      }
    }
    const id = randomUUID();
    await trx.updateTable("reader_world").set({ ended_at: new Date() }).where("id", "=", old.id).execute();
    await trx
      .insertInto("reader_world")
      .values({ id, reader_id: old.readerId, world_id: old.worldId, base_seq: base, parent_id: old.id, dropped: JSON.stringify(dropped), next_read: old.nextRead ? JSON.stringify(old.nextRead) : null })
      .execute();
    for (const [i, { op, body }] of kept.entries()) {
      await trx
        .insertInto("reader_world_operation")
        .values({ reader_world_id: id, seq: i + 1, kind: body.kind, payload: JSON.stringify(body), actor: op.actor, story_id: op.storyId, chapter: op.chapter, cites: JSON.stringify(op.cites) })
        .execute();
    }
    // Where the stories still being told write their chronicle. What they read (read_world_id, read_world_ops) stays the layer they began in.
    await trx.updateTable("story").set({ reader_world_id: id }).where("reader_world_id", "=", old.id).where("chronicle_done", "=", false).execute();
    return { id, kept: kept.length, dropped };
  });
}

/**
 * "Start fresh": ends the reader's world and begins an empty one on the current edition. The old one stays, ended, as the new one's
 * history. A story still being told goes on reading the world it began in, and writes what it goes on to establish into the new one.
 */
export async function startFresh(db: Db, readerId: string, worldId: string): Promise<ReaderWorld> {
  return db.transaction().execute(async (trx) => {
    const ended = await trx.updateTable("reader_world").set({ ended_at: new Date() }).where("reader_id", "=", readerId).where("world_id", "=", worldId).where("ended_at", "is", null).returning("id").execute();
    const id = randomUUID();
    await trx.insertInto("reader_world").values({ id, reader_id: readerId, world_id: worldId, base_seq: await pinFor(trx, worldId), parent_id: null }).execute();
    if (ended.length) await trx.updateTable("story").set({ reader_world_id: id }).where("reader_world_id", "in", ended.map((e) => e.id)).where("chronicle_done", "=", false).execute();
    return (await getReaderWorld(trx, id))!;
  });
}

/**
 * Moves an anonymous reader's worlds to the account they sign in to (src/identity/merge.ts). Where the account already has a
 * current world for the same world, that one stays current and the anonymous one is ended and kept as history; otherwise the
 * anonymous one becomes the account's. Run again, it finds nothing to move.
 */
export async function moveReaderWorlds(trx: Db, fromReaderId: string, toReaderId: string): Promise<void> {
  const mine = await trx.selectFrom("reader_world").select(["id", "world_id", "ended_at"]).where("reader_id", "=", fromReaderId).execute();
  for (const rw of mine) {
    const taken = !rw.ended_at && (await trx.selectFrom("reader_world").select("id").where("reader_id", "=", toReaderId).where("world_id", "=", rw.world_id).where("ended_at", "is", null).executeTakeFirst());
    await trx
      .updateTable("reader_world")
      .set({ reader_id: toReaderId, ...(taken ? { ended_at: new Date() } : {}) })
      .where("id", "=", rw.id)
      .execute();
  }
}

/** The words a reader reads for one change, with the people it is about named. */
export function describeChange(state: WorldState, body: Body): string {
  const name = (id: string | null) => (id ? (state.entities[id]?.name ?? "someone") : "someone");
  switch (body.kind) {
    case "fact.state":
    case "fact.revise": {
      const label = (CORE_LINKS[body.link] ?? state.links[body.link])?.label ?? body.link;
      const said = `${name(body.subjectId)} ${label} ${name(body.objectId)}`;
      const note = body.note ? `: ${body.note}` : "";
      return body.says ? `${name(body.says)} says ${said}${note}` : `${said}${note}`;
    }
    case "event.add":
      return body.summary;
    case "relationship.interact":
      return `${name(body.fromId)} toward ${name(body.towardId)}: ${body.summary}`;
    case "knowledge.record":
      return `${name(body.whoId)} ${body.act} ${body.what}`;
    case "entity.add":
      return `${body.name} joined this world${body.description ? `: ${body.description}` : ""}`;
    case "sheet.set":
      return `${name(body.entityId)}, ${body.field}: ${body.text}`;
    default:
      return body.kind;
  }
}

/** A quote as stored for a change: the story's own words, cut to what a record holds. */
export const quoteOf = (text: string): string => text.slice(0, QUOTE_MAX);
