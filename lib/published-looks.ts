// The published look of each world: the look packs under packs/look/, read through the pack registry. Written by hand for
// the two sample worlds and chosen by the owner on 9 December 2026; later a model drafts the first version from the world
// profile and a world builder edits it. PUBLISHED is each kit's look, for everything that reads a look; PUBLISHED_KITS
// are the kits themselves, with the new variables, their locks and the night variant.

import { getPack } from "@/src/packs";
import type { WorldId } from "./catalogue";
import { checkKit, lookOfKit, type Kit } from "./kit";
import type { Look } from "./look";

/** The look pack each world wears. */
const PACKS: Record<WorldId, string> = { holmes: "fog-proof", austen: "silhouette" };

function load(world: WorldId): Kit {
  const pack = getPack("look", PACKS[world]);
  if (!pack) throw new Error(`The ${world} look pack ${PACKS[world]} is not built: run npm run packs.`);
  const { problems } = checkKit(pack.kit);
  if (problems.length) throw new Error(`The ${world} look breaks the floor: ${problems.map((p) => p.message).join(" ")}`);
  return pack.kit;
}

const kits = { holmes: load("holmes"), austen: load("austen") } satisfies Record<WorldId, Kit>;

export const PUBLISHED_KITS: Record<WorldId, Kit> = kits;
export const PUBLISHED: Record<WorldId, Look> = { holmes: lookOfKit(kits.holmes), austen: lookOfKit(kits.austen) };
