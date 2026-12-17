// Who confirmed a world's books' rights, and when (db/migrations/0039). A book is a source of each world built from it. A world
// may be open to others only when every source has a confirmation, so the gate that opens a world reads this here. Server only.
import type { Db } from "@/src/db";
import { rightsBasisOf, type RightsAnswer } from "@/src/corpus/upload";

export type UnconfirmedSource = { id: string; title: string };

/**
 * The books a world is built from that no signed-in author has confirmed: nothing recorded, or a row missing its confirmer or its time.
 * Rights confirmations only grow; source additions take the world's lock, so no book lock is needed while this is checked.
 */
export async function unconfirmedSources(db: Db, worldId: string): Promise<UnconfirmedSource[]> {
  return db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.id", "work.title"])
    .where("world_source.world_id", "=", worldId)
    .where((eb) => eb.or([eb("work.rights_confirmed_by", "is", null), eb("work.rights_confirmed_at", "is", null)]))
    .orderBy("world_source.publication_order")
    .execute();
}

/** Records the answer to the rights question for a book: whose it is, as the signed-in author confirmed it, and the time now. */
export async function confirmRights(db: Db, workId: string, answer: RightsAnswer, confirmedBy: string): Promise<void> {
  await db
    .updateTable("work")
    .set({ rights_basis: rightsBasisOf(answer), rights_confirmed_by: confirmedBy, rights_confirmed_at: new Date() })
    .where("id", "=", workId)
    .execute();
}

export const rightsRefusal = (sources: UnconfirmedSource[]): string =>
  `Confirm the rights to “${sources[0].title}” before the world is open to others${sources.length > 1 ? `, and ${sources.length - 1} more book${sources.length > 2 ? "s" : ""}` : ""}: say whose book it is, under “Who can read it”.`;
