"use server";

// The live title's link to the story engine. A story id is a random UUID held only by the reader's browser: until
// accounts exist (S4), knowing it is what lets a reader read and choose.
import { after } from "next/server";
import { z } from "zod";
import { getTitle, TONES } from "@/lib/catalogue";
import { StoryOperationRejected } from "@/src/story/state";
import { begin, choose, needsWriting, read, refillPool, writeOn } from "@/src/story/service";
import type { ReaderStory } from "@/src/story/view";

const StoryId = z.uuid();

const BeginInput = z.object({
  slug: z.string().max(100),
  name: z.string().trim().min(1).max(80),
  about: z.string().trim().max(300),
  tone: z.enum(TONES as [string, ...string[]]),
});

export type BeginResult = { storyId: string } | { waiting: true } | { error: string };

/** Starts the reader's story on a plan made ahead. While no plan is ready, says so and starts one being made. */
export async function beginLiveStory(input: z.input<typeof BeginInput>): Promise<BeginResult> {
  const parsed = BeginInput.safeParse(input);
  if (!parsed.success) return { error: "The edition’s terms are incomplete." };
  const live = getTitle(parsed.data.slug)?.live;
  if (!live) return { error: "This title is not written live." };
  const { name, about, tone } = parsed.data;
  const begun = await begin(live.world, { protagonist: { name, about }, tone, person: "third" });
  if (!begun.ok) {
    if (begun.worldId) after(() => refillPool(begun.worldId!));
    return begun.reason === "no-plan" ? { waiting: true } : { error: "This world is not built yet." };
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
  if (view && (await needsWriting(storyId))) after(() => writeOn(storyId));
  return view;
}

export type ChooseResult = { story: ReaderStory } | { error: string };

/** The reader's choice. The chapter it leads to has usually been written already. */
export async function chooseLive(storyId: string, action: string): Promise<ChooseResult> {
  if (!StoryId.safeParse(storyId).success || typeof action !== "string" || action.length > 60) return { error: "No such story." };
  try {
    const story = await choose(storyId, action);
    if (!story) return { error: "No such story." };
    after(() => writeOn(storyId));
    return { story };
  } catch (e) {
    if (e instanceof StoryOperationRejected) return { error: "That choice can’t be made now." };
    throw e;
  }
}
