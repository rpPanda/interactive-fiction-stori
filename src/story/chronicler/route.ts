// What the chronicler may quote: the chapters the reader has finished, on the route they took. A chapter written ahead on a
// branch they did not choose is not theirs; a chapter they are still reading is not finished.
import type { Db } from "@/src/db";
import type { StoryState } from "@/src/story/state";
import { cleanQuote } from "@/src/story/memory/record";
import { plainChapter } from "@/src/story/telling/typeset";

/** The fewest characters a quote may have: a word or two is found in any chapter and shows nothing. */
export const QUOTE_MIN = 8;

/** The chapter at which the reader's story is finished: the final one once the story has ended, else the one before the chapter they are reading. */
export const finishedThrough = (state: StoryState): number => (state.ending ? state.chapter : state.chapter - 1);

/**
 * The text of chapters 1 to `through` on the reader's route (each chapter's branch is the choice that led to it), by number.
 * Null if any of them is not wholly written.
 */
export async function routeChapters(db: Db, storyId: string, state: StoryState, through: number): Promise<Map<number, string> | null> {
  const branches = ["", ...state.chosen.map((c) => c.action)];
  const rows = await db.selectFrom("story_chapter").select(["number", "branch", "paragraphs", "complete"]).where("story_id", "=", storyId).where("number", "<=", through).execute();
  const out = new Map<number, string>();
  for (let number = 1; number <= through; number++) {
    const row = rows.find((r) => r.number === number && r.branch === branches[number - 1]);
    if (!row?.complete) return null;
    out.set(number, plainChapter(row.paragraphs as string[]).text);
  }
  return out;
}

/**
 * Where a quote is, word for word, in the chapters given: its own chapter and the chapter it came from (`hint`, tried first).
 * The quote as it is found is returned, without the quotation marks a model may have put round it. Null when it is in none of
 * them, or is too short to show anything.
 */
export function locateQuote(chapters: Map<number, string>, quote: string, hint: number[] = []): { chapter: number; quote: string } | null {
  const exact = quote.trim();
  const clean = cleanQuote(quote);
  for (const number of [...hint, ...chapters.keys()]) {
    const text = chapters.get(number);
    if (!text) continue;
    for (const found of [exact, clean]) if (found.length >= QUOTE_MIN && text.includes(found)) return { chapter: number, quote: found };
  }
  return null;
}
