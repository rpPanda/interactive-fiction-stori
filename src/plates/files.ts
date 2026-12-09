// Where drawn place pictures live: one webp per place, per world, outside public/ because Next serves public/ only as
// it was at build time. Not in git. Server code only.
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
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

/** The address a picture is served at. */
export const plateSrc = (worldId: string, placeKey: string) => `/plates/${worldId}/${placeKey}.webp`;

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

/**
 * Whether a drawn picture may be shown in a world now rated `current`. The rating it was drawn under is kept in a
 * sidecar next to it; the world's rating may later tighten, and then the picture is not shown (type only). A picture
 * with no sidecar predates sidecars and counts as drawn under the world's rating (`backfillRatings` writes them);
 * a sidecar that cannot be read hides it.
 */
export async function plateFitsRating(worldId: string, placeKey: string, current: Rating, dir = platesDir()): Promise<boolean> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) return false;
  let text: string;
  try {
    text = await readFile(sidecarFile(file), "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
  try {
    const drawn = (JSON.parse(text) as { rating?: unknown }).rating;
    return RATINGS.includes(drawn as Rating) && LOOSENESS[current] >= LOOSENESS[drawn as Rating];
  } catch {
    return false;
  }
}

/** Records the rating a picture was drawn under, if it has no record yet. Returns whether it wrote one. */
export async function keepRating(worldId: string, placeKey: string, rating: Rating, dir = platesDir(), note?: string): Promise<boolean> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) throw new Error("not a place picture address");
  const side = sidecarFile(file);
  if (await stat(side).then(() => true, () => false)) return false;
  await writeFile(side, JSON.stringify({ rating, ...(note ? { note } : {}) }));
  return true;
}

/** Writes through a temporary file so a reader never meets half a picture. */
export async function writePlate(worldId: string, placeKey: string, bytes: Buffer, rating: Rating, dir = platesDir()): Promise<string> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) throw new Error("not a place picture address");
  await mkdir(path.dirname(file), { recursive: true });
  // The rating first: a record with no picture does no harm, a picture with no record would pass as older than records.
  await writeFile(sidecarFile(file), JSON.stringify({ rating }));
  const partial = `${file}.${process.pid}.tmp`;
  await writeFile(partial, bytes);
  await rename(partial, file);
  return file;
}
