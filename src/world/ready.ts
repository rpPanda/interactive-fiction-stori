// Whether an author has rated a world and called it ready for a story. Server code only.
import type { Db } from "@/src/db";
import { applyEdits } from "./edits";
import type { OperationBody, Rating } from "./operations";
import { OperationRejected } from "./reducer";
import { visibilityOf, type WorldGate } from "@/src/publishing/visibility";

const KINDS = ["world.rating.set", "world.ready", "world.unready"];

export interface Readiness {
  rating: Rating | null;
  readyAt: Date | null;
}

/** Folds a world's rating, ready and unready operations, oldest first, into what the reducer would hold. */
function fold(rows: { kind: string; payload: unknown; created_at: Date }[]): Readiness {
  const out: Readiness = { rating: null, readyAt: null };
  for (const row of rows) {
    if (row.kind === "world.rating.set") out.rating = (row.payload as Extract<OperationBody, { kind: "world.rating.set" }>).rating;
    else if (row.kind === "world.unready") out.readyAt = null;
    else out.readyAt ??= row.created_at;
  }
  return out;
}

/** A world's rating and when it was marked ready, from the log's rating and ready operations alone. */
export async function readiness(db: Db, worldId: string): Promise<Readiness> {
  const rows = await db
    .selectFrom("operation")
    .select(["kind", "payload", "created_at"])
    .where("world_id", "=", worldId)
    .where("kind", "in", KINDS)
    .orderBy("seq")
    .execute();
  return fold(rows);
}

export type ReadyWorld = { id: string; name: string; rating: Rating; readyAt: Date } & WorldGate;

/**
 * The worlds an author has marked ready and not taken off the shelf, not archived ones, oldest first. A world keeps its
 * latest rating. Each carries who owns it and who may open it (src/publishing/visibility.ts); this list itself filters on none of that.
 */
export async function readyWorlds(db: Db): Promise<ReadyWorld[]> {
  const rows = await db
    .selectFrom("operation")
    .innerJoin("world", "world.id", "operation.world_id")
    .select(["operation.world_id", "world.name", "world.owner_id", "world.visibility", "world.share_key", "world.removed_at", "operation.kind", "operation.payload", "operation.created_at"])
    .where("world.archived_at", "is", null)
    .where("operation.kind", "in", KINDS)
    .orderBy("operation.world_id")
    .orderBy("operation.seq")
    .execute();
  const byWorld = new Map<string, { head: (typeof rows)[number]; rows: typeof rows }>();
  for (const row of rows) {
    const entry = byWorld.get(row.world_id) ?? { head: row, rows: [] };
    entry.rows.push(row);
    byWorld.set(row.world_id, entry);
  }
  const ready: ReadyWorld[] = [];
  for (const [id, { head, rows: own }] of byWorld) {
    const { rating, readyAt } = fold(own);
    if (!rating || !readyAt) continue;
    ready.push({ id, name: head.name, rating, readyAt, owner_id: head.owner_id, visibility: visibilityOf(head.visibility), share_key: head.share_key, removed_at: head.removed_at });
  }
  return ready.sort((a, b) => a.readyAt.getTime() - b.readyAt.getTime() || (a.id < b.id ? -1 : 1));
}

async function append(db: Db, worldId: string, body: OperationBody, actor: string) {
  const { rejected } = await applyEdits(db, worldId, [body], actor);
  if (rejected.length) throw new OperationRejected(rejected[0].reason);
}

/** Sets the world's rating as a curator edit; a later call replaces it. Setting the rating it already has changes nothing. */
export async function setRating(db: Db, worldId: string, rating: Rating, actor: string): Promise<void> {
  if ((await readiness(db, worldId)).rating === rating) return;
  await append(db, worldId, { kind: "world.rating.set", rating }, actor);
}

/**
 * Marks the world ready for a story. Throws OperationRejected, in plain words, when it has no rating or no look.
 * Already ready changes nothing.
 */
export async function markReady(db: Db, worldId: string, actor: string): Promise<void> {
  if ((await readiness(db, worldId)).readyAt) return;
  await append(db, worldId, { kind: "world.ready" }, actor);
}

/** Takes the world off the shelf, as a logged curator operation. Throws OperationRejected, in plain words, when it is not ready. Stories already begun keep going. */
export async function unmarkReady(db: Db, worldId: string, actor: string): Promise<void> {
  await append(db, worldId, { kind: "world.unready" }, actor);
}
