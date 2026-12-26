"use server";

// The live title's link to the story engine. A story id is a random UUID held only by the reader's browser: until
// accounts exist (S4), knowing it is what lets a reader read and choose.
import { after } from "next/server";
import { z } from "zod";
import { authorizeStoryOwner, currentViewer } from "@/src/auth/access";
import type { StoryGlance } from "@/lib/books";
import type { Kit } from "@/lib/kit";
import { storyKit } from "./first-kit";
import { mayGoOn, storyWorldGate } from "@/src/publishing/gates";
import { guestEditionStatus } from "@/src/publishing/guest-editions";
import { NOT_READY_FOR_STORY, WORLD_CLOSED } from "@/src/publishing/messages";
import { worldAccess, worldOpenToOthers } from "@/src/publishing/visibility";
import { whoNow } from "@/src/keys/reader";
import { StoryOperationRejected } from "@/src/story/state";
import { Terms } from "@/src/story/terms";
import { begin, choose, needsWriting, pausedBy, read, retryFailed, storyDb } from "@/src/story/service";
import type { StoryPosition } from "@/src/story/play";
import { storyGlance, storyView, type ReaderStory } from "@/src/story/view";
import { readingPlaces, type ReadingPlace } from "@/src/plates";
import { publicOrigin, sharedSample } from "@/src/story/share";
import type { ReadingMilestoneInput } from "@/src/story/milestones";
import type { WhoLine } from "@/src/story/whos-who";
import { storyStamp } from "@/src/story/store";
import { memoryArtLive } from "@/src/art/memory-draw";
import { readMemoryArtForReader, type ReaderMemoryPicture } from "@/src/art/memory-read";
import { later } from "@/src/work";
import { viewerDb } from "@/src/viewer/queries";
import { recordOwnedReadingMilestone } from "./record-milestone";
import { ADULT_LEAD_REFUSAL } from "@/src/story/age";
import { titleBySlug, titleStartPolicy } from "@/src/story/titles";
import { permittedTerms, TERMS_INCOMPLETE } from "../edition/terms";
import type { OpenTerms } from "@/lib/edition";
import type { ReadingExperienceV1 } from "@/lib/reading-experience";
import { pinnedExperience } from "@/src/story/experience";

const StoryId = z.uuid();
const Slug = z.string().max(100);
const ExpectedPosition = z.object({
  chapter: z.number().int().positive(),
  branch: z.string().max(60),
});

function recordMilestoneAfter(input: ReadingMilestoneInput) {
  try {
    after(async () => {
      await recordOwnedReadingMilestone(input).catch(() => false);
    });
  } catch {}
}

const BeginInput = z.object({
  /** The live title's slug. */
  slug: z.string().max(100),
  /** One per edition, made by the reader's browser: beginning again with it gives the same story. */
  beginKey: z.uuid(),
  ...Terms.shape,
});

const StoredTerms = Terms.pick({ tone: true, canon: true, narration: true, protagonistPronouns: true, protagonistAbout: true }).partial();

/** `edition`: the reader can change the terms that refused the begin on their edition. */
export type BeginResult = { storyId: string } | { busy: true } | { error: string; edition?: true };
export type LiveReaderStory = ReaderStory & {
  placePlates: Record<string, ReadingPlace>;
  experience: Pick<ReadingExperienceV1, "interlude" | "effect" | "interior"> | null;
  /** The reader's own chapter pictures that are ready now; none when the edition's interior is off or they cannot be read. */
  memoryArt: ReaderMemoryPicture[];
};

/** The edition's pinned interlude, effect and interior for the waiting page, and nothing of its kit or chapter selections; null where none valid is pinned. */
async function waitingExperience(storyId: string): Promise<LiveReaderStory["experience"]> {
  const pinned = await pinnedExperience(storyDb(), storyId);
  return pinned && pinned !== "damaged" ? { interlude: pinned.interlude, effect: pinned.effect, interior: pinned.interior } : null;
}

/** How long a read waits for the picture store before going on without pictures; a later read brings them. */
const PICTURE_WAIT_MS = 1_000;

