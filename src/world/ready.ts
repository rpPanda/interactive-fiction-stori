// Whether an author has rated a world and called it ready for a story, and whether search engines may list its samples. Server code only.
import type { Db } from "@/src/db";
import { withAdvisoryLock } from "@/src/db/lock";
import { applyEdits, applyEditsInTransaction } from "./edits";
import type { OperationBody, Rating } from "./operations";
import { OperationRejected } from "./reducer";
import { addressFor, WORLD_ADDRESS_LOCK } from "./address";
import { DISCOVERY_NEEDS_PUBLIC, DISCOVERY_STALE, type ListingBlock } from "@/src/publishing/messages";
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

export type ReadyWorld = { id: string; name: string; address: string | null; rating: Rating; readyAt: Date } & WorldGate;

/**
 * The worlds an author has marked ready and not taken off the shelf, not archived ones, oldest first. A world keeps its
 * latest rating. Each carries who owns it and who may open it (src/publishing/visibility.ts); this list itself filters on none of that.
 */
export async function readyWorlds(db: Db): Promise<ReadyWorld[]> {
  const rows = await db
    .selectFrom("operation")
    .innerJoin("world", "world.id", "operation.world_id")
    .select(["operation.world_id", "world.name", "world.address", "world.owner_id", "world.visibility", "world.share_key", "world.removed_at", "operation.kind", "operation.payload", "operation.created_at"])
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
    ready.push({ id, name: head.name, address: head.address, rating, readyAt, owner_id: head.owner_id, visibility: visibilityOf(head.visibility), share_key: head.share_key, removed_at: head.removed_at });
  }
  return ready.sort((a, b) => a.readyAt.getTime() - b.readyAt.getTime() || (a.id < b.id ? -1 : 1));
}

/** Fills missing addresses for ready worlds in order. The caller holds WORLD_ADDRESS_LOCK before any row lock. */
export async function assignAddressesInTransaction(trx: Db): Promise<void> {
  let worlds = await readyWorlds(trx);
  const missing = worlds.filter((world) => world.address === null);
  if (!missing.length) return;
  // Names can change without the address lock. Lock missing rows, then read the ready list again so a rename cannot
  // commit between reading a name and permanently assigning an address derived from it.
  await trx
    .selectFrom("world")
    .select("id")
    .where("id", "in", missing.map((world) => world.id))
    .orderBy("id")
    .forUpdate()
    .execute();
  worlds = await readyWorlds(trx);
  const stored = await trx.selectFrom("world").select("address").where("address", "is not", null).execute();
  const taken = new Set(stored.flatMap((row) => (row.address === null ? [] : [row.address])));
  for (const world of worlds) {
    if (world.address !== null) continue;
    const address = addressFor(world.name, world.id, taken);
    await trx.updateTable("world").set({ address }).where("id", "=", world.id).where("address", "is", null).execute();
    taken.add(address);
  }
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
 * Marks the world ready for a story and assigns its address once. Throws OperationRejected, in plain words, when it has no
 * rating or no look. Already ready changes nothing.
 */
export async function markReady(db: Db, worldId: string, actor: string): Promise<void> {
  await withAdvisoryLock(db, WORLD_ADDRESS_LOCK, { wait: true }, async (trx) => {
    const world = await trx.selectFrom("world").select(["name", "address"]).where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    if ((await readiness(trx, worldId)).readyAt) return;
    await assignAddressesInTransaction(trx);
    const { rejected } = await applyEditsInTransaction(trx, worldId, [{ kind: "world.ready" }], actor);
    if (rejected.length) throw new OperationRejected(rejected[0].reason);
    if (world.address !== null) return;
    const stored = await trx.selectFrom("world").select("address").where("address", "is not", null).execute();
    const taken = new Set(stored.flatMap((row) => (row.address === null ? [] : [row.address])));
    const address = addressFor(world.name, worldId, taken);
    await trx.updateTable("world").set({ address }).where("id", "=", worldId).where("address", "is", null).execute();
  });
}

/** Takes the world off the shelf, as a logged curator operation. Throws OperationRejected, in plain words, when it is not ready. Stories already begun keep going. */
export async function unmarkReady(db: Db, worldId: string, actor: string): Promise<void> {
  await append(db, worldId, { kind: "world.unready" }, actor);
}

/** The author's latest choice on search listing, and whether it still holds: `current` only while the world is as it was when they chose. */
export interface DiscoveryConsent {
  listed: boolean;
  current: boolean;
}

/**
 * The author's latest choice on search listing (G4), read from the log. Every change to the world's eligibility moves its
 * guest_edition_generation (migration 0042: visibility, taken down, archived, rating, ready or unready, its books and their rights),
 * so a choice made before the change stops holding until it is made again.
 */
export async function discoveryConsent(db: Db, worldId: string): Promise<DiscoveryConsent> {
  const latest = await db
    .selectFrom("operation")
    .select("payload")
    .where("world_id", "=", worldId)
    .where("kind", "=", "world.discovery.set")
    .orderBy("seq", "desc")
    .executeTakeFirst();
  const choice = latest?.payload as Extract<OperationBody, { kind: "world.discovery.set" }> | undefined;
  if (!choice?.listed) return { listed: false, current: false };
  const world = await db.selectFrom("world").select("guest_edition_generation").where("id", "=", worldId).executeTakeFirst();
  return { listed: true, current: world !== undefined && choice.generation === Number(world.guest_edition_generation) };
}

/**
 * What keeps a world's sample stories from being listed, in the order the Ready page shows them; empty when nothing does.
 * Listing needs a rating, a ready mark, everyone on ifstori, and a world that is neither taken down nor archived.
 */
export function listingBlocks(world: { visibility: string; removed_at: Date | null; archived_at: Date | null }, { rating, readyAt }: Readiness): ListingBlock[] {
  const blocks: ListingBlock[] = [];
  if (world.removed_at) blocks.push("taken-down");
  if (world.archived_at) blocks.push("archived");
  if (visibilityOf(world.visibility) !== "public") blocks.push("not-public");
  if (!rating) blocks.push("no-rating");
  if (!readyAt) blocks.push("not-ready");
  return blocks;
}

/**
 * Records the author's choice on search listing. Listing needs a world ready for a story with a rating, public, not taken down and
 * not archived; taking the choice back needs none of that. A choice already in force changes nothing. The world row is locked for the
 * whole write, so the generation recorded is the one the choice is made against. A form passes the generation it was drawn at as
 * `shownAt`: listing from a page the world has since moved past is refused, so a stale tick never renews a choice unseen.
 */
export async function setDiscovery(db: Db, worldId: string, listed: boolean, actor: string, shownAt?: number): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const world = await trx
      .selectFrom("world")
      .select(["visibility", "removed_at", "archived_at", "guest_edition_generation"])
      .where("id", "=", worldId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const now = await discoveryConsent(trx, worldId);
    if (listed && shownAt !== undefined && shownAt !== Number(world.guest_edition_generation)) throw new OperationRejected(DISCOVERY_STALE);
    if (listed ? now.current : !now.listed) return;
    if (listed && listingBlocks(world, await readiness(trx, worldId)).length) throw new OperationRejected(DISCOVERY_NEEDS_PUBLIC);
    const { rejected } = await applyEditsInTransaction(trx, worldId, [{ kind: "world.discovery.set", listed, generation: Number(world.guest_edition_generation) }], actor);
    if (rejected.length) throw new OperationRejected(rejected[0].reason);
  });
}
