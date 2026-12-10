"use server";

// "Your world": bringing the reader's own layer onto the world's new edition, and starting it again. Both act on the reader
// who is signed in or the anonymous reader of this browser, on the world a slug names, and on nothing else.
import { revalidatePath } from "next/cache";
import { currentViewer } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { worldAccess } from "@/src/publishing/visibility";
import { storyDb } from "@/src/story/service";
import { worldBySlug } from "@/src/story/titles";
import { currentReaderWorld, rebaseReaderWorld, startFresh } from "@/src/world/reader-world";

async function mine(slug: string) {
  if (typeof slug !== "string" || slug.length > 120) return null;
  const reader = await currentReader();
  const db = storyDb();
  const world = reader ? await worldBySlug(db, slug) : null;
  if (!reader || !world || !worldAccess(await currentViewer(), world.gate)) return null;
  return { db, reader, worldId: world.id };
}

/** "Update to the new edition": the reader's changes replayed onto the edition new stories read; those that no longer fit are dropped and listed on the page. */
export async function updateToNewEdition(slug: string): Promise<void> {
  const own = await mine(slug);
  const rw = own ? await currentReaderWorld(own.db, own.reader.id, own.worldId) : null;
  if (own && rw) await rebaseReaderWorld(own.db, rw.id);
  revalidatePath(`/w/${slug}/yours`);
}

/** "Start fresh": the reader's world ended, an empty one begun on the current edition. */
export async function startOver(slug: string): Promise<void> {
  const own = await mine(slug);
  if (own) await startFresh(own.db, own.reader.id, own.worldId);
  revalidatePath(`/w/${slug}/yours`);
}
