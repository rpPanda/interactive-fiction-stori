// The first chapter a shelf title was prepared with, for a visitor with no account to read. Reads only: nothing is begun, written
// or charged. The one way in is previewOf, which checks the title as the shelf lists it for this viewer, the world as the viewer
// may open it, and only then the chapter. Server only.
import type { Db } from "@/src/db";
import { worldAccess, type Viewer } from "@/src/publishing/visibility";
import { publicTextProblems, repeatsSecret } from "./headless";
import { StoryPlan } from "./plan";
import { personalise, protagonistOf, templateOf } from "./pool";
import { displayCopy, titleBySlug, type Title } from "./titles";

/** `chapter` is the first chapter's own title, when it has one that gives nothing away. */
export type Preview = { title: Title; chapter: string | null; paragraphs: string[] };

/**
 * The prepared first chapter of the title a slug names, if this viewer may read it: the title is on the shelf for them (titleBySlug:
 * not taken off it by the author, not asked for, not in a reader's own world, its plan whole and fitting the world's publication), its
 * world is open to them (worldAccess: not private, not unlisted without its key, not taken down), and its first chapter is written.
 * Null for anything else. `listed` is that title when the caller has just read it off the public shelf. Every page that shows a prepared chapter to a viewer goes through here.
 */
export async function previewOf(db: Db, slug: string, viewer: Viewer, listed?: Title): Promise<Preview | null> {
  const title = listed ?? (await titleBySlug(db, slug, { readerId: viewer.readerId }));
  if (!title || !worldAccess(viewer, title.world.gate)) return null;
  const first = await firstChapter(db, title.planId);
  return first && { title, ...first };
}

/**
 * The paragraphs of a pool row's first chapter, once written, with the protagonist's placeholder read as the page reads it
 * elsewhere ("The protagonist"). Only a row that is on the shelf for everyone: taken_at null (not taken off it, not asked for, not
 * a reader's copy) and no reader's own world. It does not check the world or the author's desk; previewOf does, so use that.
 */
export async function preparedFirstChapter(db: Db, planId: string): Promise<string[] | null> {
  return (await firstChapter(db, planId))?.paragraphs ?? null;
}

async function firstChapter(db: Db, planId: string): Promise<{ chapter: string | null; paragraphs: string[] } | null> {
  const pool = await db
    .selectFrom("story_plan_pool")
    .select(["story_id", "plan"])
    .where("id", "=", planId)
    .where("taken_at", "is", null)
    .where("reader_world_id", "is", null)
    .executeTakeFirst();
  if (!pool?.story_id) return null;
  const chapter = await db
    .selectFrom("story_chapter")
    .select(["title", "paragraphs", "complete", "error"])
    .where("story_id", "=", pool.story_id)
    .where("number", "=", 1)
    .where("branch", "=", "")
    .executeTakeFirst();
  if (!chapter?.complete || chapter.error) return null;
  const paragraphs = chapter.paragraphs as string[];
  if (leaksBeforeChoice(pool.plan, paragraphs)) return null;
  const named = chapter.title?.trim();
  return { chapter: named && !leaksBeforeChoice(pool.plan, [named]) ? displayCopy(named) : null, paragraphs: paragraphs.map(displayCopy) };
}

/** A choice a reader may make at the end of the prepared chapter: the engine's name for it, its words, and the line it becomes once made. */
export type FirstChoice = { id: string; label: string; told: string };

/**
 * The choices offered after a title's prepared first chapter, for a title previewOf has already let this viewer read. They are the
 * ones a story begun on the title's own terms is given (startFromTitle). None when a label fails the chapter's own screen: the page
 * then ends as it does for a title with no choices. A told line that fails it is replaced by the choice's label.
 */
export async function preparedFirstChoices(db: Db, planId: string): Promise<FirstChoice[]> {
  const pool = await db.selectFrom("story_plan_pool").select(["story_id", "plan"]).where("id", "=", planId).executeTakeFirst();
  const offer = pool?.story_id ? (await templateOf(db, pool.story_id)).offer : null;
  if (!pool || offer?.kind !== "choice.offer") return [];
  const labels = offer.choices.map((c) => c.label);
  if (leaksBeforeChoice(pool.plan, labels)) return [];
  return offer.choices.map((c) => ({ id: c.action, label: displayCopy(c.label), told: displayCopy(leaksBeforeChoice(pool.plan, [c.told]) ? c.label : c.told) }));
}

/**
 * Whether the chapter shows a reader something the story keeps for later, so it is withheld (fail closed). The plan is read as the
 * shelf reads it (protagonist's name in place of the placeholder), and the chapter is checked two ways, each with the existing rule:
 * copiedSecrets' fixed secrets (clue answers and details, reveal meanings: repeatsSecret), and publicTextProblems' later material (the
 * beats of chapter two on, endings, thread outcome lines, choice outcomes). A reveal's text is what the protagonist comes upon, which
 * chapter one may show, so publicTextProblems is run with no reveals; a reveal's meaning is still screened by repeatsSecret.
 */
function leaksBeforeChoice(rawPlan: unknown, paragraphs: string[]): boolean {
  const parsed = StoryPlan.safeParse(rawPlan);
  const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
  const plan = viewpoint ? personalise(parsed.data, viewpoint.name) : null;
  if (!plan) return true;
  const text = paragraphs.join(" ");
  const withoutReveals = { ...plan, threads: plan.threads.map((t) => ({ ...t, reveals: [] })) };
  return repeatsSecret(plan, text) || publicTextProblems(withoutReveals, [text]).length > 0;
}
