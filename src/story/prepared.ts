// The first chapter a shelf title was prepared with, for a signed-out visitor to read. Reads only: nothing is begun, written
// or charged. A title with no such chapter on the shelf now (taken off it, planned for a reader who asked, or planned in a
// reader's own world) has none to show, so a visitor gets nothing of it. Server only.
import type { Db } from "@/src/db";
import { displayCopy } from "./titles";

export async function preparedFirstChapter(db: Db, planId: string): Promise<string[] | null> {
  const pool = await db
    .selectFrom("story_plan_pool")
    .select("story_id")
    .where("id", "=", planId)
    .where("taken_at", "is", null)
    .where("reader_world_id", "is", null)
    .executeTakeFirst();
  if (!pool?.story_id) return null;
  const chapter = await db
    .selectFrom("story_chapter")
    .select(["paragraphs", "complete", "error"])
    .where("story_id", "=", pool.story_id)
    .where("number", "=", 1)
    .where("branch", "=", "")
    .executeTakeFirst();
  if (!chapter?.complete || chapter.error) return null;
  return (chapter.paragraphs as string[]).map(displayCopy);
}
