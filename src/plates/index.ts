// Place pictures for covers: one per place, drawn once per world (draw.ts), read here without any model call.
// Server code only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import type { Title } from "@/src/story/titles";
import { fitsRating, plateRating, plateSrc, plateStyle, plateVersion } from "./files";
import { matchPlace, worldPlaces, type WorldPlace } from "./resolve";
import { LEGACY_STYLE, styleAt, styleRef } from "./style";

export interface Plate {
  src: string;
  alt: string;
  /** Always set: pictures are served by /plates itself, so closing a world takes effect at once (the image optimizer would keep a copy for hours and sends no cookies). */
  unoptimized?: true;
}

/** What each plan holds for its cover: the line it gives for where chapter one opens, and the world seq it was made against (null for a plan made before pinning: its world is read live). */
export async function planOpenings(db: Db, planIds: string[]): Promise<Map<string, { line: string | null; seq: number | null }>> {
  if (!planIds.length) return new Map();
  const rows = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_seq", sql<unknown>`plan->'acts'->0->>'place'`.as("line")])
    .where("id", "in", planIds)
    .execute();
  return new Map(rows.map((r) => [r.id, { line: typeof r.line === "string" ? r.line : null, seq: r.world_seq === null ? null : Number(r.world_seq) }]));
}

/** The line each plan gives for where chapter one opens, by plan ID. */
export async function openingLines(db: Db, planIds: string[]): Promise<Map<string, string>> {
  return new Map([...(await planOpenings(db, planIds))].flatMap(([id, o]) => (o.line === null ? [] : [[id, o.line] as const])));
}

/**
 * The picture drawn for a place, if it fits the world's rating and was drawn in the image style the plan's world asks for
 * (`style`, id@version): a place's picture is one file per world, so a plan pinned to another style is not shown it. A
 * picture whose record names no style was drawn before styles, in the default one.
 */
async function drawnPlate(world: Title["world"], rating: Title["rating"], place: WorldPlace | null, style: string, dir?: string): Promise<Plate | null> {
  if (!place) return null;
  const worldId = world.id;
  const drawnUnder = await plateRating(worldId, place.id, dir);
  if (!drawnUnder || !fitsRating(drawnUnder, rating)) return null;
  if (((await plateStyle(worldId, place.id, dir)) ?? LEGACY_STYLE) !== style) return null;
  const version = await plateVersion(worldId, place.id, drawnUnder, dir);
  if (!version) return null;
  return { src: plateSrc(worldId, place.id, version), alt: `${place.name}, where the story opens`, unoptimized: true as const };
}

/** The place in the title's world that its first chapter opens in, if the world as the plan was made against has it. */
export async function openingPlace(db: Db, title: Pick<Title, "planId" | "world">): Promise<WorldPlace | null> {
  const opening = (await planOpenings(db, [title.planId])).get(title.planId);
  return opening?.line ? matchPlace(await worldPlaces(db, title.world.id, opening.seq), opening.line) : null;
}

/** The picture already drawn for the place a title opens in, or null: type only. Reads files and the database, never a model. */
export async function plateFor(db: Db, title: Pick<Title, "planId" | "world" | "rating">, dir?: string): Promise<Plate | null> {
  const opening = (await planOpenings(db, [title.planId])).get(title.planId);
  const place = opening?.line ? matchPlace(await worldPlaces(db, title.world.id, opening.seq), opening.line) : null;
  return drawnPlate(title.world, title.rating, place, place ? styleRef(await styleAt(db, title.world.id, opening!.seq)) : "", dir);
}

/** plateFor for several titles at once, by slug. */
export async function platesFor(db: Db, titles: Pick<Title, "slug" | "planId" | "world" | "rating">[], dir?: string): Promise<Record<string, Plate | null>> {
  const openings = await planOpenings(db, titles.map((t) => t.planId));
  const places = new Map<string, WorldPlace[]>();
  const styles = new Map<string, string>();
  const out: Record<string, Plate | null> = {};
  for (const title of titles) {
    const opening = openings.get(title.planId);
    const key = `${title.world.id}:${opening?.seq ?? ""}`;
    if (opening?.line && !places.has(key)) {
      places.set(key, await worldPlaces(db, title.world.id, opening.seq));
      styles.set(key, styleRef(await styleAt(db, title.world.id, opening.seq)));
    }
    out[title.slug] = await drawnPlate(title.world, title.rating, opening?.line ? matchPlace(places.get(key)!, opening.line) : null, styles.get(key) ?? "", dir);
  }
  return out;
}
