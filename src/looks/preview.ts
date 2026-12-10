// What the look editor's prompt preview is made from: the same real places, sheets, period and rating that the real draw
// reads (src/plates/context.ts), so the preview shows what would be sent. Server code only.
import type { WorldId } from "@/lib/catalogue";
import type { Era, PlateSubject } from "@/lib/plate-prompt";
import type { Db } from "@/src/db";
import { plateWorld, subjectOf } from "@/src/plates/context";
import type { Rating } from "@/src/world/operations";
import { LIMIT_MS, lookDb, within } from "./current";
import { builderWorldFor } from "./world";

const PREVIEW_PLACES = 3;

export interface PlateContext {
  rating: Rating;
  era: Era;
  /** The built world's most-mentioned places, as the draw reads them; null when it has none (or the database is slow), and the page then shows labelled samples. */
  subjects: PlateSubject[] | null;
}

/** "Teens" is what a world not yet rated is previewed at. */
export async function plateContext(world: WorldId, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<PlateContext> {
  return plateContextOf(async (d) => (await builderWorldFor(d, world))?.id ?? null, db, limitMs);
}

/** The same, for a built world by its own id (an author's world has no catalogue entry). */
export async function plateContextForWorld(worldId: string, db: Db = lookDb(), limitMs = LIMIT_MS): Promise<PlateContext> {
  return plateContextOf(async () => worldId, db, limitMs);
}

async function plateContextOf(builtId: (db: Db) => Promise<string | null>, db: Db, limitMs: number): Promise<PlateContext> {
  const read = async () => {
    const id = await builtId(db);
    if (!id) return null;
    const rated = await db.selectFrom("operation").select("payload").where("world_id", "=", id).where("kind", "=", "world.rating.set").orderBy("seq", "desc").executeTakeFirst();
    const { places, sheets, era } = await plateWorld(db, id);
    const top = [...places].sort((a, b) => b.mentions - a.mentions).slice(0, PREVIEW_PLACES);
    return { rating: (rated?.payload as { rating?: Rating } | undefined)?.rating ?? "teens", era, subjects: top.length ? top.map((p) => subjectOf(p, sheets[p.id])) : null };
  };
  return (await within(read(), limitMs)) ?? { rating: "teens", era: { period: null, setting: null }, subjects: null };
}
