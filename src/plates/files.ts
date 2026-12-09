// Where drawn place pictures live: one webp per place, per world, outside public/ because Next serves public/ only as
// it was at build time. Not in git. Server code only.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { RATINGS, type Rating } from "@/src/world/operations";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isPlateId = (value: string) => ID.test(value);

/** The directory pictures are kept in: PLATES_DIR, else .data/plates under the working directory. */
export const platesDir = () => process.env.PLATES_DIR ?? path.join(process.cwd(), ".data", "plates");

/** The file for a place, or null when either part is not an ID (so nothing outside the directory is ever named). */
export function plateFile(worldId: string, placeKey: string, dir = platesDir()): string | null {
  return isPlateId(worldId) && isPlateId(placeKey) ? path.join(dir, worldId, `${placeKey}.webp`) : null;
}

/** The address a picture is served at. The version names this picture (a hash of its mtime and size) and the rating it was drawn under, so a redrawn or re-rated picture is a new image address and never a cached old one. */
export const plateSrc = (worldId: string, placeKey: string, version: string) => `/plates/${worldId}/${placeKey}.webp?v=${version}`;

/** The version for a drawn picture's address, or null if there is no picture. A stat, no read of the picture. */
export async function plateVersion(worldId: string, placeKey: string, drawnUnder: Rating, dir = platesDir()): Promise<string | null> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) return null;
  try {
    const { mtimeMs, size } = await stat(file);
    return size > 0 ? `${createHash("sha1").update(`${mtimeMs}:${size}`).digest("hex").slice(0, 8)}-${drawnUnder}` : null;
  } catch {
    return null;
  }
}

export async function isDrawn(worldId: string, placeKey: string, dir = platesDir()): Promise<boolean> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) return false;
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

/** How permissive each rating is: a picture drawn under one is fit for a world rated that or looser. */
const LOOSENESS: Record<Rating, number> = { everyone: 0, teens: 1, adults: 2 };

const sidecarFile = (file: string) => file.replace(/\.webp$/, ".json");

/** The rating a picture was drawn under, from its sidecar; null if there is no sidecar or it cannot be read. */
export async function plateRating(worldId: string, placeKey: string, dir = platesDir()): Promise<Rating | null> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) return null;
  try {
    const drawn = (JSON.parse(await readFile(sidecarFile(file), "utf8")) as { rating?: unknown }).rating;
    return RATINGS.includes(drawn as Rating) ? (drawn as Rating) : null;
  } catch {
    return null;
  }
}

/**
 * Whether a drawn picture may be shown in a world now rated `current`. The world's rating may tighten after a picture
 * was drawn, and then the picture is not shown (type only). A picture with no readable rating record is not shown
 * either (`backfillRatings` writes records for older ones).
 */
export async function plateFitsRating(worldId: string, placeKey: string, current: Rating, dir = platesDir()): Promise<boolean> {
  const drawn = await plateRating(worldId, placeKey, dir);
  return drawn !== null && fitsRating(drawn, current);
}

/** Whether a picture drawn under `drawn` may be shown in a world now rated `current`. */
export const fitsRating = (drawn: Rating, current: Rating) => LOOSENESS[current] >= LOOSENESS[drawn];

/** Records the rating a picture was drawn under, if it has no record yet. Returns whether it wrote one. */
export async function keepRating(worldId: string, placeKey: string, rating: Rating, dir = platesDir(), note?: string): Promise<boolean> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) throw new Error("not a place picture address");
  const side = sidecarFile(file);
  if (await stat(side).then(() => true, () => false)) return false;
  await writeFile(side, JSON.stringify({ rating, ...(note ? { note } : {}) }));
  return true;
}

/**
 * Writes a picture and the rating it was drawn under. Both are written to temporary files first, so if either write
 * fails an earlier picture of the place is untouched; then the rating is put in place, then the picture (a record with
 * no picture does no harm, a picture with no record is not shown).
 */
export async function writePlate(worldId: string, placeKey: string, bytes: Buffer, rating: Rating, dir = platesDir()): Promise<string> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) throw new Error("not a place picture address");
  await mkdir(path.dirname(file), { recursive: true });
  const side = sidecarFile(file);
  const partial = `${file}.${process.pid}.tmp`;
  const partialSide = `${side}.${process.pid}.tmp`;
  try {
    await writeFile(partial, bytes);
    await writeFile(partialSide, JSON.stringify({ rating }));
  } catch (e) {
    await Promise.all([rm(partial, { force: true }), rm(partialSide, { force: true })]);
    throw e;
  }
  await rename(partialSide, side);
  await rename(partial, file);
  return file;
}
