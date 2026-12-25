"use server";
// An author's own stories: asked for from a premise, planned and written in the background, and put on the shelf only when the
// author publishes them. Every action is a public POST endpoint: each checks the editing switch and the author's access to the
// world (authorizeWorld), and reads only the candidates of that world, so a stray id finds nothing.

import { refresh } from "next/cache";
import { z } from "zod";
import type { ReadingExperienceIssue } from "@/lib/reading-experience";
import { authorizeWorld, currentViewer } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { whoBuilds } from "@/src/keys/reader";
import { asOwner } from "@/src/keys/run";
import { drawPlatesForAuthorCandidate } from "@/src/plates/draw";
import { plateForAuthorCandidate } from "@/src/plates";
import { AUTHOR_PREMISE_MAX, authorExperience, authorStoryStatus, publishCandidate, requestAuthorStory, saveAuthorExperience, type AuthorExperienceView, type AuthorStoryStatus } from "@/src/story/author-story";
import { viewerDb } from "@/src/viewer/queries";
import { assertEditing, EditingOff } from "@/src/world/edits";
import { later } from "@/src/work";

export type AuthorStoryResult = { ok: true; id: string } | { ok: false; error: string } | null;
export type ExperienceResult = { ok: true; revision: number } | { ok: false; error: string; errors?: ReadingExperienceIssue[] } | null;

const STALE_EXPERIENCE = "This story changed. Reload the saved version before publishing.";
const Revision = z.string().regex(/^\d{1,9}$/).transform(Number);

const REQUEST_REFUSED = {
  premise: `Give the premise as one line of plain text, up to ${AUTHOR_PREMISE_MAX} letters.`,
  choice: "Choose a genre this world offers, and a tone from the list.",
  "not-ready": "This world is not ready for a story.",
  busy: "Another story of yours in this world is still being made.",
} as const;

const PUBLISH_REFUSED = {
  missing: "That story is not one of this world's.",
  "not-ready": "This story is not ready for the shelf yet. Wait for it to finish, or ask again if it failed.",
  "world-closed": "This world is not open to new stories. Check its Ready page before publishing this story.",
  rights: "The rights to this world's books are not confirmed. Confirm them under “Who can read it” before publishing this story.",
  stale: "The world changed since this story was asked for. Ask again.",
  published: "This story is already on the shelf.",
  "cover-missing": "The reviewed cover is no longer available. Choose type-only; a replacement will not be drawn.",
  "cover-conflict": "That cover cannot be attached to this title. Publish without it.",
  "draw-in-progress": "A cover draw is in progress. Wait for it to finish, then choose whether to publish with or without its image.",
  "experience-stale": STALE_EXPERIENCE,
  "experience-invalid": "The saved reading experience no longer checks, so this story cannot be published. Save it again.",
  "experience-unavailable": "Selected chapter illustrations are unavailable right now. Choose another picture mode and save it again before publishing.",
} as const;

const EXPERIENCE_REFUSED = {
  missing: "That story is not one of this world's.",
  "not-ready": "This story is not ready for the shelf, so its reading experience cannot be changed yet.",
  "world-closed": "This world is not open to new stories, so its reading experience cannot be changed now.",
  published: "This story is already on the shelf, so its reading experience cannot change.",
  "world-changed": "The world changed since this story was asked for. Ask again.",
  rights: "The rights to this world's books are not confirmed, so this story cannot change yet. Confirm them under “Who can read it”.",
  stale: STALE_EXPERIENCE,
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
    // Left out, the revision is 0: publishing then refuses if a saved draft exists, so no draft is published in place of another.
    const experienceRevision = form.get("experienceRevision") === null ? 0 : Revision.parse(form.get("experienceRevision"));
    const done = await publishCandidate(viewerDb(), worldId, id, coverChoice === "include", experienceRevision);
    if (!done.ok) return { ok: false, error: PUBLISH_REFUSED[done.reason] };
    refresh();
    return { ok: true, id };
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
}

/** Saves the author's reading experience for one candidate of the world, at the revision the author last loaded. */
export async function saveAuthorExperienceAction(_: ExperienceResult, form: FormData): Promise<ExperienceResult> {
  try {
    assertEditing();
    const worldId = z.uuid().parse(form.get("worldId"));
    const id = z.uuid().parse(form.get("storyId"));
    const expectedRevision = Revision.parse(form.get("expectedRevision"));
    const allowed = await authorizeWorld(worldId, "edit");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    const done = await saveAuthorExperience(viewerDb(), worldId, id, expectedRevision, sentJson(form.get("experience")));
    if (!done.ok) {
      return done.reason === "invalid" ? { ok: false, error: "Some settings need changing. Fix the fields marked below, then save again.", errors: done.errors } : { ok: false, error: EXPERIENCE_REFUSED[done.reason] };
    }
    refresh();
    return { ok: true, revision: done.revision };
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
}

/** What an author may see of one candidate's reading experience: null for anyone else, and for a story not of this world. */
export async function authorExperienceAction(worldId: string, id: string): Promise<AuthorExperienceView | null> {
  const parsed = z.object({ worldId: z.uuid(), id: z.uuid() }).safeParse({ worldId, id });
  if (!parsed.success) return null;
  const allowed = await authorizeWorld(parsed.data.worldId, "edit");
  if (!allowed.ok) return null;
  return authorExperience(viewerDb(), parsed.data.worldId, parsed.data.id);
}

/** The experience the form sent, as JSON; what is not JSON is null, which the checks refuse. */
function sentJson(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}
