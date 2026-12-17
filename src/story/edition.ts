// A reader's finished edition, as anyone it is shared with may read it (docs/journeys/publishing.md, /e/[id]): the chapters
// written so far along the path its reader chose, each followed by the turn they took, and the ending when there is one.
// Never the name it is printed for, the reader's name or account, a chapter they did not choose, the plan, or the choices on
// offer at the chapter they are reading. Server only.
import type { Db } from "@/src/db";
import type { ChapterView, EndingView } from "@/lib/story";
import { loadStoryOperations } from "./store";
import { storyView } from "./view";

export interface Edition {
  title: string;
  /** The length the story was planned for, in chapters. */
  target: number;
  chapters: { number: number; title: string; paragraphs: ChapterView["paragraphs"]; sections?: ChapterView["sections"]; turn: string | null }[];
  ending: EndingView | null;
}

/** The edition of a story, or null when there is none to read (no such story, one begun under the old rules, or no chapter written yet). */
export async function editionOf(db: Db, storyId: string, { passive = false }: { passive?: boolean } = {}): Promise<Edition | null> {
  const view = await storyView(db, storyId, { passive });
  if (!view || view.closed) return null;
  const start = (await loadStoryOperations(db, storyId)).find((op) => op.body.kind === "story.start")?.body;
  const title = start?.kind === "story.start" ? start.plan.title : null;
  const chapters = view.chapters.filter((c) => c.complete).map((c) => ({ number: c.number, title: c.title, paragraphs: c.paragraphs, ...(c.sections ? { sections: c.sections } : {}), turn: c.chosen?.told ?? null }));
  if (!title || !chapters.length) return null;
  return { title, target: view.target, chapters, ending: view.ending };
}
