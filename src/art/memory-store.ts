import { createHash, randomUUID } from "node:crypto";
import { sql, type Selectable } from "kysely";
import { readableStoryArt } from "@/src/auth/access";
import type { Db } from "@/src/db";
import type { StoryMemoryArt } from "@/src/db/types";
import { fitsRating, removePlate } from "@/src/plates/files";
import { readiness } from "@/src/world/ready";
import { RATINGS, type Rating } from "@/src/world/operations";
import type { MemoryArtSelection } from "./memory";

export type MemoryArtIdentity = Extract<MemoryArtSelection, { eligible: true }>["identity"];
export type MemoryArtState = "queued" | "drawing" | "ready" | "failed" | "held";
export type MemoryArtRow = Selectable<StoryMemoryArt>;

export interface MemoryArtClaim {
  row: MemoryArtRow;
  token: string;
}

export interface MemoryArtFileKey {
  worldId: string;
  pieceKey: string;
  style: string;
}

export interface ReadyMemoryArt {
  pieceKey: string;
  style: string;
  rating: Rating;
}

export interface MemoryArtCleanupResult {
  removed: number;
  failed: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_KEY = /^[0-9a-f]{64}$/;
const STYLE_ID = /^[a-z][a-z0-9-]{0,39}$/;

function validateStaleAfterMs(staleAfterMs: number): void {
  if (!Number.isSafeInteger(staleAfterMs) || staleAfterMs < 1) throw new TypeError("A positive stale-draw timeout is required.");
}

const staleDraw = (staleAfterMs: number) => sql<boolean>`updated_at <= clock_timestamp() - ${staleAfterMs} * interval '1 millisecond'`;

function validateAdmission(identity: MemoryArtIdentity, rating: Rating): void {
  if (!UUID.test(identity.editionId)) throw new TypeError("Memory art needs a story id.");
  if (!Number.isSafeInteger(identity.chapter) || identity.chapter < 1) throw new TypeError("Memory art needs a positive chapter number.");
  if (!Array.isArray(identity.acceptedRoute) || identity.acceptedRoute.length !== identity.chapter - 1 || identity.acceptedRoute.some((action) => !action.trim())) {
    throw new TypeError("Memory art needs the accepted chapter route.");
  }
  if (!Number.isSafeInteger(identity.snapshot) || identity.snapshot < 1) throw new TypeError("Memory art needs a positive edition snapshot.");
  if (!STYLE_ID.test(identity.style.id) || !Number.isSafeInteger(identity.style.version) || identity.style.version < 1) {
    throw new TypeError("Memory art needs a valid style version.");
  }
  if (!RATINGS.includes(rating)) throw new TypeError("Memory art needs a valid rating.");
}

function requestKeyOf(identity: MemoryArtIdentity): string {
  return createHash("sha256")
    .update(JSON.stringify([identity.editionId, identity.chapter, identity.acceptedRoute, identity.snapshot, identity.style.id, identity.style.version]))
    .digest("hex");
}

/** Admits the selector's stable edition identity once; concurrent replays return the original row and piece key. */
export async function admitMemoryArt(db: Db, identity: MemoryArtIdentity, rating: Rating): Promise<MemoryArtRow> {
  const normalizedIdentity = { ...identity, editionId: identity.editionId.toLowerCase() };
  validateAdmission(normalizedIdentity, rating);
  const requestKey = requestKeyOf(normalizedIdentity);
  return db.transaction().execute(async (trx) => {
    await trx
      .updateTable("story")
      .set({ art_token: randomUUID() })
      .where("id", "=", normalizedIdentity.editionId)
      .where("art_token", "is", null)
      .execute();

    const inserted = await trx
      .insertInto("story_memory_art")
      .values({
        request_key: requestKey,
        story_id: normalizedIdentity.editionId,
        chapter: normalizedIdentity.chapter,
        state: "queued",
        style_id: normalizedIdentity.style.id,
        style_version: normalizedIdentity.style.version,
        rating,
        piece_key: randomUUID(),
        claim_token: null,
      })
      .onConflict((conflict) => conflict.column("request_key").doNothing())
      .returningAll()
      .executeTakeFirst();
    if (inserted) return inserted;

    const existing = await trx.selectFrom("story_memory_art").selectAll().where("request_key", "=", requestKey).executeTakeFirstOrThrow();
    if (
      existing.story_id !== normalizedIdentity.editionId ||
      existing.chapter !== normalizedIdentity.chapter ||
      existing.style_id !== normalizedIdentity.style.id ||
      existing.style_version !== normalizedIdentity.style.version
    ) {
      throw new Error("Memory art request identity collision.");
    }
    return existing;
  });
}

/** How long a claimed draw may run before its outcome is unknown: longer than a draw takes, and than a queue message may run. */
export const MEMORY_ART_STALE_AFTER_MS = 20 * 60_000;

/**
 * Holds every draw claimed longer ago than staleAfterMs as an unknown outcome: its worker is gone or was cut off, so it may have
 * been billed, and a held row is never claimed again. The periodic reconcile (src/work/reconcile.ts) calls this, so an expired
 * claim ends without a later memory job. Returns how many rows were held.
 */
export async function holdExpiredMemoryArt(db: Db, staleAfterMs: number): Promise<number> {
  validateStaleAfterMs(staleAfterMs);
  const held = await db
    .updateTable("story_memory_art")
    .set({ state: "held", claim_token: null, updated_at: sql<Date>`clock_timestamp()` })
    .where("state", "=", "drawing")
    .where(staleDraw(staleAfterMs))
    .executeTakeFirst();
  return Number(held.numUpdatedRows);
}

/**
 * Holds expired draws (holdExpiredMemoryArt), then claims the oldest queued row with a fresh fencing token, or the row with
 * `requestKey`. A held row is never claimed automatically.
 */
export async function claimMemoryArt(db: Db, staleAfterMs: number, requestKey?: string): Promise<MemoryArtClaim | null> {
  validateStaleAfterMs(staleAfterMs);
  return db.transaction().execute(async (trx) => {
    await holdExpiredMemoryArt(trx, staleAfterMs);

    const token = randomUUID();
    const result = await sql<MemoryArtRow>`
      with next_request as (
        select request_key
        from story_memory_art
        where state = 'queued'
        ${requestKey === undefined ? sql`` : sql`and request_key = ${requestKey}`}
        order by created_at, request_key
        limit 1
        for update skip locked
      )
      update story_memory_art as art
      set state = 'drawing',
          claim_token = ${token}::uuid,
          updated_at = clock_timestamp()
      from next_request
      where art.request_key = next_request.request_key
      returning art.*
    `.execute(trx);
    const row = result.rows[0];
    return row ? { row, token } : null;
  });
}

async function settleMemoryArt(
  db: Db,
  requestKey: string,
  token: string,
  staleAfterMs: number,
  state: Extract<MemoryArtState, "ready" | "failed" | "held">,
): Promise<boolean> {
  validateStaleAfterMs(staleAfterMs);
  if (!REQUEST_KEY.test(requestKey) || !UUID.test(token)) return false;
  const row = await db
    .updateTable("story_memory_art")
    .set({ state, claim_token: null, updated_at: sql<Date>`clock_timestamp()` })
    .where("request_key", "=", requestKey)
    .where("state", "=", "drawing")
    .where("claim_token", "=", token)
    .where(sql<boolean>`not (${staleDraw(staleAfterMs)})`)
    .returning("request_key")
    .executeTakeFirst();
  return row !== undefined;
}

/** Publishes a completed private piece only while this worker still owns the draw claim. */
export function finishMemoryArt(db: Db, requestKey: string, token: string, staleAfterMs: number): Promise<boolean> {
  return settleMemoryArt(db, requestKey, token, staleAfterMs, "ready");
}

/** Records a known draw failure; it cannot be claimed again. */
export function failMemoryArt(db: Db, requestKey: string, token: string, staleAfterMs: number): Promise<boolean> {
  return settleMemoryArt(db, requestKey, token, staleAfterMs, "failed");
}

/** Records an unknown provider outcome; held work cannot be claimed again automatically. */
export function holdMemoryArt(db: Db, requestKey: string, token: string, staleAfterMs: number): Promise<boolean> {
  return settleMemoryArt(db, requestKey, token, staleAfterMs, "held");
}

/**
 * Resolves a ready piece only for a viewer allowed by the story's current art-token gate and current world rating.
 * The returned key is for server-side use with the private plates store.
 */
export async function readMemoryArt(db: Db, worldId: string, pieceKey: string): Promise<ReadyMemoryArt | null> {
  if (!UUID.test(worldId) || !UUID.test(pieceKey)) return null;
  const row = await db
    .selectFrom("story_memory_art")
    .innerJoin("story", "story.id", "story_memory_art.story_id")
    .select(["story_memory_art.piece_key", "story_memory_art.style_id", "story_memory_art.style_version", "story_memory_art.rating", "story.art_token"])
    .where("story_memory_art.piece_key", "=", pieceKey)
    .where("story_memory_art.state", "=", "ready")
    .where("story.world_id", "=", worldId)
    .executeTakeFirst();
  if (!row?.art_token || !(await readableStoryArt(row.art_token, worldId, db).catch(() => false))) return null;

  const currentRating = (await readiness(db, worldId)).rating;
  const drawnRating = row.rating as Rating;
  if (!currentRating || !fitsRating(drawnRating, currentRating)) return null;
  return { pieceKey: row.piece_key, style: `${row.style_id}@${row.style_version}`, rating: drawnRating };
}

/** Lists every possible image and sidecar key before the owning story is deleted. */
export async function listMemoryArtKeys(db: Db, storyId: string): Promise<MemoryArtFileKey[]> {
  if (!UUID.test(storyId)) return [];
  return listMemoryArtKeysForStories(db, [storyId]);
}

/** Lists all state files before stories and their memory-art rows cascade away. */
export async function listMemoryArtKeysForStories(db: Db, storyIds: readonly string[]): Promise<MemoryArtFileKey[]> {
  const ids = storyIds.filter((storyId) => UUID.test(storyId));
  if (!ids.length) return [];
  const rows = await db
    .selectFrom("story_memory_art")
    .innerJoin("story", "story.id", "story_memory_art.story_id")
    .select(["story.world_id", "story_memory_art.piece_key", "story_memory_art.style_id", "story_memory_art.style_version"])
    .where("story_memory_art.story_id", "in", ids)
    .orderBy("story_memory_art.piece_key")
    .execute();
  return rows.map((row) => ({
    worldId: row.world_id,
    pieceKey: row.piece_key,
    style: `${row.style_id}@${row.style_version}`,
  }));
}

/** Removes each private picture and sidecar, then clears its cleanup entry. Failures remain queued for retry. */
export async function purgeMemoryArtFiles(db: Db, keys: readonly MemoryArtFileKey[], dir?: string): Promise<MemoryArtCleanupResult> {
  let removed = 0;
  let failed = 0;
  for (const key of keys) {
    try {
      await removePlate(key.worldId, key.pieceKey, dir, key.style, "memory");
      await sql`
        delete from story_memory_art_cleanup
        where world_id = ${key.worldId}::uuid and piece_key = ${key.pieceKey}::uuid
      `.execute(db);
      removed += 1;
    } catch {
      failed += 1;
    }
  }
  return { removed, failed };
}

/** Retries a bounded batch of cleanup keys left by failed file deletes or database cascades. */
export async function purgeQueuedMemoryArtFiles(db: Db, dir?: string, limit = 100): Promise<MemoryArtCleanupResult> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new TypeError("Memory art cleanup limit is out of range.");
  const queued = await sql<MemoryArtFileKey>`
    select world_id as "worldId", piece_key as "pieceKey",
           style_id || '@' || style_version::text as style
    from story_memory_art_cleanup
    order by queued_at, piece_key
    limit ${limit}
  `.execute(db);
  return purgeMemoryArtFiles(db, queued.rows, dir);
}
