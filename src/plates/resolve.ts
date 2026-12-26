// A title's opening place, matched to a place in its world. Server code only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { PROTAGONIST } from "@/src/story/pool";
import { normalizeForMatch } from "@/src/world/mentions";
import { snapshotPart } from "@/src/world/snapshot";

export interface WorldPlace {
  id: string;
  name: string;
  description: string;
  mentions: number;
  /** The name and the aliases that name only this place. */
  names: string[];
}

export const MIN_NAME = 3;
export const fold = (text: string) => normalizeForMatch(text).toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ").trim();

/** What matching needs of a snapshot: its active places whole, and of every other active entity only the names it answers to. */
interface PlacesPart {
  places: { id: string; name: string; description: string; aliases: string[]; mentions: number }[];
  others: string[][];
}

const PLACES_PART = sql<PlacesPart>`(
  select jsonb_build_object(
    'places', coalesce(jsonb_agg(jsonb_build_object('id', e.value->'id', 'name', e.value->'name', 'description', e.value->'description', 'aliases', e.value->'aliases', 'mentions', coalesce(state->'mentions'->e.key, '0'))) filter (where e.value->>'kind' = 'place'), '[]'),
    'others', coalesce(jsonb_agg(jsonb_build_array(e.value->'name') || (e.value->'aliases')) filter (where e.value->>'kind' <> 'place'), '[]')
  )
  from jsonb_each(state->'state'->'entities') e
  where e.value->>'status' = 'active')`;

/** The active places of a snapshot, as the projection's rows give them. An alias another active entity also carries answers to no place. */
function snapshotPlaces({ places, others }: PlacesPart): WorldPlace[] {
  const carriers = new Map<string, number>();
  for (const names of [...places.map((p) => [p.name, ...p.aliases]), ...others]) for (const name of new Set(names.map(fold))) carriers.set(name, (carriers.get(name) ?? 0) + 1);
  return places.map(({ aliases, ...place }) => ({ ...place, names: [place.name, ...aliases.filter((alias) => carriers.get(fold(alias)) === 1)] }));
}

/**
 * The active places of a world, with the names each answers to: as the world stood at `seq` (the pin of the plan they are
 * wanted for), or from the live projection when no seq is given.
 */
export async function worldPlaces(db: Db, worldId: string, seq?: number | string | null): Promise<WorldPlace[]> {
  if (seq != null) return snapshotPlaces(await snapshotPart(db, worldId, Number(seq), "places", PLACES_PART));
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
