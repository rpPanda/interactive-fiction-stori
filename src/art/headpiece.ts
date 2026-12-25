// The headpiece pictures of a longer book's part pages (plan/book-engine/g-art-and-vibe.md, G4; DESIGN.md, "Part pages"). A part
// opens on a title page whose headpiece slot is the kit's headpiece; when the kit's headpiece is a picture and the world's image
// style draws headpieces, the slot holds the headpiece picture of the place the part opens in, drawn once per world, place and
// look and kept for every reader (cached by src/plates/kinds.ts), as the reader comes to the part. Otherwise the slot is the kit's
// rule or ornament, as it always was. A picture is decorative (the part's name carries the page), so it has no alt text and
// never names the place. Server code only.
import { kitOf } from "@/lib/kit";
import type { Db } from "@/src/db";
import { atLimit, worldContext, type DrawReport, type Wanted } from "@/src/plates/draw";
import type { ImagePack } from "@/src/packs/image";
import { drawnPiece, drawPieces, failedDraws, wantPiece } from "@/src/plates/pieces";
import { matchPlace } from "@/src/plates/resolve";
import { imageStyleOf, storedLook } from "@/src/plates/style";
import { interiorOff } from "@/src/story/experience";
import { StoryClosed, type StoryState } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import type { Rating } from "@/src/world/operations";
import { readiness } from "@/src/world/ready";

/** A part's headpiece picture is drawn once; if two tries have failed, the page keeps the kit's rule. */
export const HEADPIECE_TRIES = 2;

/** The chapter a part opens at, and the plan's own line for where it opens: matched to a place of the world, never shown. */
export interface PartOpener {
  chapter: number;
  line: string;
}

/** The parts the reader has come to, each with where it opens. A story of one part has none. */
export function partOpeners(state: Pick<StoryState, "plan" | "chapter">): PartOpener[] {
  const plan = state.plan;
  if (!plan?.parts) return [];
  return plan.parts.flatMap((part) => {
    const line = plan.acts[part.from - 1]?.place;
    return part.from <= state.chapter && line ? [{ chapter: part.from, line }] : [];
  });
}

/** The requests for the openers' headpiece pictures, by the chapter each part opens at; empty unless the story's kit asks for a picture and its style draws one. */
async function wantsOf(db: Db, storyId: string, openers: PartOpener[]): Promise<{ worldId: string; rating: Rating; style: ImagePack; who: { keyOwner: string | null; readerId: string | null }; wants: { chapter: number; want: Wanted }[] } | null> {
  if (!openers.length) return null;
  const story = await db.selectFrom("story").select(["world_id", "world_seq", "key_owner", "reader_id"]).where("id", "=", storyId).executeTakeFirst();
  if (!story) return null;
  const seq = story.world_seq === null ? null : Number(story.world_seq);
  const stored = await storedLook(db, story.world_id, seq);
  const style = imageStyleOf(stored);
  if (kitOf(stored)?.openings.headpiece !== "picture" || !style.kinds.includes("headpiece")) return null;
  const { rating } = await readiness(db, story.world_id);
  if (!rating) return null;
  const { places } = (await worldContext(db, story.world_id, seq)) ?? { places: [] };
  const wants: { chapter: number; want: Wanted }[] = [];
  for (const { chapter, line } of openers) {
    const place = matchPlace(places, line);
    const want = place ? await wantPiece(db, { id: story.world_id, rating }, { kind: "headpiece", placeId: place.id }, seq) : null;
    if (want) wants.push({ chapter, want });
  }
  return { worldId: story.world_id, rating, style, who: { keyOwner: story.key_owner, readerId: story.reader_id }, wants };
}

/**
 * The headpiece pictures already drawn for the parts a story has come to, by the chapter each part opens at (their addresses),
 * and whether any is still to come: not drawn, not failed twice, and no limit stops it (the headpiece cap on the site's keys, or
 * the monthly limit of the reader's own key), so the page stops asking and keeps the kit's rule. Reads the database and files,
 * never a model; a store that cannot answer shows none.
 */
export async function headpiecesFor(db: Db, storyId: string, openers: PartOpener[], dir?: string): Promise<{ shown: Record<number, string>; pending: boolean }> {
  if (await interiorOff(db, storyId)) return { shown: {}, pending: false };
  const shown: Record<number, string> = {};
  let pending = false;
  try {
    const found = await wantsOf(db, storyId, openers);
    for (const { chapter, want } of found?.wants ?? []) {
      const drawn = await drawnPiece(want.worldId, want.placeKey, "headpiece", want.style, found!.rating, dir);
      if (drawn) shown[chapter] = drawn.src;
      else if (!pending && (await failedDraws(db, want.worldId, "headpiece", want.placeKey)) < HEADPIECE_TRIES) pending = !(await atLimit(db, found!.who, "headpiece", found!.style));
    }
  } catch {
    return { shown: {}, pending: false };
  }
  return { shown, pending };
}

/**
 * Draws the headpieces of the parts the story has come to that have none yet, each under the headpiece cap as the caller's payer
 * (a reader's own key, else the site's: run it as the story's key owner, as a cover is). A picture already drawn for the place and
 * look, by this story's reader or any other, is not drawn again. Draws nothing for a story of one part, a kit whose headpiece is not
 * a picture, a style that draws none, or a picture that has failed twice.
 */
export async function drawHeadpieces(db: Db, storyId: string, options: { dir?: string; apiKey?: string; fetch?: typeof fetch; capUsd?: number } = {}): Promise<DrawReport | null> {
  if (await interiorOff(db, storyId)) return null;
  const state = await loadStory(db, storyId).catch((e: unknown) => {
    if (e instanceof StoryClosed) return null;
    throw e;
  });
  const found = state && (await wantsOf(db, storyId, partOpeners(state)));
  if (!found) return null;
  const wanted: Wanted[] = [];
  for (const { want } of found.wants) {
    if (!wanted.some((w) => w.placeKey === want.placeKey) && (await failedDraws(db, want.worldId, "headpiece", want.placeKey)) < HEADPIECE_TRIES) wanted.push(want);
  }
  return wanted.length ? drawPieces(db, wanted, options) : null;
}
