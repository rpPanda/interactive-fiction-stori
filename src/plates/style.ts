// The image style a world's pictures are drawn with: the pack its kit names (kit.pictures.style), else the default
// (packs/image/plate-landscape@1: today's model, size and quality). Server code only.
import { kitOf } from "@/lib/kit";
import { DEFAULT_IMAGE_STYLE } from "@/lib/kit-vocab";
import type { Look } from "@/lib/look";
import type { Db } from "@/src/db";
import { imageCeilingUsd } from "@/src/llm/prices";
import { getPack } from "@/src/packs";
import type { ImagePack } from "@/src/packs/image";
import { snapshotAt } from "@/src/world/snapshot";

export function defaultImageStyle(): ImagePack {
  const pack = getPack("image", DEFAULT_IMAGE_STYLE);
  if (!pack) throw new Error(`The default image style ${DEFAULT_IMAGE_STYLE} is not built: run npm run packs.`);
  return pack;
}

/** A style as it is recorded with a picture and a draw request: the pack's id and version. */
export const styleRef = (style: Pick<ImagePack, "id" | "version">) => `${style.id}@${style.version}`;

/** What a picture with no style in its record was drawn with: the one style there was, before styles. */
export const LEGACY_STYLE = `${DEFAULT_IMAGE_STYLE}@1`;

/** The pack a recorded style names, at exactly that version: a registry read, never the world's live look. */
export function imagePackOf(ref: string): ImagePack {
  const [id, version] = ref.split("@");
  const pack = getPack("image", id, Number(version));
  if (!pack) throw new Error(`The image style ${ref} is not built: run npm run packs.`);
  return pack;
}

/** The style a stored look or kit asks for. An old look, or a kit naming a style that is not built, gets the default. */
export function imageStyleOf(stored: unknown): ImagePack {
  const id = kitOf(stored)?.pictures.style;
  return (id ? getPack("image", id) : undefined) ?? defaultImageStyle();
}

/** The world's recorded look, or kit, as the log holds it at `seq` (the pin of the plan a picture is for), or live when no seq is given. */
export async function storedLook(db: Db, worldId: string, seq?: number | string | null): Promise<unknown> {
  if (seq != null) return (await snapshotAt(db, worldId, Number(seq))).state.look.look?.look;
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirst();
  return (row?.look as { look?: unknown } | null)?.look;
}

/** The image style the world asked for at `seq`, or live when no seq is given. */
export async function styleAt(db: Db, worldId: string, seq?: number | string | null): Promise<ImagePack> {
  return imageStyleOf(await storedLook(db, worldId, seq));
}

/** The most one request of the style can cost: the ceiling reserved before it is sent. The pack's schema guarantees there is one. */
export const ceilingOf = (style: ImagePack): number => imageCeilingUsd(style.model, style.size, style.quality)!;

/** The look with the style's medium and what it avoids added to its art direction, as the picture is asked for. A style with neither leaves it as it is. */
export function styledLook(look: Look, style: Pick<ImagePack, "medium" | "avoid">): Look {
  const added = [style.medium && `Medium: ${style.medium}.`, style.avoid.length > 0 && `Avoid: ${style.avoid.join("; ")}.`].filter(Boolean);
  return added.length ? { ...look, plate: { ...look.plate, direction: [look.plate.direction, ...added].join(" ") } } : look;
}
