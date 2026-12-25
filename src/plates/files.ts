// Where drawn place pictures live: one webp per place and image style, per world, outside public/ because Next serves
// public/ only as it was at build time. Not in git. On Cloudflare there is no disk: the same layout lives in the PLATES
// R2 bucket. A picture's key and address name the style it was drawn in (a pack's id@version), so two styles of one place
// sit side by side and an address keeps serving the picture it named. The default style, plate-landscape@1, which every
// picture drawn before styles was, keeps the bare `<world>/<place>.webp`. Every other kind of picture (headpiece, cameo,
// map, initial, frontispiece) has its kind in the name, `<world>/<piece>.<kind>.<style id>.<version>.webp`, where the
// piece is an id (a story's, for a frontispiece) or a digest of what it depends on (kinds.ts). Server code only.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_IMAGE_STYLE } from "@/lib/kit-vocab";
import { STORY_ART_FILES, STORY_ART_VERSION, type StoryArtFile } from "@/lib/story-art";
import { PIECE_KINDS } from "@/lib/plate-prompt";
import { cloudflareEnv, type R2Bucket } from "@/src/cloudflare/env";
import type { PictureKind } from "@/src/packs/image";
import { RATINGS, type Rating } from "@/src/world/operations";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isPlateId = (value: string) => ID.test(value);

/** The style of every picture drawn before styles were recorded, and the one that keeps the bare address. */
export const LEGACY_STYLE = `${DEFAULT_IMAGE_STYLE}@1`;

const STYLE = /^([a-z][a-z0-9-]{0,39})@([1-9]\d*)$/;

/**
 * A picture's file name in the store, as a draw writes it and an address names it: a place's is `<place>.webp`, or
 * `<place>.<style id>.<style version>.webp` for any style but the legacy one; another kind's is
 * `<piece>.<kind>.<style id>.<style version>.webp`, always with its style.
 */
const NAME = new RegExp(`^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\\.(?:(${PIECE_KINDS.join("|")})\\.)?([a-z][a-z0-9-]{0,39})\\.([1-9]\\d*))?\\.(webp|json)$`);

/** The place (or piece), kind, style (id@version; the legacy one when the name has no style) and type of a file name in the store, or null if it is not one. */
export function parsePlateName(name: string): { place: string; kind: PictureKind; style: string; ext: "webp" | "json" } | null {
  const found = NAME.exec(name);
  if (!found) return null;
  const kind = (found[2] ?? "place") as PictureKind;
  const style = found[3] ? `${found[3]}@${found[4]}` : LEGACY_STYLE;
  return style === LEGACY_STYLE && found[3] && kind === "place" ? null : { place: found[1], kind, style, ext: found[5] as "webp" | "json" };
}

/** The directory pictures are kept in: PLATES_DIR, else .data/plates under the working directory. */
export const platesDir = () => process.env.PLATES_DIR ?? path.join(process.cwd(), ".data", "plates");

/** Shipped story illustrations stay on disk for local development and use the same bucket in Cloudflare. */
export const storyArtDir = () => process.env.STORY_ART_DIR ?? path.join(process.cwd(), ".data", "story-art");

