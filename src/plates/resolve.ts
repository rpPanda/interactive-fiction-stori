// A title's opening place, matched to a place in its world. Server code only.
import type { Db } from "@/src/db";
import { PROTAGONIST } from "@/src/story/pool";
import { normalizeForMatch } from "@/src/world/mentions";
import { snapshotAt, type WorldSnapshot } from "@/src/world/snapshot";

export interface WorldPlace {
  id: string;
  name: string;
  description: string;
  mentions: number;
  /** The name and the aliases that name only this place. */
  names: string[];
}

const MIN_NAME = 3;
const fold = (text: string) => normalizeForMatch(text).toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ").trim();

/** The active places of a snapshot, as the projection's rows give them. An alias another active entity also carries answers to no place. */
function snapshotPlaces({ state, mentions }: WorldSnapshot): WorldPlace[] {
  const active = Object.values(state.entities).filter((e) => e.status === "active");
  const carriers = new Map<string, Set<string>>();
  for (const e of active) for (const name of [e.name, ...e.aliases]) carriers.set(fold(name), (carriers.get(fold(name)) ?? new Set()).add(e.id));
  return active
    .filter((e) => e.kind === "place")
    .map((e) => ({
      id: e.id,
      name: e.name,
      description: e.description,
      mentions: mentions[e.id] ?? 0,
      names: [e.name, ...e.aliases.filter((alias) => carriers.get(fold(alias))!.size === 1)],
    }));
}

/**
 * The active places of a world, with the names each answers to: as the world stood at `seq` (the pin of the plan they are
 * wanted for), or from the live projection when no seq is given.
 */
export async function worldPlaces(db: Db, worldId: string, seq?: number | string | null): Promise<WorldPlace[]> {
  if (seq != null) return snapshotPlaces(await snapshotAt(db, worldId, Number(seq)));
  const places = await db
    .selectFrom("entity")
    .select(["id", "name", "description", "mention_count"])
    .where("world_id", "=", worldId)
    .where("kind", "=", "place")
    .where("status", "=", "active")
    .where("merged_into", "is", null)
    .execute();
  if (!places.length) return [];
  const aliases = await db
    .selectFrom("entity_alias")
    .select(["entity_id", "alias"])
    .where("world_id", "=", worldId)
    .where("ambiguous", "=", false)
    .where("entity_id", "in", places.map((p) => p.id))
    .execute();
  return places.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    mentions: p.mention_count,
    names: [p.name, ...aliases.filter((a) => a.entity_id === p.id).map((a) => a.alias)],
  }));
}

/**
 * The place a plan's opening line names, if any: the place with the longest whole name found as whole words in the
 * line ("Edward Bell's office, the City, London" holds "the City" and "London"; the longer wins), the more-mentioned
 * place on a tie. No match means no picture.
 */
export function matchPlace(places: WorldPlace[], line: string): WorldPlace | null {
  const text = ` ${fold(line.split(PROTAGONIST).join(" "))} `;
  let best: { place: WorldPlace; length: number } | null = null;
  for (const place of places) {
    for (const name of place.names) {
      const folded = fold(name);
      if (folded.length < MIN_NAME || !text.includes(` ${folded} `)) continue;
      const better = !best || folded.length > best.length || (folded.length === best.length && place.mentions > best.place.mentions);
      if (better) best = { place, length: folded.length };
    }
  }
  return best?.place ?? null;
}
