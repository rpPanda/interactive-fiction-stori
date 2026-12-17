"use server";
// Sharing a reader's story, reporting one and taking one down (docs/journeys/publishing.md). Every action is a public POST
// endpoint: each parses its input, then asks src/auth/access.ts whether this reader may, and does the work in src/publishing/stories.ts.

import { refresh } from "next/cache";
import { z } from "zod";
import { authorizeRestore, authorizeStoryOwner, authorizeTakeDown, readableStory } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { reportStory, restoreStory, setGuestEditionAccess as saveGuestEditionAccess, setStoryVisibility, takeDownStory } from "@/src/publishing/stories";
import { PUBLIC_ID, REPORT_NOTE_MAX, REPORT_REASONS } from "@/src/publishing/visibility";
import { viewerDb } from "@/src/viewer/queries";

export type EditionResult = { ok: true; publicId?: string | null } | { ok: false; error: string };

const SIGN_IN = "Sign in to report it.";
const CHOICES = "That is not one of the choices.";

/** Who may open a story: only you (private), anyone with the link (unlisted) or everyone (public). Its owner's alone. */
export async function shareEdition(storyId: string, visibility: string): Promise<EditionResult> {
  const input = z.object({ storyId: z.uuid(), visibility: z.enum(["private", "unlisted", "public"]) }).safeParse({ storyId, visibility });
  if (!input.success) return { ok: false, error: CHOICES };
  const db = viewerDb();
  const own = await authorizeStoryOwner(input.data.storyId, db);
  if (!own.ok) return { ok: false, error: own.message };
  const done = await setStoryVisibility(db, own.story, input.data.visibility);
  if (done.ok) refresh();
  return done.ok ? { ok: true, publicId: done.publicId } : done;
}

/** The owner's separate consent for a signed-out reader, after reviewing the exact edition shown on the page. */
export async function setGuestEditionAccess(storyId: string, allow: boolean, reviewed: boolean): Promise<EditionResult> {
  const input = z.object({ storyId: z.uuid(), allow: z.boolean(), reviewed: z.boolean() }).safeParse({ storyId, allow, reviewed });
  if (!input.success) return { ok: false, error: CHOICES };
  if (input.data.allow && !input.data.reviewed) return { ok: false, error: "Review the edition and confirm before offering it." };
  const db = viewerDb();
  const own = await authorizeStoryOwner(input.data.storyId, db);
  if (!own.ok) return { ok: false, error: own.message };
  const done = await saveGuestEditionAccess(db, input.data.storyId, own.reader.id, input.data.allow);
  if (done.ok) refresh();
  return done.ok ? { ok: true } : done;
}

/** A report of an edition someone shared: a reason from the list and a note. A signed-in reader who can open it and does not own it; one open report each. */
export async function reportEdition(address: string, reason: string, note: string): Promise<EditionResult> {
  const input = z
    .object({ address: z.string().regex(PUBLIC_ID), reason: z.enum(REPORT_REASONS), note: z.string().trim().max(REPORT_NOTE_MAX) })
    .safeParse({ address, reason, note });
  if (!input.success) return { ok: false, error: input.error.issues.some((i) => i.path[0] === "note") ? `Keep the note under ${REPORT_NOTE_MAX} letters.` : CHOICES };
  const reader = await currentReader();
  if (reader?.kind !== "user") return { ok: false, error: SIGN_IN };
  const db = viewerDb();
  const found = await readableStory(input.data.address, db);
  if (!found.ok || found.access === "owner") return { ok: false, error: found.ok ? "It is your own edition." : found.message };
  const done = await reportStory(db, reader.id, found.story, input.data.reason, input.data.note || null);
  return done.ok ? { ok: true } : done;
}

/**
 * Takes an edition down, named by its address (the id in /e/<id>, never the story's own id): the superadmin's for any, the author's for
 * one set in their world that is shared. Closed to everyone but its owner, until the superadmin restores it.
 */
export async function takeDownEdition(address: string): Promise<EditionResult> {
  const db = viewerDb();
  const found = await authorizeTakeDown(address, db);
  if (!found.ok) return { ok: false, error: found.message };
  const done = await takeDownStory(db, found.story, found.reader.id);
  if (done.ok) refresh();
  return done.ok ? { ok: true } : done;
}

/** Brings a taken-down edition back, named by its address. The superadmin's alone. */
export async function restoreEdition(address: string): Promise<EditionResult> {
  const db = viewerDb();
  const found = await authorizeRestore(address, db);
  if (!found.ok) return { ok: false, error: found.message };
  const done = await restoreStory(db, found.story.id);
  if (done.ok) refresh();
  return done.ok ? { ok: true } : done;
}
