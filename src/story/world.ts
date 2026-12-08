// What the story creator reads of a world: its profile and voice, and its most-named characters and places.
import type { Db } from "@/src/db";

export interface WorldMaterial {
  id: string;
  name: string;
  /** Profile and voice lines, by field: "period", "setting", "pointOfView"… */
  profile: { field: string; text: string }[];
  /** How the books are told: voice aspects and devices, each with the paragraphs that show it. */
  voice: { field: string; text: string; passages: string[] }[];
  characters: { name: string; description: string }[];
  places: { name: string; description: string }[];
}

const CHARACTERS = 40;
const PLACES = 25;

export async function loadWorldMaterial(db: Db, worldId: string): Promise<WorldMaterial> {
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirstOrThrow();
  const profileRow = await db.selectFrom("world_profile").select(["profile", "voice", "devices"]).where("world_id", "=", worldId).executeTakeFirst();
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
    voice: [
      ...Object.entries((profileRow?.voice ?? {}) as Record<string, { text?: string; passages?: string[] }>),
      ...Object.values((profileRow?.devices ?? {}) as Record<string, { name?: string; text?: string; passages?: string[] }>).map(
        (d) => [d.name ?? "device", d] as const,
      ),
    ].flatMap(([field, v]) => (v?.text ? [{ field, text: v.text, passages: v.passages ?? [] }] : [])),
    characters: await top("character", CHARACTERS),
    places: await top("place", PLACES),
  };
}

/** The text of book paragraphs by address, in the order asked; missing ones are left out. */
export async function passageTexts(db: Db, addresses: string[]): Promise<string[]> {
  if (!addresses.length) return [];
  const rows = await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute();
  const byAddress = new Map(rows.map((r) => [r.address, r.text]));
  return addresses.flatMap((a) => byAddress.get(a) ?? []);
}
