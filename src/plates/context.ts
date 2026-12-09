// What a prompt for a place of a world is made from, read from the world's own records: its places, their sheets and its
// period. The real draw (draw.ts) and the look editor's preview both read it here. Server code only.
import { eraOf, type Era, type PlateSubject } from "@/lib/plate-prompt";
import type { Db } from "@/src/db";
import type { SheetSnapshot } from "@/src/world/operations";
import { worldPlaces, type WorldPlace } from "./resolve";

export interface PlateWorld {
  places: WorldPlace[];
  sheets: Record<string, SheetSnapshot>;
  era: Era;
}

export async function plateWorld(db: Db, worldId: string): Promise<PlateWorld> {
  const places = await worldPlaces(db, worldId);
  const sheets = ((await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst())?.sheets ?? {}) as Record<string, SheetSnapshot>;
  const profile = ((await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst())?.profile ?? {}) as Record<string, { text?: string } | undefined>;
  return { places, sheets, era: eraOf(profile) };
}

/** The place in plain words from its record and its sheet. */
export function subjectOf(place: WorldPlace, sheet: SheetSnapshot | undefined): PlateSubject {
  return { name: place.name, details: [place.description, sheet?.summary?.text, sheet?.feel?.text, sheet?.contents?.text] };
}
