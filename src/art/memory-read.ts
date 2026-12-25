import { readableStory } from "@/src/auth/access";
import type { Db } from "@/src/db";
import { plateRecord, plateVersion, readPlate } from "@/src/plates/files";
import { shapeOf } from "@/src/plates/kinds";
import { imagePackOf } from "@/src/plates/style";
import { readMemoryArt } from "./memory-store";

export interface ReaderMemoryPicture {
  chapter: number;
  src: string;
  alt: string;
  width: number;
  height: number;
}

/** Ready, currently authorized pictures only. No job identity or storage key crosses this reader boundary. */
export async function readMemoryArtForReader(db: Db, address: string, dir?: string): Promise<ReaderMemoryPicture[] | null> {
  const authorized = await readableStory(address, db);
  if (!authorized.ok) return null;

  const rows = await db
    .selectFrom("story_memory_art")
    .select(["chapter", "piece_key"])
    .where("story_id", "=", authorized.story.id)
    .where("state", "=", "ready")
    .orderBy("chapter")
    .orderBy("created_at")
    .execute();

  const pictures: ReaderMemoryPicture[] = [];
  for (const row of rows) {
    const art = await readMemoryArt(db, authorized.story.world_id, row.piece_key);
    if (!art) continue;
    const record = await plateRecord(authorized.story.world_id, art.pieceKey, dir, art.style, "memory");
    const alt = record?.alt;
    if (typeof alt !== "string" || !alt.trim()) continue;

    const version = await plateVersion(authorized.story.world_id, art.pieceKey, art.rating, dir, art.style, "memory");
    if (!version) continue;
    let dimensions: { width: number; height: number };
    try {
      const size = shapeOf("memory", imagePackOf(art.style)).size;
      const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(size);
      if (!match) continue;
      const width = Number(match[1]);
      const height = Number(match[2]);
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) continue;
      dimensions = { width, height };
    } catch {
      continue;
    }
    pictures.push({
      chapter: row.chapter,
      src: `/memory-art/${encodeURIComponent(address)}/${row.chapter}`,
      alt: alt.trim().slice(0, 280),
      ...dimensions,
    });
  }
  return pictures;
}

/** Rechecks current story access, ready state and rating before returning private bytes. */
export async function readMemoryArtImage(db: Db, address: string, chapter: number, dir?: string): Promise<Uint8Array | null> {
  if (!Number.isSafeInteger(chapter) || chapter < 1) return null;
  const authorized = await readableStory(address, db);
  if (!authorized.ok) return null;
  const row = await db
    .selectFrom("story_memory_art")
    .select(["piece_key"])
    .where("story_id", "=", authorized.story.id)
    .where("chapter", "=", chapter)
    .where("state", "=", "ready")
    .orderBy("created_at")
    .executeTakeFirst();
  if (!row) return null;

  const art = await readMemoryArt(db, authorized.story.world_id, row.piece_key);
  if (!art) return null;
  return readPlate(authorized.story.world_id, art.pieceKey, dir, art.style, "memory");
}
