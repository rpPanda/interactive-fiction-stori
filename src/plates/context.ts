// What a prompt for a place of a world is made from, read from the world's own records: its places, their sheets and its
// period. The real draw (draw.ts) and the look editor's preview both read it here. Server code only.
import { eraOf, type Era, type PlateSubject } from "@/lib/plate-prompt";
import type { Db } from "@/src/db";
import type { SheetSnapshot } from "@/src/world/operations";
import { snapshotAt } from "@/src/world/snapshot";
import { worldPlaces, type WorldPlace } from "./resolve";

export interface PlateWorld {
  places: WorldPlace[];
  sheets: Record<string, SheetSnapshot>;
  era: Era;
}

/** The world's places, sheets and period as they stood at `seq` (the pin of the plan a picture is for), or live when no seq is given: the look editor's preview shows the world as the author has it now. */
export async function plateWorld(db: Db, worldId: string, seq?: number | string | null): Promise<PlateWorld> {
  const places = await worldPlaces(db, worldId, seq);
  if (seq != null) {
    const { state } = await snapshotAt(db, worldId, Number(seq));
    return { places, sheets: state.sheets, era: eraOf(state.profile) };
  }
  const sheets = ((await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst())?.sheets ?? {}) as Record<string, SheetSnapshot>;
  const profile = ((await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst())?.profile ?? {}) as Record<string, { text?: string } | undefined>;
  return { places, sheets, era: eraOf(profile) };
}

/** The place in plain words from its record and its sheet. */
export function subjectOf(place: WorldPlace, sheet: SheetSnapshot | undefined): PlateSubject {
  return { name: place.name, details: [place.description, sheet?.summary?.text, sheet?.feel?.text, sheet?.contents?.text] };
}
