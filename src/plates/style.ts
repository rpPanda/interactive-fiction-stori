// The image style a world's pictures are drawn with: the pack its kit names (kit.pictures.style), else the default
// (packs/image/plate-landscape@1: today's model, size and quality). Server code only.
import { kitOf } from "@/lib/kit";
import { DEFAULT_IMAGE_STYLE } from "@/lib/kit-vocab";
import type { Look } from "@/lib/look";
import { imageCeilingUsd } from "@/src/llm/prices";
import { getPack } from "@/src/packs";
import type { ImagePack } from "@/src/packs/image";

export function defaultImageStyle(): ImagePack {
  const pack = getPack("image", DEFAULT_IMAGE_STYLE);
  if (!pack) throw new Error(`The default image style ${DEFAULT_IMAGE_STYLE} is not built: run npm run packs.`);
  return pack;
}

/** The style a stored look or kit asks for. An old look, or a kit naming a style that is not built, gets the default. */
export function imageStyleOf(stored: unknown): ImagePack {
  const id = kitOf(stored)?.pictures.style;
  return (id ? getPack("image", id) : undefined) ?? defaultImageStyle();
}

/** The most one request of the style can cost: the ceiling reserved before it is sent. The pack's schema guarantees there is one. */
export const ceilingOf = (style: ImagePack): number => imageCeilingUsd(style.model, style.size, style.quality)!;

/** The look with the style's medium and what it avoids added to its art direction, as the picture is asked for. A style with neither leaves it as it is. */
export function styledLook(look: Look, style: Pick<ImagePack, "medium" | "avoid">): Look {
  const added = [style.medium && `Medium: ${style.medium}.`, style.avoid.length > 0 && `Avoid: ${style.avoid.join("; ")}.`].filter(Boolean);
  return added.length ? { ...look, plate: { ...look.plate, direction: [look.plate.direction, ...added].join(" ") } } : look;
}
