"use server";

// The world page's link to the story engine: ask for a title planned for this reader alone, and see how it is going.
import { z } from "zod";
import { currentViewer } from "@/src/auth/access";
import { mayGoOn } from "@/src/publishing/gates";
import { NOT_READY_FOR_STORY, WORLD_CLOSED } from "@/src/publishing/messages";
import { worldAccess } from "@/src/publishing/visibility";
import { whoNow } from "@/src/keys/reader";
import { plateFor, type Plate } from "@/src/plates";
import { askedOf, askStanding } from "@/src/story/ask";
import { CastSettings, SeatId } from "@/src/story/cast-policy";
import { askForAnother as ask, storyDb } from "@/src/story/service";
import { NarrationTerms, ProtagonistAbout } from "@/src/story/terms";
import { readyNoticeOf, type AskStatus, type ReadyNotice } from "@/src/story/ask";
import { publicTitle, worldBySlug, type PublicTitle } from "@/src/story/titles";
import { later } from "@/src/work";
import { ADULT_LEAD_REFUSAL } from "@/src/story/age";

const AskKey = z.uuid();
const AskTerms = z
  .object({
    canon: z.literal("after").optional(),
    length: z.enum(["medium", "novel"]).optional(),
    cast: CastSettings.optional(),
    seat: SeatId.optional(),
    genre: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional(),
    narration: NarrationTerms.optional(),
    protagonistAbout: ProtagonistAbout.optional(),
    emailWhenReady: z.boolean().optional(),
  })
  .strict();

/** What an ask may want that changes what is planned: after the book, or a longer story, its genre and its own cast and way in; and how it is told, which goes with it to the begin. */
type Terms = {
  canon?: "after";
  length?: "medium" | "novel";
  cast?: CastSettings;
  seat?: string;
  genre?: string;
  narration?: NarrationTerms;
  protagonistAbout?: string;
  emailWhenReady?: boolean;
};

export type AskResult =
  | { status: AskStatus; title?: PublicTitle; picture?: Plate | null; startedAt: Date; readyNotice?: ReadyNotice }
  | { busy: true }
  | { error: string; readyNotice?: ReadyNotice };

/**
 * Asks for a title in a world, by its slug or id; one key per request, made by the reader's browser, so asking again
 * with it is the same request. A request may ask for a story that begins after the book ends, or for a medium story or a novel (not both), and for its own cast or way in. Planning runs after the response and takes a few minutes.
 */
export async function askForAnother(worldSlugOrId: string, askKey: string, terms?: Terms): Promise<AskResult> {
  const wanted = AskTerms.safeParse(terms ?? {});
  if (!AskKey.safeParse(askKey).success || typeof worldSlugOrId !== "string" || worldSlugOrId.length > 120 || !wanted.success) return { error: "That request is not valid." };
  const db = storyDb();
  const viewer = await currentViewer();
  // A slug is checked here; an id goes straight to the engine, which checks it again under the world's lock.
  const isId = z.uuid().safeParse(worldSlugOrId).success;
  const found = isId ? null : await worldBySlug(db, worldSlugOrId);
  const worldId = isId ? worldSlugOrId : found && worldAccess(viewer, found.gate) ? found.id : null;
  if (!worldId) return { error: NOT_READY_FOR_STORY };
  const who = await whoNow(db, { create: true });
  const { emailWhenReady = false, ...planTerms } = wanted.data;
  const asked = await ask(worldId, askKey, who, viewer, planTerms, emailWhenReady);
  if (!asked.ok) {
    if (asked.reason === "busy") return { busy: true };
    if (asked.reason === "genre") return { error: "This world does not offer that kind of story." };
    if (asked.reason === "age") return { error: ADULT_LEAD_REFUSAL };
    if (asked.reason === "verification-required") return { error: "Verify your email address in Account to ask for a ready email." };
    return { error: NOT_READY_FOR_STORY };
  }
  // What is queued and told comes from the request this reader may see, and from nothing else: a key that names another reader's private request is nothing of theirs.
  return (await statusFor(askKey, who.readerId)) ?? { error: "That request is not valid." };
}

/** How a request stands. A request still waiting, in a server that restarted since, is planned again. */
export async function askedStatus(askKey: string): Promise<Exclude<AskResult, { busy: true }> | null> {
  return statusFor(askKey, (await currentViewer()).readerId);
}

/**
 * How a request stands for the reader who asks. A request made from a reader's own world is theirs alone: for anyone else it is
 * answered as a request that was never made (nothing of its title, its world or its planning), and nothing is queued for it.
 */
async function statusFor(askKey: string, readerId: string | null): Promise<Exclude<AskResult, { busy: true }> | null> {
  if (!AskKey.safeParse(askKey).success) return null;
  const db = storyDb();
  // One lookup, scoped to this reader: an unknown key and another reader's private one are the same nothing, and the rest is read from the row it found.
  const standing = await askStanding(db, askKey, readerId);
  if (!standing) return null;
  const readyNotice = standing.row.reader_id === readerId ? readyNoticeOf(standing.row.ready_notice) : undefined;
  const withNotice = <T extends object>(result: T): T & { readyNotice?: ReadyNotice } =>
    readyNotice === undefined || readyNotice === "none" ? result : { ...result, readyNotice };
  if (!(await mayGoOn(standing.world))) return withNotice({ error: WORLD_CLOSED });
  const asked = await askedOf(db, standing.row);
  // A ready request whose email is still pending (the process stopped between the two) is handed to the same path, which sends it once.
  if (asked.status === "planning" || (asked.status === "ready" && standing.row.ready_notice === "pending")) later({ kind: "ask", askKey });
  // A planned title comes with its drawn cover, when it has one. A reader is told the status, the start and the title only: why a request failed is for the operator (askedOf).
  const { status, startedAt } = asked;
  return withNotice(asked.title ? { status, startedAt, title: publicTitle(asked.title), picture: await plateFor(db, asked.title) } : { status, startedAt });
}