async function readerMemoryArt(storyId: string, experience: LiveReaderStory["experience"]): Promise<ReaderMemoryPicture[]> {
  // Only a selected edition ever has pictures, so no other one pays for the read.
  if (experience?.interior !== "selected") return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, PICTURE_WAIT_MS, null);
  });
  try {
    return (await Promise.race([readMemoryArtForReader(storyDb(), storyId), late])) ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function withPlacePlates(storyId: string, view: ReaderStory): Promise<LiveReaderStory> {
  const paragraphs = [...view.chapters.flatMap((chapter) => chapter.paragraphs), ...(view.ending?.epilogue ?? [])];
  const plates = await readingPlaces(storyDb(), storyId, paragraphs.map((paragraph) => paragraph.text)).catch(() => null);
  let at = 0;
  const withPlaces = (items: typeof paragraphs) =>
    items.map((paragraph) => {
      const plate = plates?.placeIds[at] ?? null;
      at += 1;
      return plate ? { ...paragraph, plate } : paragraph;
    });
  const chapters = view.chapters.map((chapter) => ({ ...chapter, paragraphs: withPlaces(chapter.paragraphs) }));
  const ending = view.ending ? { ...view.ending, epilogue: withPlaces(view.ending.epilogue) } : null;
  const experience = await waitingExperience(storyId);
  return { ...view, chapters, ending, placePlates: plates?.places ?? {}, experience, memoryArt: await readerMemoryArt(storyId, experience) };
}

/** Starts the reader's story on a copy of a live title; the title stays on the shelf. */
export async function beginLiveStory(input: z.input<typeof BeginInput>, measure = true): Promise<BeginResult> {
  const parsed = BeginInput.safeParse(input);
  if (!parsed.success) return { error: TERMS_INCOMPLETE, edition: true };
  const begun = await begin(parsed.data.slug, {
    tone: parsed.data.tone,
    canon: parsed.data.canon,
    narration: parsed.data.narration,
    protagonistAbout: parsed.data.protagonistAbout,
    protagonistPronouns: parsed.data.protagonistPronouns,
    printedFor: parsed.data.printedFor,
  }, parsed.data.beginKey, await whoNow(storyDb(), { create: true }), await currentViewer());
  if (!begun.ok) {
    if (begun.reason === "busy") return { busy: true };
    if (begun.reason === "bad-terms") return { error: TERMS_INCOMPLETE, edition: true };
    if (begun.reason === "age") return { error: ADULT_LEAD_REFUSAL, edition: true };
    return { error: begun.reason === "not-ready" ? NOT_READY_FOR_STORY : "This title is not on the shelf." };
  }
  // A begin key used before the world was closed still gives its story, but nothing is written or planned for a closed world.
  if (await closed(begun.storyId)) return { error: WORLD_CLOSED };
  if (measure) recordMilestoneAfter({ storyId: begun.storyId, kind: "started", chapter: 0 });
  later({ kind: "begun", storyId: begun.storyId, worldId: begun.worldId });
  return { storyId: begun.storyId };
}

/**
 * The stored terms of an edition that this title still takes, for opening the book from its back cover (permittedTerms). Null when the
 * title is not open to this reader or the terms are malformed: the caller then keeps none.
 */
export async function permittedEditionTerms(slug: string, stored: unknown): Promise<OpenTerms | null> {
  const parsed = StoredTerms.safeParse(stored);
  if (!Slug.safeParse(slug).success || !parsed.success) return null;
  const viewer = await currentViewer();
  const title = await titleBySlug(storyDb(), slug, { readerId: viewer.readerId });
  if (!title || !worldAccess(viewer, title.world.gate)) return null;
  const policy = await titleStartPolicy(storyDb(), slug, { readerId: viewer.readerId });
  return policy ? permittedTerms(policy, parsed.data) : null;
}

/** The story's mark (storyStamp), for the page to ask whether there is anything new before it reads the story again. Null for no such story or a closed world: the read says which. */
export async function readLiveStamp(storyId: string): Promise<string | null> {
  if (!StoryId.safeParse(storyId).success || (await closed(storyId))) return null;
  return storyStamp(storyDb(), storyId);
}

/** The story as far as the reader has come. Starts any writing that should be under way and is not. */
export async function readLiveStory(storyId: string): Promise<LiveReaderStory | null | Closed> {
  if (!StoryId.safeParse(storyId).success) return null;
  if (await closed(storyId)) return { closed: true };
  const view = await read(storyId);
  // A story begun under the old rules is read as written and never continued.
  if (view && !view.closed) {
    const writing = await needsWriting(storyId);
    // Writing the budget holds back is said so to the reader, and started only once the budget allows it.
    if (writing || view.failed) {
      const blocked = await pausedBy(storyId, view);
      if (blocked) view.blocked = blocked;
      else if (writing) later({ kind: "write", storyId });
    }
  }
  // Once the story has ended, its frontispiece is drawn (once, under its cap, as a cover is) for the bound page to show.
  if (view?.ending && view.frontispiecePending) later({ kind: "frontispiece", storyId });
  // A part page's headpiece picture, where the kit asks for one: drawn once for the place, as the reader comes to the part.
  if (view?.headpiecePending) later({ kind: "headpieces", storyId });
  return view ? withPlacePlates(storyId, view) : null;
}

/**
 * The kit the story is read in: the one its world's log records as of the version the story pinned when it began (live for a
 * story with no pin), so a kit the author sets later never changes a book already begun. Null for no such story or a closed
 * world; waits no longer than the page's own read and falls back as it does.
 */
export async function readStoryKit(storyId: string): Promise<Kit | null> {
  if (!StoryId.safeParse(storyId).success || (await closed(storyId))) return null;
  return storyKit(storyDb(), storyId);
}

/**
 * What the world adds to each person the reader has met, for the journal's who's who (src/story/whos-who.ts): read through the
 * world as of the story's place in the book and the reader's own world as it stood when the story began. Only when asked, since
 * the poll has no need of it; none for no such story or a closed world.
 */
export async function readWhosWho(storyId: string): Promise<Record<string, WhoLine[]> | null> {
  if (!StoryId.safeParse(storyId).success || (await closed(storyId))) return null;
  return (await storyView(storyDb(), storyId, { world: true }))?.peopleWorld ?? {};
}

/**
 * Whether the signed-in reader owns this story, as the server checks it now (the check the reading milestones use). Answers with the
 * owner's own id, and null for anyone else, a missing story or no account, so it tells nobody anything they do not already hold.
 */
export async function readOwnership(storyId: string): Promise<{ viewer: string } | null> {
  if (!StoryId.safeParse(storyId).success) return null;
  const owner = await authorizeStoryOwner(storyId, viewerDb());
  return owner.ok ? { viewer: owner.reader.id } : null;
}

export type ShareState = { publicId: string | null; visibility: "private" | "unlisted" | "public"; worldOpen: boolean; takenDown: boolean; webReaders: boolean };

/**
 * Who can open the owner's edition now, for the share line under its ending: its public address (none until it is opened), its audience,
 * whether its world is open and whether it is taken down, and whether signed-out readers are allowed (G2's check). Null for anyone else.
 */
export async function readShare(storyId: string): Promise<ShareState | null> {
  if (!StoryId.safeParse(storyId).success) return null;
  const db = viewerDb();
  const owner = await authorizeStoryOwner(storyId, db);
  if (!owner.ok) return null;
  const offered = await guestEditionStatus(db, { storyId });
  return {
    publicId: owner.story.public_id,
    visibility: owner.story.visibility,
    worldOpen: worldOpenToOthers(owner.story.world),
    takenDown: owner.story.removed_at !== null,
    webReaders: offered?.allowed === true,
  };
}

/** The address a visitor with no account may sample this title at, or null when none may: the same check as its back cover. */
export async function readSampleLink(slug: string): Promise<string | null> {
  if (!Slug.safeParse(slug).success) return null;
  const origin = publicOrigin();
  const sample = origin ? await sharedSample(storyDb(), slug) : null;
  return origin && sample ? `${origin}/t/${sample.slug}` : null;
}

/** The story's progress as Your books shows it (storyGlance), read only: nothing is written or scheduled. Only the reading page keeps a story being written. */
export async function readLiveProgress(storyId: string): Promise<StoryGlance | null | Closed> {
  if (!StoryId.safeParse(storyId).success) return null;
  if (await closed(storyId)) return { closed: true };
  return storyGlance(storyDb(), storyId);
}

export type ChooseResult = { story: LiveReaderStory } | { error: string };

export type Closed = { closed: true };

/** A story whose world its author has closed (or an admin took down) is not read, chosen in or written on, except by the world's owner and admins. */
async function closed(storyId: string): Promise<boolean> {
  const world = await storyWorldGate(storyDb(), storyId);
  return world !== null && !(await mayGoOn(world));
}

/** The reader's choice. The chapter it leads to has usually been written already. */
export async function chooseLive(
  storyId: string,
  action: string,
  expectedPosition: StoryPosition,
  measure = true,
): Promise<ChooseResult> {
  if (!StoryId.safeParse(storyId).success || typeof action !== "string" || action.length > 60) return { error: "No such story." };
  const expected = ExpectedPosition.safeParse(expectedPosition);
  if (!expected.success) return { error: "This page is out of date. Reload this page to go on." };
  if (await closed(storyId)) return { error: WORLD_CLOSED };
  try {
    const story = await choose(storyId, action, (await whoNow(storyDb())).keyOwner, expected.data);
    if (!story) return { error: "No such story." };
    const chapter = story.chapters.find((part) => part.chosen?.id === action)?.number;
    if (measure && chapter !== undefined) recordMilestoneAfter({ storyId, kind: "chosen", chapter });
    later({ kind: "write", storyId });
    if (chapter !== undefined && memoryArtLive()) {
      const pinned = await pinnedExperience(storyDb(), storyId);
      if (pinned && pinned !== "damaged" && pinned.interior === "selected" && pinned.chapters.includes(chapter)) later({ kind: "memory", storyId, chapter });
    }
    return { story: await withPlacePlates(storyId, story) };
  } catch (e) {
    if (e instanceof StoryOperationRejected) return { error: "That choice can’t be made now." };
    throw e;
  }
}

/** Writes a failed chapter again, after what was already written. False when the story may not retry now. */
export async function retryLiveChapter(storyId: string): Promise<boolean> {
  if (!StoryId.safeParse(storyId).success || (await closed(storyId))) return false;
  const cleared = await retryFailed(storyId);
  if (cleared) later({ kind: "write", storyId });
  return cleared;
}
