import { mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getMemoryArt } from "@/app/memory-art/[address]/route";
import { GET as getMemoryArtImage } from "@/app/memory-art/[address]/[chapter]/route";
import { GET as getPlate } from "@/app/plates/[world]/[place]/route";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { readMemoryArtForReader } from "@/src/art/memory-read";
import { purgeQueuedMemoryArtFiles } from "@/src/art/memory-store";
import * as plateFiles from "@/src/plates/files";
import { newShareKey } from "@/src/publishing/visibility";
import { createTestDb } from "./test-db";
import type { Db } from "@/src/db";

type TestReader = { id: string; kind: "user"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@/src/identity/reader", async (original) => ({ ...(await original<typeof import("@/src/identity/reader")>()), currentReader: async () => mocked.reader }));

const WEBP = Buffer.from("RIFF\x04\0\0\0WEBPVP8 ");
const STYLE = "plate-landscape@1";
const READER = `reader-${randomUUID()}`;
const OTHER = `reader-${randomUUID()}`;

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let artDir: string;
const db = () => testDb.db;

function as(id: string | null) {
  mocked.reader = id === null ? null : ({ id, kind: "user", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false } satisfies TestReader);
}

async function rate(worldId: string, rating: "everyone" | "teens", seq: number) {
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

async function artRow(storyId: string, chapter: number, state: "ready" | "queued" | "held" | "failed") {
  const pieceKey = randomUUID();
  await db()
    .insertInto("story_memory_art")
    .values({
      request_key: `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`,
      story_id: storyId,
      chapter,
      state,
      style_id: "plate-landscape",
      style_version: 1,
      rating: "teens",
      piece_key: pieceKey,
      claim_token: null,
    })
    .execute();
  return pieceKey;
}

const experience = (over: Record<string, unknown> = {}) => ({
  version: 1,
  source: "world",
  recipe: null,
  kit: structuredClone(PUBLISHED_KITS.holmes),
  interlude: "memory",
  effect: "still",
  interior: "selected",
  chapters: [2],
  allowPronouns: false,
  ...over,
});

async function pinExperience(storyId: string, value: unknown) {
  await db().insertInto("story_reading_experience").values({ story_id: storyId, experience: JSON.stringify(value) }).execute();
}

beforeAll(async () => {
  testDb = await createTestDb();
  artDir = await mkdtemp(path.join(tmpdir(), "memory-art-delivery-"));
  vi.stubEnv("PLATES_DIR", artDir);
  (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db();
  (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db();
  await db()
    .insertInto("auth_user")
    .values([
      { id: READER, name: "Reader", email: `${READER}@example.test` },
      { id: OTHER, name: "Other reader", email: `${OTHER}@example.test` },
    ])
    .execute();
});

beforeEach(() => as(READER));

afterAll(async () => {
  as(null);
  vi.unstubAllEnvs();
  delete (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb;
  delete (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb;
  await rm(artDir, { recursive: true, force: true });
  await testDb?.drop();
});

describe("private memory art delivery", () => {
  it("returns only ready reader fields and serves bytes under current story access and rating", async () => {
    const worldId = randomUUID();
    const storyId = randomUUID();
    const artToken = randomUUID();
    await db().insertInto("world").values({ id: worldId, name: "Private world", visibility: "public" }).execute();
    await rate(worldId, "teens", 1);
    await db()
      .insertInto("story")
      .values({ id: storyId, world_id: worldId, reader_id: READER, visibility: "private", art_token: artToken })
      .execute();
    await pinExperience(storyId, experience());
    const pieceKey = await artRow(storyId, 2, "ready");
    await artRow(storyId, 3, "queued");
    await artRow(storyId, 4, "held");
    await artRow(storyId, 5, "failed");
    await plateFiles.writePlate(worldId, pieceKey, WEBP, "teens", artDir, STYLE, "memory", { alt: "A quiet station beneath pale stone arches." });

    const metadata = await getMemoryArt(new Request(`http://localhost/memory-art/${storyId}`), {
      params: Promise.resolve({ address: storyId }),
    } as never);
    expect(metadata.status).toBe(200);
    expect(metadata.headers.get("cache-control")).toBe("private, no-store");
    const pictures = await metadata.json();
    expect(pictures).toEqual([
      {
        chapter: 2,
        src: `/memory-art/${storyId}/2`,
        alt: "A quiet station beneath pale stone arches.",
        width: expect.any(Number),
        height: expect.any(Number),
      },
    ]);
    expect(Object.keys(pictures[0]).sort()).toEqual(["alt", "chapter", "height", "src", "width"]);

    const image = await getMemoryArtImage(new Request(`http://localhost/memory-art/${storyId}/2`), {
      params: Promise.resolve({ address: storyId, chapter: "2" }),
    } as never);
    expect(image.status).toBe(200);
    expect(image.headers.get("cache-control")).toBe("private, no-store");
    expect(image.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await image.arrayBuffer())).toEqual(WEBP);

    as(OTHER);
    const privateMetadata = await getMemoryArt(new Request("http://localhost"), {
      params: Promise.resolve({ address: storyId }),
    } as never);
    const privateImage = await getMemoryArtImage(new Request("http://localhost"), {
      params: Promise.resolve({ address: storyId, chapter: "2" }),
    } as never);
    expect(privateMetadata.status).toBe(404);
    expect(privateImage.status).toBe(404);

    const publicId = newShareKey();
    await db().updateTable("story").set({ visibility: "public", public_id: publicId }).where("id", "=", storyId).execute();
    const shared = await getMemoryArt(new Request("http://localhost"), { params: Promise.resolve({ address: publicId }) } as never);
    expect(shared.status).toBe(200);
    expect(await shared.json()).toHaveLength(1);
    await db().updateTable("story").set({ removed_at: new Date() }).where("id", "=", storyId).execute();
    const takenDownMetadata = await getMemoryArt(new Request("http://localhost"), {
      params: Promise.resolve({ address: publicId }),
    } as never);
    const takenDownImage = await getMemoryArtImage(new Request("http://localhost"), {
      params: Promise.resolve({ address: publicId, chapter: "2" }),
    } as never);
    expect(takenDownMetadata.status).toBe(404);
    expect(takenDownImage.status).toBe(404);
    as(READER);
    expect(
      (
        await getMemoryArt(new Request("http://localhost"), {
          params: Promise.resolve({ address: storyId }),
        } as never)
      ).status,
    ).toBe(200);
    await db().updateTable("story").set({ removed_at: null }).where("id", "=", storyId).execute();

    as(OTHER);
    await db().updateTable("world").set({ visibility: "private" }).where("id", "=", worldId).execute();
    expect((await getMemoryArt(new Request("http://localhost"), { params: Promise.resolve({ address: publicId }) } as never)).status).toBe(404);
    expect((await getMemoryArtImage(new Request("http://localhost"), { params: Promise.resolve({ address: publicId, chapter: "2" }) } as never)).status).toBe(404);

    await db().updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    await db().updateTable("story").set({ visibility: "private" }).where("id", "=", storyId).execute();
    as(READER);
    await rate(worldId, "everyone", 2);
    expect(await readMemoryArtForReader(db(), storyId, artDir)).toEqual([]);
    expect((await getMemoryArtImage(new Request("http://localhost"), { params: Promise.resolve({ address: storyId, chapter: "2" }) } as never)).status).toBe(404);
  });

  it("delivers nothing once the pinned experience turns interior off, is damaged, or no longer selects the chapter", async () => {
    const worldId = randomUUID();
    await db().insertInto("world").values({ id: worldId, name: "Pinned world", visibility: "public" }).execute();
    await rate(worldId, "teens", 1);
    const editionWith = async (value: unknown, chapters: number[]) => {
      const storyId = randomUUID();
      await db()
        .insertInto("story")
        .values({ id: storyId, world_id: worldId, reader_id: READER, visibility: "private", art_token: randomUUID() })
        .execute();
      await pinExperience(storyId, value);
      for (const chapter of chapters) {
        const pieceKey = await artRow(storyId, chapter, "ready");
        await plateFiles.writePlate(worldId, pieceKey, WEBP, "teens", artDir, STYLE, "memory", { alt: `Picture of chapter ${chapter}.` });
      }
      return storyId;
    };
    const metadata = (storyId: string) => getMemoryArt(new Request("http://localhost"), { params: Promise.resolve({ address: storyId }) } as never);
    const image = (storyId: string, chapter: number) =>
      getMemoryArtImage(new Request("http://localhost"), { params: Promise.resolve({ address: storyId, chapter: String(chapter) }) } as never);

    for (const value of [experience({ interior: "off", chapters: [] }), { version: 1 }]) {
      const storyId = await editionWith(value, [2]);
      expect((await metadata(storyId)).status).toBe(404);
      expect((await image(storyId, 2)).status).toBe(404);
    }

    const storyId = await editionWith(experience({ chapters: [3] }), [2, 3]);
    expect(await (await metadata(storyId)).json()).toEqual([expect.objectContaining({ chapter: 3, src: `/memory-art/${storyId}/3` })]);
    expect((await image(storyId, 2)).status).toBe(404);
    expect((await image(storyId, 3)).status).toBe(200);
  });

  it("does not serve a memory file from the public plates route", async () => {
    const worldId = randomUUID();
    const storyId = randomUUID();
    await db().insertInto("world").values({ id: worldId, name: "Listed memory world", visibility: "public" }).execute();
    await rate(worldId, "teens", 1);
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: READER }).execute();
    const pieceKey = await artRow(storyId, 1, "ready");
    await plateFiles.writePlate(worldId, pieceKey, WEBP, "teens", artDir, STYLE, "memory", { alt: "A real private memory picture." });
    expect(await plateFiles.readPlate(worldId, pieceKey, artDir, STYLE, "memory")).toEqual(WEBP);

    const response = await getPlate(new Request("http://localhost"), {
      params: Promise.resolve({ world: worldId, place: `${pieceKey}.memory.plate-landscape.1.webp` }),
    } as never);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("captures all states before a world cascade and retries a failed file-pair deletion", async () => {
    const worldId = randomUUID();
    const storyId = randomUUID();
    await db().insertInto("world").values({ id: worldId, name: "Cascade world" }).execute();
    await db().insertInto("story").values({ id: storyId, world_id: worldId }).execute();
    const pieceKeys = await Promise.all([
      artRow(storyId, 1, "ready"),
      artRow(storyId, 2, "held"),
      artRow(storyId, 3, "failed"),
    ]);
    for (const [index, pieceKey] of pieceKeys.entries()) {
      await plateFiles.writePlate(worldId, pieceKey, WEBP, "teens", artDir, STYLE, "memory", { alt: `Cascade picture ${index + 1}` });
    }

    await db().deleteFrom("world").where("id", "=", worldId).execute();
    const queuedBefore = await sql<{ count: string }>`select count(*)::text as count from story_memory_art_cleanup where world_id = ${worldId}::uuid`.execute(db());
    expect(Number(queuedBefore.rows[0].count)).toBe(3);
    const remove = vi.spyOn(plateFiles, "removePlate").mockRejectedValueOnce(new Error("storage unavailable"));
    const first = await purgeQueuedMemoryArtFiles(db(), artDir);
    expect(first).toEqual({ removed: 2, failed: 1 });
    const queuedAfterFailure = await sql<{ count: string }>`select count(*)::text as count from story_memory_art_cleanup where world_id = ${worldId}::uuid`.execute(db());
    expect(Number(queuedAfterFailure.rows[0].count)).toBe(1);

    remove.mockRestore();
    expect(await purgeQueuedMemoryArtFiles(db(), artDir)).toEqual({ removed: 1, failed: 0 });
    const queuedAfterRetry = await sql<{ count: string }>`select count(*)::text as count from story_memory_art_cleanup where world_id = ${worldId}::uuid`.execute(db());
    expect(Number(queuedAfterRetry.rows[0].count)).toBe(0);
    for (const pieceKey of pieceKeys) {
      expect(await plateFiles.readPlate(worldId, pieceKey, artDir, STYLE, "memory")).toBeNull();
      expect(await plateFiles.plateRecord(worldId, pieceKey, artDir, STYLE, "memory")).toBeNull();
    }
  });
});
