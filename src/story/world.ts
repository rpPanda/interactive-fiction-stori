// What the story creator reads of a world: its profile and voice, and its most-named characters and places.
import type { Db } from "@/src/db";

export interface WorldMaterial {
  id: string;
  name: string;
  /** Profile and voice lines, by field: "period", "setting", "pointOfView"… */
  profile: { field: string; text: string }[];
  characters: { name: string; description: string }[];
  places: { name: string; description: string }[];
}

const CHARACTERS = 40;
const PLACES = 25;

export async function loadWorldMaterial(db: Db, worldId: string): Promise<WorldMaterial> {
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirstOrThrow();
  const profileRow = await db.selectFrom("world_profile").select(["profile", "voice"]).where("world_id", "=", worldId).executeTakeFirst();
  const lines = (record: unknown) =>
    Object.entries((record ?? {}) as Record<string, { text?: string }>).flatMap(([field, v]) => (v?.text ? [{ field, text: v.text }] : []));
  const top = (kind: string, limit: number) =>
    db
      .selectFrom("entity")
      .select(["name", "description"])
      .where("world_id", "=", worldId)
      .where("status", "=", "active")
      .where("kind", "=", kind)
      .orderBy("mention_count", "desc")
      .orderBy("name")
      .limit(limit)
      .execute();
  return {
    id: world.id,
    name: world.name,
    profile: [...lines(profileRow?.profile), ...lines(profileRow?.voice)],
    characters: await top("character", CHARACTERS),
    places: await top("place", PLACES),
  };
}
