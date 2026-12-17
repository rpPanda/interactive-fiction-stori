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

function load(id: string, owner: string): Kit {
  const pack = getPack("look", id);
  if (!pack) throw new Error(`The ${owner} look pack ${id} is not built: run npm run packs.`);
  const { problems } = checkKit(pack.kit);
  if (problems.length) throw new Error(`The ${owner} look breaks the floor: ${problems.map((p) => p.message).join(" ")}`);
  return pack.kit;
}

const kits = { holmes: load(PACKS.holmes, "holmes"), austen: load(PACKS.austen, "austen") } satisfies Record<WorldId, Kit>;

export const PUBLISHED_KITS: Record<WorldId, Kit> = kits;
export const PUBLISHED: Record<WorldId, Look> = { holmes: lookOfKit(kits.holmes), austen: lookOfKit(kits.austen) };

/**
 * The house kits every author may start from (A3), each with what it is for in a line. Only these five packs are offered:
 * the two worlds' own packs above are not, so a house world's page is never offered to another world.
 */
const HOUSE: { id: string; character: string }[] = [
  { id: "plain-proof", character: "The most legible start: a book page in one sans face, with lining figures and spaced paragraphs." },
  { id: "commonplace", character: "A private notebook: indented paragraphs, a small-capitals first line, a raised initial and fleurons." },
  { id: "woodcut", character: "Old print: a dropped capital over three lines, laid paper, Roman chapter numbers and a double rule to close." },
  { id: "inscription", character: "Stone and ceremony: centred capital headings, ornamental numbers and asterisms. Capitals can tire over long titles." },
  { id: "field-notes", character: "Observation and record: lining figures, documents set between rules, dots for breaks and tabs for choices." },
];

/** The pack ids of the house kits: starting points in the kit editor, not looks a world's readers are shown (the Ready page's list leaves them out). */
export const HOUSE_PACK_IDS: ReadonlySet<string> = new Set(HOUSE.map(({ id }) => id));

let houses: { kit: Kit; character: string }[] | undefined;

/** Loaded on first use, by the editor only, so a starter pack that fails its check cannot stop the reading pages that import this module. */
export function houseKits(): { kit: Kit; character: string }[] {
  return (houses ??= HOUSE.map(({ id, character }) => ({ kit: load(id, "house"), character })));
}
