// What the world page reads beyond the engine's worldPage: the book's status, and a passage of the book. Server only.
import { sql } from "kysely";
import type { Db } from "@/src/db";

export { worldBySlug, worldPage, type WorldPage } from "@/src/story/titles";

const PASSAGE_MIN = 160;
const PASSAGE_MAX = 640;

/**
 * Whether the world's book is in the public domain (else it is shared by its author), and the first paragraph of the
 * book that is long enough to read as a page and short enough to fit one.
 */
export async function bookFacts(db: Db, worldId: string): Promise<{ publicDomain: boolean; passage: string | null }> {
  const source = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.id", "work.rights_basis"])
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.publication_order")
    .orderBy("work.title")
    .executeTakeFirst();
  if (!source) return { publicDomain: true, passage: null };
  const block = await db
    .selectFrom("block")
    .select("text")
    .where("work_id", "=", source.id)
    .where("kind", "=", "paragraph")
    .where(sql<number>`char_length(text)`, ">=", PASSAGE_MIN)
    .where(sql<number>`char_length(text)`, "<=", PASSAGE_MAX)
    .orderBy("position")
    .limit(1)
    .executeTakeFirst();
  return { publicDomain: source.rights_basis !== "uploader_confirmed", passage: block?.text.trim() ?? null };
}
