// The reader's world after a story (plan/book-engine/f-per-reader-world.md): what the story's text did to the world, chronicled
// at part boundaries and the end; the characters' reflection when another story begins; the next story the world suggests.
import type { Db } from "@/src/db";
import { loadStory } from "@/src/story/store";
import { StoryClosed, type StoryState } from "@/src/story/state";
import { getReaderWorld } from "@/src/world/reader-world";
import { boundaryOf, chronicleStory } from "./chronicle";
import { reflectOnBegin } from "./reflect";
import { suggestNextRead } from "./next-read";

export { boundaryOf, chronicleStory, CHRONICLER_STAGE, CHRONICLER_VERSION, CHRONICLER_CAPS, type ChronicleResult } from "./chronicle";
export { reflectOnBegin, REFLECT_CAPS } from "./reflect";
export { suggestNextRead, NEXT_CAPS } from "./next-read";

/** Whether the reader's world has something to do for a story that no one has done: a reflection on its beginning, or a part or an ending to chronicle. `known` is the story's state, for a caller that has it. */
export async function worldWorkDue(db: Db, storyId: string, known?: StoryState): Promise<boolean> {
  const row = await db.selectFrom("story").select(["reader_world_id", "chronicled_through", "reflected_at"]).where("id", "=", storyId).executeTakeFirst();
  if (!row?.reader_world_id) return false;
  // A story whose reader's world has been started fresh writes to it no more, and the work it left undone is not waited for.
  if ((await getReaderWorld(db, row.reader_world_id))?.endedAt) return false;
  if (!row.reflected_at) return true;
  const state =
    known ??
    (await loadStory(db, storyId).catch((e: unknown) => {
      if (e instanceof StoryClosed) return null;
      throw e;
    }));
  if (!state) return false;
  const through = boundaryOf(state);
  if (through <= row.chronicled_through) return false;
  for (let n = row.chronicled_through + 1; n <= through; n++) if (!state.recorded.includes(n)) return false;
  return true;
}

/**
 * What the reader's world does for a story after its chapters are written: the characters reflect once as it begins, then
 * whatever part or ending has been finished is chronicled, and, once the story has ended, the world looks for what to read next.
 * Each step is safe to run again; a failure of one leaves the others.
 */
export async function tendWorld(db: Db, storyId: string): Promise<void> {
  await reflectOnBegin(db, storyId);
  const chronicled = await chronicleStory(db, storyId);
  if (chronicled.status === "done" && chronicled.ended) await suggestNextRead(db, storyId);
}
