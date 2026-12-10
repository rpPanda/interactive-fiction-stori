// The kit a reading page wears. Server code only. The world's logged look is a plain look (a kit's log operations come
// with the kit editor), which wears every new variable at its default; a published look is the pack's whole kit, with its
// variables and its night variant. A published look is told by being the very object the registry holds.
import type { WorldId } from "@/lib/catalogue";
import { kitFromLook, type Kit } from "@/lib/kit";
import type { Look } from "@/lib/look";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";

export function kitWorn(look: Look): Kit {
  const world = (Object.keys(PUBLISHED) as WorldId[]).find((w) => PUBLISHED[w] === look);
  return world ? PUBLISHED_KITS[world] : kitFromLook(look);
}
