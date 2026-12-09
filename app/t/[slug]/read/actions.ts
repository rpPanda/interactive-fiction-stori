"use server";

// The live title's link to the story engine. A story id is a random UUID held only by the reader's browser: until
// accounts exist (S4), knowing it is what lets a reader read and choose.
import { after } from "next/server";
import { z } from "zod";
import { whoNow } from "@/src/keys/reader";
import { StoryOperationRejected } from "@/src/story/state";
import { Terms } from "@/src/story/terms";
import { begin, choose, needsWriting, read, refillPool, retryFailed, storyDb, writeOn } from "@/src/story/service";
import type { ReaderStory } from "@/src/story/view";

const StoryId = z.uuid();

const BeginInput = z.object({
  /** The live title's slug. */
  slug: z.string().max(100),
  /** One per edition, made by the reader's browser: beginning again with it gives the same story. */
  beginKey: z.uuid(),
  ...Terms.shape,
});

export type BeginResult = { storyId: string } | { busy: true } | { error: string };

/** Starts the reader's story on a copy of a live title; the title stays on the shelf. */
export async function beginLiveStory(input: z.input<typeof BeginInput>): Promise<BeginResult> {
  const parsed = BeginInput.safeParse(input);
  if (!parsed.success) return { error: "The edition’s terms are incomplete." };
  const begun = await begin(parsed.data.slug, { tone: parsed.data.tone, canon: parsed.data.canon, printedFor: parsed.data.printedFor }, parsed.data.beginKey, await whoNow(storyDb()));
  if (!begun.ok) {
    if (begun.reason === "busy") return { busy: true };
    if (begun.reason === "bad-terms") return { error: "The edition’s terms are incomplete." };
    return { error: begun.reason === "not-ready" ? "This world is not ready for a story yet." : "This title is not on the shelf." };
  }
  after(async () => {
    await writeOn(begun.storyId);
    await refillPool(begun.worldId);
  });
  return { storyId: begun.storyId };
}

/** The story as far as the reader has come. Starts any writing that should be under way and is not. */
export async function readLiveStory(storyId: string): Promise<ReaderStory | null> {
  if (!StoryId.safeParse(storyId).success) return null;
  const view = await read(storyId);
  // A story begun under the old rules is read as written and never continued.
  if (view && !view.closed && (await needsWriting(storyId))) after(() => writeOn(storyId));
  return view;
}

/** The story as far as the reader has come, read only: nothing is written or scheduled. Your books uses this; only the reading page keeps a story being written. */
export async function readLiveProgress(storyId: string): Promise<ReaderStory | null> {
  if (!StoryId.safeParse(storyId).success) return null;
  return read(storyId);
}

export type ChooseResult = { story: ReaderStory } | { error: string };

/** The reader's choice. The chapter it leads to has usually been written already. */
export async function chooseLive(storyId: string, action: string): Promise<ChooseResult> {
  if (!StoryId.safeParse(storyId).success || typeof action !== "string" || action.length > 60) return { error: "No such story." };
  try {
    const story = await choose(storyId, action, (await whoNow(storyDb())).keyOwner);
    if (!story) return { error: "No such story." };
    after(() => writeOn(storyId));
    return { story };
  } catch (e) {
    if (e instanceof StoryOperationRejected) return { error: "That choice can’t be made now." };
    throw e;
  }
}

/** Writes a failed chapter again, after what was already written. False when the story may not retry now. */
export async function retryLiveChapter(storyId: string): Promise<boolean> {
  if (!StoryId.safeParse(storyId).success) return false;
  const cleared = await retryFailed(storyId);
  if (cleared) after(() => writeOn(storyId));
  return cleared;
}
