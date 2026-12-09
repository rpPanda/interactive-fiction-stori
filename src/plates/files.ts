// Where drawn place pictures live: one webp per place, per world, outside public/ because Next serves public/ only as
// it was at build time. Not in git. Server code only.
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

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

/** Writes through a temporary file so a reader never meets half a picture. */
export async function writePlate(worldId: string, placeKey: string, bytes: Buffer, dir = platesDir()): Promise<string> {
  const file = plateFile(worldId, placeKey, dir);
  if (!file) throw new Error("not a place picture address");
  await mkdir(path.dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.tmp`;
  await writeFile(partial, bytes);
  await rename(partial, file);
  return file;
}
