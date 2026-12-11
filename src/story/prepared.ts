// The first chapter a shelf title was prepared with, for a visitor with no account to read. Reads only: nothing is begun, written
// or charged. The one way in is previewOf, which checks the title as the shelf lists it for this viewer, the world as the viewer
// may open it, and only then the chapter. Server only.
import type { Db } from "@/src/db";
import { worldAccess, type Viewer } from "@/src/publishing/visibility";
import { displayCopy, titleBySlug, type Title } from "./titles";

export type Preview = { title: Title; paragraphs: string[] };

/**
 * The prepared first chapter of the title a slug names, if this viewer may read it: the title is on the shelf for them (titleBySlug:
 * not taken off it by the author, not asked for, not in a reader's own world, its plan whole and fitting the world's publication), its
 * world is open to them (worldAccess: not private, not unlisted without its key, not taken down), and its first chapter is written.
 * Null for anything else. Every page that shows a prepared chapter to a viewer goes through here.
 */
export async function previewOf(db: Db, slug: string, viewer: Viewer): Promise<Preview | null> {
  const title = await titleBySlug(db, slug, { readerId: viewer.readerId });
  if (!title || !worldAccess(viewer, title.world.gate)) return null;
  const paragraphs = await preparedFirstChapter(db, title.planId);
  return paragraphs ? { title, paragraphs } : null;
}

/**
 * The paragraphs of a pool row's first chapter, once written, with the protagonist's placeholder read as the page reads it
 * elsewhere ("The protagonist"). Only a row that is on the shelf for everyone: taken_at null (not taken off it, not asked for, not
 * a reader's copy) and no reader's own world. It does not check the world or the author's desk; previewOf does, so use that.
 */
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
