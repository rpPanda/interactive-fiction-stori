// The kit a reading page wears. Server code only. The world's logged look is a plain look (a kit's log operations come
// with the kit editor), which wears every new variable at its default; a published look is the pack's whole kit, with its
// variables and its night variant. A look is the published one when it is the same look, whichever module read it.
import { isDeepStrictEqual } from "node:util";
import type { WorldId } from "@/lib/catalogue";
import { kitFromLook, type Kit } from "@/lib/kit";
import type { Look } from "@/lib/look";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";

export function kitWorn(look: Look): Kit {
  const world = (Object.keys(PUBLISHED) as WorldId[]).find((w) => isDeepStrictEqual(PUBLISHED[w], look));
  return world ? PUBLISHED_KITS[world] : kitFromLook(look);
}
