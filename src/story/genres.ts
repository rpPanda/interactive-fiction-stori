// Which genres a world's shelf holds, and how much of each (plan/book-engine/b-story-core-and-packs.md, B8; Engine H4 will
// let an author restrict a world to some). The shelf keeps a stock of free titles for each slot, a genre and a length, in
// the default cast policy (a reader's own cast or seat makes a title for them alone, never a shelf title), and the refill
// tops each slot up to its own target. Pure data, so the pool, the service and the scripts read one definition.
import { listPacks } from "@/src/packs";
import type { Db } from "@/src/db";
import { DEFAULT_GENRE, type Length } from "./terms";

export { DEFAULT_GENRE };

/** The lengths the shelf is stocked in. A medium story or a novel is planned for one reader who asks (pool.ts, lengthToBegin). */
export const SHELF_LENGTHS: readonly Length[] = ["short"];

/** What a stock of titles is counted and refilled by. */
export interface ShelfSlot {
  genre: string;
  length: Length;
}

/** Every genre pack this build has, the default genre first. */
const builtGenres = () => listPacks("genre").map((p) => p.id).sort((a, b) => Number(b === DEFAULT_GENRE) - Number(a === DEFAULT_GENRE));

/**
 * The genres a world offers its readers, the default genre first. Until an author can restrict it (Engine H4) a world offers
 * every genre pack that is built, which is what its page lists and what its shelf is stocked in.
 */
export async function allowedGenres(db: Db, worldId: string): Promise<string[]> {
  // An author's own restriction will be read from the world here.
  void [db, worldId];
  return builtGenres();
}

/** Whether a world offers the genre. */
export async function offersGenre(db: Db, worldId: string, genre: string): Promise<boolean> {
  return (await allowedGenres(db, worldId)).includes(genre);
}

/** The slots a world's shelf is kept stocked in: each allowed genre in each shelf length. */
export async function shelfSlots(db: Db, worldId: string): Promise<ShelfSlot[]> {
  const genres = await allowedGenres(db, worldId);
  return genres.flatMap((genre) => SHELF_LENGTHS.map((length) => ({ genre, length })));
}
