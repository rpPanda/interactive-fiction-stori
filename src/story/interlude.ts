// The one picture of the part-end page ("Between the acts", DESIGN.md, Interlude): where a part has ended, the reader has chosen
// and the next part is not in the book yet, the page holds the recap, the people met and, if one is already drawn, a single
// picture. It is the first of the pictures the engine already draws, never drawn here and never a placeholder: the next part's
// headpiece (the picture of the place it opens in), a cameo of someone central to the act just finished (a person the reader has
// met, as the world's image style draws one), or the plate of the place the act ended in. Reads files and the database, never a
// model; a store that cannot answer is no picture. Server code only.
import type { Db } from "@/src/db";
import { readiness } from "@/src/world/ready";
import { fitsRating, plateRating, plateSrc, plateVersion } from "@/src/plates/files";
import { drawnPiece, wantPiece } from "@/src/plates/pieces";
import { matchPlace, worldPlaces } from "@/src/plates/resolve";
import { styleAt, styleRef } from "@/src/plates/style";
import { interiorOff } from "@/src/story/experience";

/** What the picture is chosen from: the act just finished (the chapter before the break) and the people the story has named. */
export interface InterludeFacts {
  /** The next part's headpiece, if it is drawn already. */
  headpiece?: string;
  /** Where the act just finished is set, in the plan's own words. */
  place: string | null;
  /** The cast on stage in the act's last chapter, in the plan's order, by name and public part. */
  present: { name: string; part: string }[];
  /** The cast the finished chapters have named, by name: a cameo is only ever of someone the reader has met. */
  met: string[];
}

/** The most cameos asked for: a few reads of files, not a search. */
const CAMEOS = 3;

export async function interludeArt(db: Db, storyId: string, facts: InterludeFacts): Promise<string | null> {
  if (await interiorOff(db, storyId)) return null;
  if (facts.headpiece) return facts.headpiece;
  try {
    const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", storyId).executeTakeFirst();
    if (!story) return null;
    const { rating } = await readiness(db, story.world_id);
    if (!rating) return null;
    const seq = story.world_seq === null ? null : Number(story.world_seq);
    const style = await styleAt(db, story.world_id, seq);
    const ref = styleRef(style);
    if (style.kinds.includes("cameo")) {
      for (const who of facts.present.filter((p) => facts.met.includes(p.name)).slice(0, CAMEOS)) {
        const want = await wantPiece(db, { id: story.world_id, rating }, { kind: "cameo", character: { key: who.name, about: who.part } }, seq);
        const drawn = want ? await drawnPiece(want.worldId, want.placeKey, "cameo", want.style, rating) : null;
        if (drawn) return drawn.src;
      }
    }
    const place = facts.place ? matchPlace(await worldPlaces(db, story.world_id, seq), facts.place) : null;
    const drawnUnder = place ? await plateRating(story.world_id, place.id, undefined, ref) : null;
    if (!place || !drawnUnder || !fitsRating(drawnUnder, rating)) return null;
    const version = await plateVersion(story.world_id, place.id, drawnUnder, undefined, ref);
    return version ? plateSrc(story.world_id, place.id, version, ref) : null;
  } catch {
    return null;
  }
}
