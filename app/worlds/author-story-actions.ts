"use server";
// An author's own stories: asked for from a premise, planned and written in the background, and put on the shelf only when the
// author publishes them. Every action is a public POST endpoint: each checks the editing switch and the author's access to the
// world (authorizeWorld), and reads only the candidates of that world, so a stray id finds nothing.

import { refresh } from "next/cache";
import { z } from "zod";
import { authorizeWorld, currentViewer } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { whoBuilds } from "@/src/keys/reader";
import { asOwner } from "@/src/keys/run";
import { drawPlatesForAuthorCandidate } from "@/src/plates/draw";
import { plateForAuthorCandidate } from "@/src/plates";
import { AUTHOR_PREMISE_MAX, authorStoryStatus, publishCandidate, requestAuthorStory, type AuthorStoryStatus } from "@/src/story/author-story";
import { viewerDb } from "@/src/viewer/queries";
import { assertEditing, EditingOff } from "@/src/world/edits";
import { later } from "@/src/work";

export type AuthorStoryResult = { ok: true; id: string } | { ok: false; error: string } | null;

const REQUEST_REFUSED = {
  premise: `Give the premise as one line of plain text, up to ${AUTHOR_PREMISE_MAX} letters.`,
  choice: "Choose a genre this world offers, and a tone from the list.",
  "not-ready": "This world is not ready for a story.",
  busy: "Another story of yours in this world is still being made.",
} as const;

const PUBLISH_REFUSED = {
  missing: "That story is not one of this world's.",
  "not-ready": "This story is not ready for the shelf yet. Wait for it to finish, or ask again if it failed.",
  stale: "The world changed since this story was asked for. Ask again.",
  published: "This story is already on the shelf.",
  "cover-missing": "The reviewed cover is no longer available. Choose type-only; a replacement will not be drawn.",
  "cover-conflict": "That cover cannot be attached to this title. Publish without it.",
  "draw-in-progress": "A cover draw is in progress. Wait for it to finish, then choose whether to publish with or without its image.",
} as const;

/** Asks for a story from the author's premise. The same key is the same request, so a repeated post is not a second story. */
export async function requestAuthorStoryAction(_: AuthorStoryResult, form: FormData): Promise<AuthorStoryResult> {
  try {
    assertEditing();
    const worldId = z.uuid().parse(form.get("worldId"));
    const requestKey = z.uuid().parse(form.get("requestKey"));
    const allowed = await authorizeWorld(worldId, "spend");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    const reader = await currentReader();
    if (!reader || reader.kind !== "user") return { ok: false, error: "Sign in to ask for a story." };
    const choice = { genre: String(form.get("genre") ?? "") || undefined, tone: String(form.get("tone") ?? "") || undefined };
    const made = await requestAuthorStory(viewerDb(), worldId, reader.id, requestKey, String(form.get("premise") ?? ""), choice, await currentViewer());
    if (!made.ok) return { ok: false, error: REQUEST_REFUSED[made.reason] };
    // Sent again on a repeat: a send that failed is picked up, and a candidate held by a run or finished does nothing.
    later({ kind: "author", authorStoryId: made.id });
    return { ok: true, id: made.id };
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
}

/** Where one of the world's author's stories stands. Null for the wrong author, the wrong world or no such story. */
export async function authorStoryStatusAction(worldId: string, id: string): Promise<AuthorStoryStatus | null> {
  const parsed = z.object({ worldId: z.uuid(), id: z.uuid() }).safeParse({ worldId, id });
  if (!parsed.success) return null;
  const allowed = await authorizeWorld(parsed.data.worldId, "edit");
  if (!allowed.ok) return null;
  return authorStoryStatus(viewerDb(), parsed.data.worldId, parsed.data.id);
}

/** Draws one candidate cover through the ordinary image budget and the author's key scope. */
export async function drawAuthorStoryCoverAction(_: AuthorStoryResult, form: FormData): Promise<AuthorStoryResult> {
  try {
    assertEditing();
    const worldId = z.uuid().parse(form.get("worldId"));
    const id = z.uuid().parse(form.get("storyId"));
    const allowed = await authorizeWorld(worldId, "spend");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    const reader = await currentReader();
    if (!reader || reader.kind !== "user") return { ok: false, error: "Sign in to draw a cover." };
    const db = viewerDb();
    const who = await whoBuilds(db);
    const report = await asOwner(db, who.keyOwner, () => drawPlatesForAuthorCandidate(db, worldId, id), who.readerId);
    if (report.stoppedBy === "changed") return { ok: false, error: "This story was published before the cover draw could start. No image was generated." };
    if (report.stoppedBy === "cap") return { ok: false, error: "The image budget is exhausted. You can still publish the story without a picture." };
    if (report.failed.length || !(await plateForAuthorCandidate(db, worldId, id))) {
      return { ok: false, error: "No cover was made. You can still publish the story as type-only." };
    }
    refresh();
    return { ok: true, id };
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    return { ok: false, error: "The cover could not be drawn. It has not been approved." };
  }
}

/** Puts a written story on the shelf, as the author chooses: a title any reader can begin from then on. */
export async function publishAuthorStoryAction(_: AuthorStoryResult, form: FormData): Promise<AuthorStoryResult> {
  try {
    assertEditing();
    const worldId = z.uuid().parse(form.get("worldId"));
    const id = z.uuid().parse(form.get("storyId"));
    const allowed = await authorizeWorld(worldId, "edit");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    const coverChoice = form.get("coverChoice");
    if (coverChoice !== "include" && coverChoice !== "without") return { ok: false, error: "Choose whether to publish the cover image or publish type-only." };
    const done = await publishCandidate(viewerDb(), worldId, id, coverChoice === "include");
    if (!done.ok) return { ok: false, error: PUBLISH_REFUSED[done.reason] };
    refresh();
    return { ok: true, id };
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
}
