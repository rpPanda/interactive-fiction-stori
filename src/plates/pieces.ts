// The kinds of picture beyond a place's (plan/book-engine/g-art-and-vibe.md, G4): a headpiece, a cameo, a map, an initial and
// the bound edition's frontispiece. Each is asked for here as a draw request (draw.ts's Wanted) built from the world as the
// story or title pins it, in the world's own image style and only if that style lists the kind, and is then drawn through the
// same pipeline as a place: cached by what it depends on (kinds.ts), rated, held under its kind's cap and its own reservation.
// Reading what is drawn needs no model. Server code only.
import { pieceInstruction, type PieceDirection, type PlateSubject } from "@/lib/plate-prompt";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import type { PictureKind } from "@/src/packs/image";
import { fitsRating, plateRecord, plateSrc, plateVersion } from "./files";
import { drawWanted, emptyReport, worldContext, type DrawOptions, type DrawReport, type Wanted } from "./draw";
import { lookKeyOf, pieceId, promptIdOf } from "./kinds";
import { mapDetails, mapLayout, mapPlaces, placeRelations } from "./map";
import { subjectOf } from "./context";
import { styleRef, styledLook } from "./style";
import { RATINGS, type Rating } from "@/src/world/operations";
import { pinFor, publishedPin, snapshotAt } from "@/src/world/snapshot";

export type PieceRequest =
  | { kind: "headpiece"; placeId: string; direction?: PieceDirection }
  /** `key` names the character to the cache (an entity id or a name); `about` is their public part, which is all the model is told: never a name, since a name invites a likeness. */
  | { kind: "cameo"; character: { key: string; about: string }; direction?: PieceDirection }
  /** The places to map, or by default the world's most mentioned places and those that relate. */
  | { kind: "map"; placeIds?: string[]; direction?: PieceDirection }
  | { kind: "initial"; letter: string }
  /** `artToken` is the story's own random key for its pictures (src/art/frontispiece.ts), never the story's id; `details` are what the figure wears or carries, `alt` the same said for a screen reader. */
  | { kind: "frontispiece"; artToken: string; details: string[]; alt: string };

/** The part of a key that a direction makes: empty when there is none, so an undirected picture has one key whatever asks for it. */
const directionKey = (d: PieceDirection = {}) => [d.hour ?? "", d.weather ?? "", d.mood ?? ""].join("/");

const CHARACTER: PlateSubject["name"] = "A character";

/**
 * The request for a picture of this kind, in the style the world asked for as it stood at `seq` (the pin of the title or
 * story it is for; the world's published version when absent, its live state if it was never published), or null when the world has no readable look, the style does
 * not draw the kind, or what it names is not in the world. Reads the database; never calls a model.
 */
export async function wantPiece(db: Db, world: { id: string; rating: Rating }, request: PieceRequest, seq?: number | null): Promise<Wanted | null> {
  // A world nobody has published has no version to hold back: its live state is its current version.
  const pin = seq === undefined ? await publishedPin(db, world.id) : seq;
  const context = await worldContext(db, world.id, pin);
  if (!context || !context.style.kinds.includes(request.kind)) return null;
  const { style, places, sheets, era } = context;
  const look = styledLook(context.look, style);
  const lookKey = lookKeyOf(look);
  const wanted = (placeKey: string, subject: PlateSubject, extra: Pick<Wanted, "record"> & { direction?: PieceDirection } = {}): Wanted => ({
    worldId: world.id,
    placeKey,
    placeName: subject.name,
    kind: request.kind,
    rating: world.rating,
    style: styleRef(style),
    prompt: pieceInstruction(request.kind, look, subject, world.rating, era, extra.direction),
    ...(extra.record ? { record: extra.record } : {}),
  });

  switch (request.kind) {
    case "headpiece": {
      const place = places.find((p) => p.id === request.placeId);
      return place ? wanted(pieceId("headpiece", place.id, lookKey, directionKey(request.direction)), subjectOf(place, sheets[place.id]), { direction: request.direction }) : null;
    }
    case "cameo": {
      const about = request.character.about.trim();
      return request.character.key && about ? wanted(pieceId("cameo", request.character.key.toLowerCase(), lookKey, directionKey(request.direction)), { name: CHARACTER, details: [about] }, { direction: request.direction }) : null;
    }
    case "map": {
      const snapshot = await snapshotAt(db, world.id, pin ?? (await pinFor(db, world.id)));
      const named = request.placeIds ? places.filter((p) => request.placeIds!.includes(p.id)) : places;
      const edges = placeRelations(snapshot.state, new Set(named.map((p) => p.id)));
      const chosen = mapPlaces(named, edges);
      if (chosen.length < 2) return null;
      const shown = new Set(chosen.map((p) => p.id));
      const kept = edges.filter((e) => shown.has(e.from) && shown.has(e.to));
      const labels = mapLayout(chosen, kept);
      const key = pieceId("map", lookKey, ...[...shown].sort(), ...kept.map((e) => `${e.link}|${e.from}|${e.to}`), directionKey(request.direction));
      return wanted(key, { name: "The world", details: mapDetails(labels, kept) }, { direction: request.direction, record: { labels } });
    }
    case "initial":
      return /^\p{Lu}$/u.test(request.letter) ? wanted(pieceId("initial", request.letter, lookKey), { name: request.letter, details: [] }, { record: { letter: request.letter } }) : null;
    case "frontispiece":
      return request.details.length ? wanted(request.artToken, { name: CHARACTER, details: request.details }, { record: { alt: request.alt } }) : null;
  }
}

/** Draws these requests one at a time, each under its own kind's cap, as drawPlates does for places; the limit is the number asked for unless given. */
export function drawPieces(db: Db, wanted: Wanted[], options: Omit<DrawOptions, "limit" | "worldId"> & { limit?: number } = {}): Promise<DrawReport> {
  return drawWanted(db, wanted, { ...options, limit: options.limit ?? wanted.length }, emptyReport());
}

/**
 * A picture of this kind already drawn for the key, in the style, and fit for the world's rating now: its address and what
 * its record keeps. Reads files only. Null when there is none, or its rating no longer fits.
 */
export async function drawnPiece(worldId: string, key: string, kind: PictureKind, style: string, current: Rating, dir?: string): Promise<{ src: string; record: Record<string, unknown> } | null> {
  const record = await plateRecord(worldId, key, dir, style, kind);
  const drawnUnder = RATINGS.find((r) => r === record?.rating);
  if (!record || !drawnUnder || !fitsRating(drawnUnder, current)) return null;
  const version = await plateVersion(worldId, key, drawnUnder, dir, style, kind);
  return version ? { src: plateSrc(worldId, key, version, style, kind), record } : null;
}

/** How many draws of this picture have failed: a reservation still in flight is not a failure. A caller that draws on demand gives up after a few, so a picture that will not come is not asked for at every page load. */
export async function failedDraws(db: Db, worldId: string, kind: PictureKind, key: string): Promise<number> {
  const unit = kind === "place" ? `plate/${worldId}/${key}` : `plate/${worldId}/${kind}/${key}`;
  const { rows } = await sql<{ failed: string }>`
    select count(*)::text as failed from model_call
    where stage = 'plate' and prompt_id = ${promptIdOf(kind)} and unit = ${unit} and error is not null and error <> 'in flight'`.execute(db);
  return Number(rows[0].failed);
}
