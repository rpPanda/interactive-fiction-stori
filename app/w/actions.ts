"use server";

// The world page's link to the story engine: ask for a title planned for this reader alone, and see how it is going.
import { after } from "next/server";
import { z } from "zod";
import { whoNow } from "@/src/keys/reader";
import { plateFor, type Plate } from "@/src/plates";
import { drawPlatesForTitle } from "@/src/plates/draw";
import { askedTitle } from "@/src/story/ask";
import { askForAnother as ask, planAsked, storyDb } from "@/src/story/service";
import { worldBySlug } from "@/src/story/titles";
import type { AskStatus } from "@/src/story/ask";
import type { Title } from "@/src/story/titles";

const AskKey = z.uuid();

export type AskResult = { status: AskStatus; title?: Title; picture?: Plate | null; startedAt: Date } | { busy: true } | { error: string };

/**
 * Asks for a title in a world, by its slug or id; one key per request, made by the reader's browser, so asking again
 * with it is the same request. Planning runs after the response and takes a few minutes.
 */
export async function askForAnother(worldSlugOrId: string, askKey: string): Promise<AskResult> {
  if (!AskKey.safeParse(askKey).success || typeof worldSlugOrId !== "string" || worldSlugOrId.length > 120) return { error: "That request is not valid." };
  const db = storyDb();
  const worldId = z.uuid().safeParse(worldSlugOrId).success ? worldSlugOrId : (await worldBySlug(db, worldSlugOrId))?.id;
  if (!worldId) return { error: "This world is not ready for a story yet." };
  const asked = await ask(worldId, askKey, await whoNow(db));
  if (!asked.ok) return asked.reason === "busy" ? { busy: true } : { error: "This world is not ready for a story yet." };
  after(() => plan(askKey));
  return (await askedStatus(askKey)) ?? { error: "That request is not valid." };
}

/** How a request stands. A request still waiting, in a server that restarted since, is planned again. */
export async function askedStatus(askKey: string): Promise<Exclude<AskResult, { busy: true }> | null> {
  if (!AskKey.safeParse(askKey).success) return null;
  const db = storyDb();
  const asked = await askedTitle(db, askKey);
  if (asked?.status === "planning") after(() => plan(askKey));
  // A planned title comes with its drawn cover, when it has one.
  return asked?.title ? { ...asked, picture: await plateFor(db, asked.title) } : asked;
}

/** Plans a waiting request; once it is a title, draws its cover picture (capped, and a no-op for a place already drawn). */
async function plan(askKey: string) {
  await planAsked(askKey);
  const asked = await askedTitle(storyDb(), askKey);
  if (asked?.status === "ready" && asked.title) await drawPlatesForTitle(storyDb(), asked.title.slug).catch((e: unknown) => console.error(`cover picture for ${asked.title!.slug} failed`, e));
}
