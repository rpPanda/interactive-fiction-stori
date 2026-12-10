// Which built world stands behind a catalogue world: matched by the book it was built from, never by a second list.
import { WORLDS, type WorldId } from "@/lib/catalogue";
import SOURCES from "@/lib/look-drafts/sources.json";
import type { Db } from "@/src/db";

/**
 * The live builder world, with a profile, made from the world's source book (by work slug, in
 * lib/look-drafts/sources.json). Given an id, only that world, if it is one of them. Otherwise one
 * named exactly as the catalogue names it, else the oldest, since later worlds on a book are copies.
 */
export async function builderWorldFor(db: Db, world: WorldId, id?: string): Promise<{ id: string; name: string } | null> {
  const slug = (SOURCES as Record<string, string>)[world];
  if (!slug) return null;
  const rows = await db
    .selectFrom("world")
    .innerJoin("world_profile", "world_profile.world_id", "world.id")
    .innerJoin("world_source", "world_source.world_id", "world.id")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["world.id", "world.name"])
    .where("world.archived_at", "is", null)
    .where("work.slug", "=", slug)
    .orderBy("world.created_at")
    .execute();
  const name = WORLDS[world].name.toLowerCase();
  const match = id ? rows.find((r) => r.id === id) : (rows.find((r) => r.name.toLowerCase() === name) ?? rows[0]);
  return match ? { id: match.id, name: match.name } : null;
}

/**
 * The catalogue world a built world is the house's row for: the very row builderWorldFor gives it, which is the one the
 * site reads its look from. A copy of the same book, or an author's own world of it, is not. Judged on the world's
 * identity, never on the name a request used for it.
 */
export async function catalogueWorldOf(db: Db, worldId: string): Promise<WorldId | null> {
  for (const world of Object.keys(WORLDS) as WorldId[]) if ((await builderWorldFor(db, world))?.id === worldId) return world;
  return null;
}
