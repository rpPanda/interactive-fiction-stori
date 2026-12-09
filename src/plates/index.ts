// Place pictures for covers: one per place, drawn once per world (draw.ts), read here without any model call.
// Server code only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { worldListed } from "@/src/publishing/visibility";
import type { Title } from "@/src/story/titles";
import { fitsRating, plateRating, plateSrc, plateVersion } from "./files";
import { matchPlace, worldPlaces, type WorldPlace } from "./resolve";

export interface Plate {
  src: string;
  alt: string;
  /** Set for a world that is not listed: its pictures need the visitor's cookies, which the image optimizer does not send. */
  unoptimized?: true;
}

/** The line each plan gives for where chapter one opens, by plan ID. */
export async function openingLines(db: Db, planIds: string[]): Promise<Map<string, string>> {
  if (!planIds.length) return new Map();
  const rows = await db
    .selectFrom("story_plan_pool")
    .select(["id", sql<unknown>`plan->'acts'->0->>'place'`.as("line")])
    .where("id", "in", planIds)
    .execute();
  return new Map(rows.flatMap((r) => (typeof r.line === "string" ? [[r.id, r.line] as const] : [])));
}

async function drawnPlate(world: Title["world"], rating: Title["rating"], place: WorldPlace | null, dir?: string): Promise<Plate | null> {
  if (!place) return null;
  const worldId = world.id;
  const drawnUnder = await plateRating(worldId, place.id, dir);
  if (!drawnUnder || !fitsRating(drawnUnder, rating)) return null;
  const version = await plateVersion(worldId, place.id, drawnUnder, dir);
  if (!version) return null;
  return { src: plateSrc(worldId, place.id, version), alt: `${place.name}, where the story opens`, ...(worldListed(world.gate) ? {} : { unoptimized: true as const }) };
}

/** The place in the title's world that its first chapter opens in, if the world has it. */
export async function openingPlace(db: Db, title: Pick<Title, "planId" | "world">, places?: WorldPlace[]): Promise<WorldPlace | null> {
  const line = (await openingLines(db, [title.planId])).get(title.planId);
  return line ? matchPlace(places ?? (await worldPlaces(db, title.world.id)), line) : null;
}

/** The picture already drawn for the place a title opens in, or null: type only. Reads files and the database, never a model. */
export async function plateFor(db: Db, title: Pick<Title, "planId" | "world" | "rating">, dir?: string): Promise<Plate | null> {
  return drawnPlate(title.world, title.rating, await openingPlace(db, title), dir);
}

/** plateFor for several titles at once, by slug. */
export async function platesFor(db: Db, titles: Pick<Title, "slug" | "planId" | "world" | "rating">[], dir?: string): Promise<Record<string, Plate | null>> {
  const lines = await openingLines(db, titles.map((t) => t.planId));
  const places = new Map<string, WorldPlace[]>();
  const out: Record<string, Plate | null> = {};
  for (const title of titles) {
    const line = lines.get(title.planId);
    if (!places.has(title.world.id)) places.set(title.world.id, await worldPlaces(db, title.world.id));
    out[title.slug] = await drawnPlate(title.world, title.rating, line ? matchPlace(places.get(title.world.id)!, line) : null, dir);
  }
  return out;
}
