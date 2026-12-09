// Sets a world's prose anchor: the book's cadence and one passage of 500 to 1,000 words that shows it, picked in code
// from the book's own paragraphs (src/story/telling/cadence.ts). Free, and the same book always gives the same anchor.
// Runs at the end of the profile stage; `npm run anchor` back-fills a world that was built before the anchor existed.
import type { Db } from "@/src/db";
import { cadenceOf, cadenceText, pickAnchor, type BookParagraph } from "@/src/story/telling/cadence";
import { ANCHOR_ASPECT } from "@/src/world/operations";
import { appendAndProject } from "@/src/world/projection";

const STAGE = "anchor";

/** The world's paragraphs in reading order, each with the division it sits in. */
export async function bookParagraphs(db: Db, worldId: string): Promise<BookParagraph[]> {
  const rows = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.address", "block.text", "block.division_id"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  return rows.flatMap((r) => (r.address && r.division_id ? [{ address: r.address, text: r.text, division: r.division_id }] : []));
}

export type AnchorResult = { set: false; reason: string } | { set: true; changed: boolean; text: string; paragraphs: number; words: number; stateHash: string };

export async function setAnchor(db: Db, worldId: string): Promise<AnchorResult> {
  const book = await bookParagraphs(db, worldId);
  const cadence = cadenceOf(book);
  if (!cadence) return { set: false, reason: "the book has too little speech or text to read a cadence from" };
  const anchor = pickAnchor(book, cadence);
  if (!anchor) return { set: false, reason: "no passage of 500 to 1,000 words with speech in it" };
  const text = cadenceText(cadence);
  const result = await appendAndProject(db, worldId, [
    { body: { kind: "world.voice.set", aspect: ANCHOR_ASPECT, text, passages: anchor.addresses }, layer: "extracted", actor: STAGE },
  ]);
  return { set: true, changed: result.applied.length > 0, text, paragraphs: anchor.addresses.length, words: anchor.words, stateHash: result.hash };
}
