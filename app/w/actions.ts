"use server";

// The world page's link to the story engine: ask for a title planned for this reader alone, and see how it is going.
import { z } from "zod";
import { plateFor, type Plate } from "@/src/plates";
import { askedTitle } from "@/src/story/ask";
import { askForAnother as ask, storyDb } from "@/src/story/service";
import { worldBySlug } from "@/src/story/titles";
import type { AskStatus } from "@/src/story/ask";
import type { Title } from "@/src/story/titles";
import { later } from "@/src/work";

const AskKey = z.uuid();

export type AskResult = { status: AskStatus; title?: Title; picture?: Plate | null; startedAt: Date } | { busy: true } | { error: string };

/**
 * Asks for a title in a world, by its slug or id; one key per request, made by the reader's browser, so asking again
 * with it is the same request. A request may ask for a story that begins after the book ends. Planning runs after the response and takes a few minutes.
 */
export async function askForAnother(worldSlugOrId: string, askKey: string, canon?: "after"): Promise<AskResult> {
  if (!AskKey.safeParse(askKey).success || typeof worldSlugOrId !== "string" || worldSlugOrId.length > 120 || (canon !== undefined && canon !== "after")) return { error: "That request is not valid." };
  const db = storyDb();
  const worldId = z.uuid().safeParse(worldSlugOrId).success ? worldSlugOrId : (await worldBySlug(db, worldSlugOrId))?.id;
  if (!worldId) return { error: "This world is not ready for a story yet." };
  const asked = await ask(worldId, askKey, canon ? { canon } : {});
  if (!asked.ok) return asked.reason === "busy" ? { busy: true } : { error: "This world is not ready for a story yet." };
  later({ kind: "ask", askKey });
  return (await askedStatus(askKey)) ?? { error: "That request is not valid." };
}

/** How a request stands. A request still waiting, in a server that restarted since, is planned again. */
export async function askedStatus(askKey: string): Promise<Exclude<AskResult, { busy: true }> | null> {
  if (!AskKey.safeParse(askKey).success) return null;
  const db = storyDb();
  const asked = await askedTitle(db, askKey);
  if (asked?.status === "planning") later({ kind: "ask", askKey });
  // A planned title comes with its drawn cover, when it has one.
  return asked?.title ? { ...asked, picture: await plateFor(db, asked.title) } : asked;
}
