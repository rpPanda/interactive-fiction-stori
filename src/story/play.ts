// Playing a story: start it, make choices, and keep the writing ahead of the reader. Every chapter that can follow
// an offered choice is planned (brief and title) when the choice is offered, and written once the chapter before it
// is written, so the next chapter is usually ready by the time the reader has chosen.
import type { Db } from "@/src/db";
import { briefFor } from "./director";
import type { StoryPlan } from "./plan";
import { takeAction, type Settings, type StoryState } from "./state";
import { appendStoryOperations, createStory, loadStory } from "./store";
import { titleChapter, wordChoices } from "./telling/choices";
import { writeChapter } from "./telling/write";

async function planChapter(db: Db, storyId: string, number: number, branch: string, state: StoryState, title: string) {
  await db
    .insertInto("story_chapter")
    .values({ story_id: storyId, number, branch, brief: JSON.stringify(briefFor(state)), title })
    .onConflict((oc) => oc.columns(["story_id", "number", "branch"]).doNothing())
    .execute();
}

/** Offers the choices after the current chapter and plans the chapter behind each. Nothing to do once the story has ended. */
async function offerNext(db: Db, storyId: string, state: StoryState): Promise<StoryState> {
  if (state.ending) return state;
  const { choices } = await wordChoices(db, state, `story/${storyId}/choices/${state.chapter}`);
  const offered = await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: state.chapter, choices }], "director");
  for (const c of choices) await planChapter(db, storyId, offered.chapter + 1, c.action, takeAction(offered, c.action), c.title);
  return offered;
}

/** Starts a story: the plan must already have passed validatePlan (story.start checks it again). */
export async function startStory(db: Db, worldId: string, plan: StoryPlan, settings: Settings): Promise<string> {
  const storyId = await createStory(db, worldId, { kind: "story.start", plan, settings }, "reader");
  const state = await loadStory(db, storyId);
  const { title } = await titleChapter(db, briefFor(state), `story/${storyId}/title/1`);
  await planChapter(db, storyId, 1, "", state, title);
  await offerNext(db, storyId, state);
  return storyId;
}

/** The reader's choice after the current chapter. The choices after the next chapter are offered and planned at once. */
export async function makeChoice(db: Db, storyId: string, action: string): Promise<StoryState> {
  const before = await loadStory(db, storyId);
  const after = await appendStoryOperations(db, storyId, [{ kind: "choice.make", after: before.chapter, action }], "reader");
  return offerNext(db, storyId, after);
}

/**
 * Writes what the reader needs next: the current chapter, then every chapter that could follow it. Safe to call
 * again at any time (after a restart, from a second tab): chapters already written or being written are left alone.
 */
export async function keepWriting(db: Db, storyId: string): Promise<void> {
  const state = await loadStory(db, storyId);
  const branch = state.chosen.at(-1)?.action ?? "";
  const current = { storyId, number: state.chapter, branch };
  await writeChapter(db, current);
  // Another writer may hold the current chapter; the chapters after it need its text, so wait for it.
  if (!(await waitForChapter(db, current))) return;
  const offered = state.offered[state.chapter] ?? [];
  await Promise.all(offered.map((c) => writeChapter(db, { storyId, number: state.chapter + 1, branch: c.action })));
}

const POLL_MS = 2_000;
const WAIT_MS = 4 * 60_000;

/** Waits until a chapter is complete. False if it failed or did not finish in time. */
async function waitForChapter(db: Db, k: { storyId: string; number: number; branch: string }): Promise<boolean> {
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const row = await db
      .selectFrom("story_chapter")
      .select(["complete", "error"])
      .where("story_id", "=", k.storyId)
      .where("number", "=", k.number)
      .where("branch", "=", k.branch)
      .executeTakeFirst();
    if (!row || row.error) return false;
    if (row.complete) return true;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return false;
}