export async function readStoryArt(version: string, name: string): Promise<Uint8Array | null> {
  if (!/^v[1-9]\d*$/.test(version) || !STORY_ART_FILES.includes(name as StoryArtFile)) return null;
  const bucket = cloudflareEnv()?.PLATES;
  if (bucket) {
    const object = await bucket.get(`story-art/${version}/${name}`);
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  }
  if (version !== STORY_ART_VERSION || (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test")) return null;
  return readFile(path.join(storyArtDir(), name)).catch(() => null);
}

/**
 * The picture's path inside the store: `<world>/<place>.webp` for the legacy style (also when none is named),
 * `<world>/<place>.<style id>.<version>.webp` for another. Null when the world or place is not an ID or the style is not
 * a pack's id@version, so nothing outside the directory is ever named.
 */
function keyOf(worldId: string, placeKey: string, style: string = LEGACY_STYLE, kind: PictureKind = "place"): string | null {
  const name = isPlateId(placeKey) ? fileName(placeKey, style, kind) : null;
  return isPlateId(worldId) && name ? `${worldId}/${name}` : null;
}

function fileName(placeKey: string, style: string, kind: PictureKind = "place"): string | null {
  const named = STYLE.exec(style);
  if (!named) return null;
  const tail = `.${named[1]}.${named[2]}`;
  if (kind !== "place") return `${placeKey}.${kind}${tail}.webp`;
  return `${placeKey}${style === LEGACY_STYLE ? "" : tail}.webp`;
}

const sidecarKey = (key: string) => key.replace(/\.webp$/, ".json");

/** The file for a place in a style, or null when it names none. */
export function plateFile(worldId: string, placeKey: string, dir = platesDir(), style?: string, kind?: PictureKind): string | null {
  const key = keyOf(worldId, placeKey, style, kind);
  return key ? path.join(dir, key) : null;
}

/** What is stored under a key: when it was last written (a number that changes on every write) and its size. */
interface Stored {
  stamp: number;
  size: number;
}

/** Where pictures and their rating records are kept: a directory, or an R2 bucket on Cloudflare. A missing key is null. */
interface Store {
  head(key: string): Promise<Stored | null>;
  get(key: string): Promise<Uint8Array | null>;
  /** Writes one record, with no picture. */
  putSidecar(key: string, text: string): Promise<void>;
  /** Writes a picture and its record; returns where the picture is. */
  putPlate(key: string, bytes: Buffer, sidecar: string): Promise<string>;
  /** Removes a picture and its record; nothing if there are none. */
  remove(key: string): Promise<void>;
}

const diskStore = (dir: string): Store => ({
  async head(key) {
    try {
      const { mtimeMs, size } = await stat(path.join(dir, key));
      return { stamp: mtimeMs, size };
    } catch {
      return null;
    }
  },
  get: (key) => readFile(path.join(dir, key)).catch(() => null),
  putSidecar: (key, text) => writeFile(path.join(dir, key), text),
  async remove(key) {
    await Promise.all([rm(path.join(dir, key), { force: true }), rm(path.join(dir, sidecarKey(key)), { force: true })]);
  },
  async putPlate(key, bytes, sidecar) {
    const file = path.join(dir, key);
    await mkdir(path.dirname(file), { recursive: true });
    const side = sidecarKey(file);
    const partial = `${file}.${process.pid}.tmp`;
    const partialSide = `${side}.${process.pid}.tmp`;
    try {
      await writeFile(partial, bytes);
      await writeFile(partialSide, sidecar);
    } catch (e) {
      await Promise.all([rm(partial, { force: true }), rm(partialSide, { force: true })]);
      throw e;
    }
    await rename(partialSide, side);
    await rename(partial, file);
    return file;
  },
});

// A bucket error is not swallowed here as a disk one is: a read that failed must not look like a picture not drawn,
// or a draw would be paid for twice. Callers that only display a picture catch it.
const r2Store = (bucket: R2Bucket): Store => ({
  async head(key) {
    const object = await bucket.head(key);
    return object ? { stamp: object.uploaded.getTime(), size: object.size } : null;
  },
  async get(key) {
    const object = await bucket.get(key);
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  },
  async putSidecar(key, text) {
    await bucket.put(key, text, { httpMetadata: { contentType: "application/json" } });
  },
  async remove(key) {
    await bucket.delete(key);
    await bucket.delete(sidecarKey(key));
  },
  async putPlate(key, bytes, sidecar) {
    await bucket.put(sidecarKey(key), sidecar, { httpMetadata: { contentType: "application/json" } });
    await bucket.put(key, bytes, { httpMetadata: { contentType: "image/webp" } });
    return key;
  },
});

/** The bucket on Cloudflare, unless a directory was named; otherwise that directory (default platesDir()). */
const storeFor = (dir?: string): Store => {
  const bucket = dir === undefined ? cloudflareEnv()?.PLATES : undefined;
  return bucket ? r2Store(bucket) : diskStore(dir ?? platesDir());
};

/**
 * The address a picture is served at. The path names its place and style, so an address never serves a picture of another
 * style; the version names this picture (a hash of its write time and size) and the rating it was drawn under, so a
 * redrawn or re-rated picture is a new image address and never a cached old one.
 */
export const plateSrc = (worldId: string, placeKey: string, version: string, style: string = LEGACY_STYLE, kind: PictureKind = "place") => `/plates/${worldId}/${fileName(placeKey, style, kind)}?v=${version}`;

/** The version for a drawn picture's address, or null if there is no picture. A stat, no read of the picture. */
export async function plateVersion(worldId: string, placeKey: string, drawnUnder: Rating, dir?: string, style?: string, kind?: PictureKind): Promise<string | null> {
  const key = keyOf(worldId, placeKey, style, kind);
  if (!key) return null;
  try {
    const found = await storeFor(dir).head(key);
    return found && found.size > 0 ? `${createHash("sha1").update(`${found.stamp}:${found.size}`).digest("hex").slice(0, 8)}-${drawnUnder}` : null;
  } catch {
    return null;
  }
}

export async function isDrawn(worldId: string, placeKey: string, dir?: string, style?: string, kind?: PictureKind): Promise<boolean> {
  const key = keyOf(worldId, placeKey, style, kind);
  const found = key ? await storeFor(dir).head(key) : null;
  return found !== null && found.size > 0;
}

/** The picture's bytes, or null if there is none (or either part is not an ID). */
export async function readPlate(worldId: string, placeKey: string, dir?: string, style?: string, kind?: PictureKind): Promise<Uint8Array | null> {
  const key = keyOf(worldId, placeKey, style, kind);
  return key ? storeFor(dir).get(key) : null;
}

/** How permissive each rating is: a picture drawn under one is fit for a world rated that or looser. */
const LOOSENESS: Record<Rating, number> = { everyone: 0, teens: 1, adults: 2 };

/** What a picture's sidecar records (its rating and style, and for some kinds more: a frontispiece's description, a map's labels), or null if there is none or it cannot be read. */
export async function plateRecord(worldId: string, placeKey: string, dir?: string, style?: string, kind?: PictureKind): Promise<Record<string, unknown> | null> {
  const key = keyOf(worldId, placeKey, style, kind);
  if (!key) return null;
  try {
    const bytes = await storeFor(dir).get(sidecarKey(key));
    const record: unknown = JSON.parse(new TextDecoder().decode(bytes ?? undefined));
    return typeof record === "object" && record !== null ? (record as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The rating a picture was drawn under, from its sidecar; null if there is no sidecar or it cannot be read. */
export async function plateRating(worldId: string, placeKey: string, dir?: string, style?: string, kind?: PictureKind): Promise<Rating | null> {
  const drawn = (await plateRecord(worldId, placeKey, dir, style, kind))?.rating;
  return RATINGS.includes(drawn as Rating) ? (drawn as Rating) : null;
}

/**
 * Whether a drawn picture may be shown in a world now rated `current`. The world's rating may tighten after a picture
 * was drawn, and then the picture is not shown (type only). A picture with no readable rating record is not shown
 * either (`backfillRatings` writes records for older ones).
 */
export async function plateFitsRating(worldId: string, placeKey: string, current: Rating, dir?: string, style?: string, kind?: PictureKind): Promise<boolean> {
  const drawn = await plateRating(worldId, placeKey, dir, style, kind);
  return drawn !== null && fitsRating(drawn, current);
}

/** Whether a picture drawn under `drawn` may be shown in a world now rated `current`. */
export const fitsRating = (drawn: Rating, current: Rating) => LOOSENESS[current] >= LOOSENESS[drawn];

/** Records the rating a picture was drawn under, if it has no record yet. Returns whether it wrote one. */
export async function keepRating(worldId: string, placeKey: string, rating: Rating, dir?: string, note?: string, style?: string, kind?: PictureKind): Promise<boolean> {
  const key = keyOf(worldId, placeKey, style, kind);
  if (!key) throw new Error("not a place picture address");
  const store = storeFor(dir);
  if (await store.head(sidecarKey(key))) return false;
  await store.putSidecar(sidecarKey(key), JSON.stringify({ rating, ...(note ? { note } : {}) }));
  return true;
}

/**
 * Writes a picture in a style, with the rating and the style it was drawn under (and, for a kind that has more to keep, its
 * record), at that style's own key, so no picture of another style of the place is touched; returns the file, or on Cloudflare the bucket key. On disk both
 * are written to temporary files first, so if either write fails an earlier picture of the place is untouched; then
 * the rating is put in place, then the picture (a record with no picture does no harm, a picture with no record is
 * not shown). The bucket takes the rating, then the picture, in the same order.
 */
export async function writePlate(worldId: string, placeKey: string, bytes: Buffer, rating: Rating, dir?: string, style?: string, kind?: PictureKind, record?: Record<string, unknown>): Promise<string> {
  const key = keyOf(worldId, placeKey, style, kind);
  if (!key) throw new Error("not a place picture address");
  return storeFor(dir).putPlate(key, bytes, JSON.stringify({ rating, ...(style ? { style } : {}), ...(kind && kind !== "place" ? { kind } : {}), ...record }));
}

/** Removes a picture and its record, if there are any: a picture written for a draw whose claim was lost. */
export async function removePlate(worldId: string, placeKey: string, dir?: string, style?: string, kind?: PictureKind): Promise<void> {
  const key = keyOf(worldId, placeKey, style, kind);
  if (key) await storeFor(dir).remove(key);
}
