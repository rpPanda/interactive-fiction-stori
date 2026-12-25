import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  admitMemoryArt,
  claimMemoryArt,
  failMemoryArt,
  finishMemoryArt,
  holdMemoryArt,
  readMemoryArt,
  type MemoryArtIdentity,
} from "@/src/art/memory-store";
import { createTestDb, databaseNow } from "./test-db";
import { sql } from "kysely";

type TestReader = { id: string; kind: "user" | "anonymous"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@/src/identity/reader", async (original) => ({ ...(await original<typeof import("@/src/identity/reader")>()), currentReader: async () => mocked.reader }));

let testDb: Awaited<ReturnType<typeof createTestDb>>;
const db = () => testDb.db;
const readerId = `reader-${randomUUID()}`;
const otherId = `reader-${randomUUID()}`;

function as(id: string | null) {
  mocked.reader = id === null ? null : ({ id, kind: "user", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false } satisfies TestReader);
}

async function edition() {
  const worldId = randomUUID();
  const storyId = randomUUID();
  await db().insertInto("world").values({ id: worldId, name: `World ${worldId}`, visibility: "public" }).execute();
  await rate(worldId, "teens", 1);
  await db()
    .insertInto("story")
    .values({ id: storyId, world_id: worldId, reader_id: readerId, visibility: "private" })
    .execute();
  return { worldId, storyId };
}

async function rate(worldId: string, rating: "everyone" | "teens" | "adults", seq: number) {
  await db()
    .insertInto("operation")
    .values({
      world_id: worldId,
      seq,
      id: randomUUID(),
      kind: "world.rating.set",
      schema_version: 1,
      payload: JSON.stringify({ rating }),
      layer: "curator",
      actor: "author:test",
      proposal_id: null,
    })
    .execute();
}

const identity = (storyId: string, chapter = 2, acceptedRoute = ["keep-the-letter"]): MemoryArtIdentity => ({
  editionId: storyId,
  chapter,
  acceptedRoute,
  snapshot: 12,
  style: { id: "plate-landscape", version: 3 },
});

describe("private memory art storage", () => {
  beforeAll(async () => {
    testDb = await createTestDb();
    await db()
      .insertInto("auth_user")
      .values([
        { id: readerId, email: `${readerId}@example.test`, name: "Reader" },
        { id: otherId, email: `${otherId}@example.test`, name: "Other reader" },
      ])
      .execute();
  });

  afterAll(async () => {
    as(null);
    await testDb?.drop();
  });

  it("admits the selector identity once under concurrent submissions", async () => {
    const { storyId } = await edition();
    const selected = identity(storyId);
    const rows = await Promise.all(Array.from({ length: 8 }, () => admitMemoryArt(db(), selected, "teens")));

    expect(new Set(rows.map((row) => row.request_key)).size).toBe(1);
    expect(new Set(rows.map((row) => row.piece_key)).size).toBe(1);
    expect(await admitMemoryArt(db(), { ...selected, editionId: selected.editionId.toUpperCase() }, "teens")).toMatchObject({
      request_key: rows[0].request_key,
      piece_key: rows[0].piece_key,
    });
    expect(rows[0]).toMatchObject({ story_id: storyId, chapter: 2, state: "queued", style_id: "plate-landscape", style_version: 3, rating: "teens" });
    expect(await db().selectFrom("story_memory_art").select("request_key").where("story_id", "=", storyId).execute()).toHaveLength(1);
    expect((await db().selectFrom("story").select("art_token").where("id", "=", storyId).executeTakeFirstOrThrow()).art_token).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );

    const claims = await Promise.all([claimMemoryArt(db(), 60_000), claimMemoryArt(db(), 60_000)]);
    expect(claims.filter((claim) => claim !== null)).toHaveLength(1);
    const claim = claims.find((claimed) => claimed !== null);
    expect(claim?.row.request_key).toBe(rows[0].request_key);
    expect(await finishMemoryArt(db(), rows[0].request_key, claim!.token, 60_000)).toBe(true);
  });

  it("fences worker transitions and keeps failed, held, and stale outcomes out of automatic claims", async () => {
    const { storyId } = await edition();
    const readyRow = await admitMemoryArt(db(), identity(storyId, 2), "teens");
    const failedRow = await admitMemoryArt(db(), identity(storyId, 3, ["keep-the-letter", "take-the-key"]), "teens");
    const heldRow = await admitMemoryArt(db(), identity(storyId, 4, ["keep-the-letter", "take-the-key", "leave"]), "teens");

    const readyClaim = await claimMemoryArt(db(), 60_000);
    expect(readyClaim?.row.request_key).toBe(readyRow.request_key);
    expect(await finishMemoryArt(db(), readyRow.request_key, randomUUID(), 60_000)).toBe(false);
    expect(await finishMemoryArt(db(), readyRow.request_key, readyClaim!.token, 60_000)).toBe(true);

    const failedClaim = await claimMemoryArt(db(), 60_000);
    expect(failedClaim?.row.request_key).toBe(failedRow.request_key);
    expect(await failMemoryArt(db(), failedRow.request_key, failedClaim!.token, 60_000)).toBe(true);

    const heldClaim = await claimMemoryArt(db(), 60_000);
    expect(heldClaim?.row.request_key).toBe(heldRow.request_key);
    expect(await holdMemoryArt(db(), heldRow.request_key, heldClaim!.token, 60_000)).toBe(true);
    expect(await claimMemoryArt(db(), 60_000)).toBeNull();

    const staleRow = await admitMemoryArt(db(), identity(storyId, 5, ["a", "b", "c", "d"]), "teens");
    const staleClaim = await claimMemoryArt(db(), 60_000);
    expect(staleClaim?.row.request_key).toBe(staleRow.request_key);
    const now = await databaseNow(db());
    await db()
      .updateTable("story_memory_art")
      .set({ updated_at: new Date(now.getTime() - 120_000) })
      .where("request_key", "=", staleRow.request_key)
      .execute();

    expect(await finishMemoryArt(db(), staleRow.request_key, staleClaim!.token, 60_000)).toBe(false);
    expect(await db().selectFrom("story_memory_art").select("state").where("request_key", "=", staleRow.request_key).executeTakeFirst()).toEqual({ state: "drawing" });
    expect(await claimMemoryArt(db(), 60_000)).toBeNull();
    expect(await db().selectFrom("story_memory_art").select("state").where("request_key", "=", staleRow.request_key).executeTakeFirst()).toEqual({ state: "held" });
    expect(await claimMemoryArt(db(), 60_000)).toBeNull();
  });

  it("reads a ready asset only through current story access and rating, then queues its key on story deletion", async () => {
    const { worldId, storyId } = await edition();
    const row = await admitMemoryArt(db(), identity(storyId), "teens");
    const claim = await claimMemoryArt(db(), 60_000);
    expect(claim?.row.request_key).toBe(row.request_key);
    expect(await finishMemoryArt(db(), row.request_key, claim!.token, 60_000)).toBe(true);

    as(readerId);
    expect(await readMemoryArt(db(), worldId, row.piece_key)).toEqual({ pieceKey: row.piece_key, style: "plate-landscape@3", rating: "teens" });
    as(otherId);
    expect(await readMemoryArt(db(), worldId, row.piece_key)).toBeNull();
    expect(await readMemoryArt(db(), randomUUID(), row.piece_key)).toBeNull();

    as(readerId);
    await rate(worldId, "everyone", 2);
    expect(await readMemoryArt(db(), worldId, row.piece_key)).toBeNull();

    await db().deleteFrom("story").where("id", "=", storyId).execute();
    expect(await db().selectFrom("story_memory_art").select("request_key").where("request_key", "=", row.request_key).execute()).toHaveLength(0);
    const queued = await sql<{ world_id: string; piece_key: string; style_id: string; style_version: number }>`
      select world_id, piece_key, style_id, style_version
      from story_memory_art_cleanup
      where world_id = ${worldId}::uuid and piece_key = ${row.piece_key}::uuid
    `.execute(db());
    expect(queued.rows).toEqual([{ world_id: worldId, piece_key: row.piece_key, style_id: "plate-landscape", style_version: 3 }]);
  });
});
