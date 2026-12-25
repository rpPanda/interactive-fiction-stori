// What each kind of picture costs and may cost (plan/book-engine/g-art-and-vibe.md, G4 and G8): its own cap, like
// PLATE_CAP_USD, its own shape and so its own reserved ceiling, the id its spend is counted under, and the key it is cached
// by. A place's key is its id; every other kind's is a digest of what the picture depends on (world, place or character,
// look, direction), so one picture serves every reader and is drawn once. Server code only.
import { createHash } from "node:crypto";
import type { Look } from "@/lib/look";
import { imageCeilingUsd } from "@/src/llm/prices";
import { PIECE_SHAPES, type ImagePack, type PictureKind } from "@/src/packs/image";

/**
 * The most the site's keys may spend on each kind of picture, in US dollars; reader keys pay for their own and are held
 * only to the reader's own monthly limit. A place's is PLATE_CAP_USD. At the kinds' ceilings (src/llm/prices.ts) these
 * allow at most 33 place plates, 25 headpieces, 25 cameos, 8 maps, 12 initials and 33 frontispieces.
 */
export const KIND_CAP_USD: Record<PictureKind, number> = {
  place: 2,
  headpiece: 1,
  cameo: 1,
  map: 0.5,
  initial: 0.5,
  frontispiece: 2,
  memory: 1,
};

/** The prompt id a kind's model calls are recorded under, which is how its spend is counted apart from the other kinds'. A place's is the one every picture had before kinds. */
export const promptIdOf = (kind: PictureKind) => (kind === "place" ? "plate" : `plate-${kind}`);

/** The size and quality a picture of this kind is drawn at in this style. */
export function shapeOf(kind: PictureKind, style: Pick<ImagePack, "size" | "quality">): { size: string; quality: "low" | "medium" | "high" } {
  return kind === "place" || kind === "memory" ? { size: style.size, quality: style.quality } : PIECE_SHAPES[kind];
}

/** The most one request of this kind in this style can cost: the ceiling reserved before it is sent. The pack's schema guarantees there is one. */
export const ceilingOfKind = (kind: PictureKind, style: Pick<ImagePack, "model" | "size" | "quality">): number => {
  const { size, quality } = shapeOf(kind, style);
  return imageCeilingUsd(style.model, size, quality)!;
};

/** A key that is shaped like an id, from a digest of what a picture depends on: the same parts always give the same key. */
export function pieceId(...parts: string[]): string {
  const h = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** The look as a picture depends on it: its name and its art direction, as styled. A changed medium is a new look, so its pictures are drawn again. */
export const lookKeyOf = (look: Pick<Look, "name" | "plate">) => pieceId("look", look.name, look.plate.direction).slice(0, 13);
