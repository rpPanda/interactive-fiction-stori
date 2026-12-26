// Cover pictures: one per title, drawn from its opening place (draw.ts), read here without any model call.
// Server code only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import type { Title } from "@/src/story/titles";
import { StoryPlan, youOf } from "@/src/story/plan";
import { readiness, readyWorlds } from "@/src/world/ready";
import { fitsRating, plateRating, plateSrc, plateVersion } from "./files";
import { matchPlace, worldPlaces, type WorldPlace } from "./resolve";
import { styleAt, styleRef } from "./style";
import { interiorOff } from "@/src/story/experience";

export interface Plate {
  src: string;
  alt: string;
  /** Always set: pictures are served by /plates itself, so closing a world takes effect at once (the image optimizer would keep a copy for hours and sends no cookies). */
  unoptimized?: true;
}

export interface ReadingPlace {
  name: string;
  plate: { src: string; alt: string; width: number; height: number; unoptimized: true };
}

/** Place IDs named in the story's current text, and any plates that fit its pinned style and the world's current rating. */
export async function readingPlaces(db: Db, storyId: string, text: string[], dir?: string): Promise<{ placeIds: (string | null)[]; places: Record<string, ReadingPlace> }> {
  if (await interiorOff(db, storyId)) return { placeIds: text.map(() => null), places: {} };
  const empty: { placeIds: (string | null)[]; places: Record<string, ReadingPlace> } = { placeIds: text.map(() => null), places: {} };
  const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", storyId).executeTakeFirst();
  if (!story) return empty;
  const [current, places] = await Promise.all([
    readiness(db, story.world_id),
    worldPlaces(db, story.world_id, story.world_seq === null ? null : Number(story.world_seq)),
  ]);
  const matched = text.map((line) => matchPlace(places, line));
  const placeIds = matched.map((place) => place?.id ?? null);
  const rating = current.rating;
  if (!rating) return { placeIds, places: {} };

  const unique = new Map(matched.flatMap((place) => (place ? [[place.id, place] as const] : [])));
  if (!unique.size) return { placeIds, places: {} };
  const style = await styleAt(db, story.world_id, story.world_seq === null ? null : Number(story.world_seq));
  const styleName = styleRef(style);
  const [width, height] = style.size.split("x").map(Number);
  const drawn = await Promise.all(
    [...unique.values()].map(async (place) => {
      const drawnUnder = await plateRating(story.world_id, place.id, dir, styleName);
      if (!drawnUnder || !fitsRating(drawnUnder, rating)) return null;
      const version = await plateVersion(story.world_id, place.id, drawnUnder, dir, styleName);
      if (!version) return null;
      return [
        place.id,
        { name: place.name, plate: { src: plateSrc(story.world_id, place.id, version, styleName), alt: `An illustration of ${place.name}.`, width, height, unoptimized: true } },
      ] as const;
    }),
  );
  const found: Record<string, ReadingPlace> = {};
  for (const entry of drawn) if (entry) found[entry[0]] = entry[1];
  return { placeIds, places: found };
}

/** Published author stories retain their cover choice through author_story.pool_id; ordinary titles have no such row. */
export async function authorCoverChoices(db: Db, planIds: string[]): Promise<Map<string, "include" | "type-only">> {
  if (!planIds.length) return new Map();
  const rows = await db
    .selectFrom("author_story")
    .select(["id", "pool_id"])
    .where("pool_id", "in", [...new Set(planIds)])
    .where("published_at", "is not", null)
    .execute();
  return new Map(rows.flatMap((row) => (row.pool_id ? [[row.pool_id, row.id === row.pool_id ? "include" : "type-only"] as const] : [])));
}

/** What each plan holds for its cover: the line it gives for where chapter one opens, the moment its reader is in there (you.ts), and the world seq it was made against (null for a plan made before pinning: its world is read live). */
export async function planOpenings(db: Db, planIds: string[]): Promise<Map<string, { line: string | null; now?: string; seq: number | null }>> {
  if (!planIds.length) return new Map();
  const rows = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_seq", sql<unknown>`plan->'acts'->0->>'place'`.as("line"), sql<unknown>`jsonb_build_object('you', plan->'you')`.as("said")])
    .where("id", "in", planIds)
    .execute();
  return new Map(rows.map((r) => [r.id, { line: typeof r.line === "string" ? r.line : null, now: youOf(r.said)?.now, seq: r.world_seq === null ? null : Number(r.world_seq) }]));
}

/** The line each plan gives for where chapter one opens, by plan ID. */
export async function openingLines(db: Db, planIds: string[]): Promise<Map<string, string>> {
  return new Map([...(await planOpenings(db, planIds))].flatMap(([id, o]) => (o.line === null ? [] : [[id, o.line] as const])));
}

/**
 * The picture drawn for this title in the image style its world asks for (`style`, id@version), if it fits the world's rating.
 */
async function drawnPlate(worldId: string, rating: Title["rating"], planId: string, place: WorldPlace | null, style: string, dir?: string): Promise<Plate | null> {
  if (!place) return null;
  const drawnUnder = await plateRating(worldId, planId, dir, style);
  if (!drawnUnder || !fitsRating(drawnUnder, rating)) return null;
  const version = await plateVersion(worldId, planId, drawnUnder, dir, style);
  if (!version) return null;
  return { src: plateSrc(worldId, planId, version, style), alt: `${place.name}, where the story opens`, unoptimized: true as const };
}

/** The place in the title's world that its first chapter opens in, if the world as the plan was made against has it. */
export async function openingPlace(db: Db, title: Pick<Title, "planId" | "world">): Promise<WorldPlace | null> {
  const opening = (await planOpenings(db, [title.planId])).get(title.planId);
  return opening?.line ? matchPlace(await worldPlaces(db, title.world.id, opening.seq), opening.line) : null;
}

/** The title's picture of its opening place, or null: type only. Reads files and the database, never a model. */
export async function plateFor(db: Db, title: Pick<Title, "planId" | "world" | "rating">, dir?: string): Promise<Plate | null> {
  if ((await authorCoverChoices(db, [title.planId])).get(title.planId) === "type-only") return null;
  const opening = (await planOpenings(db, [title.planId])).get(title.planId);
  const place = opening?.line ? matchPlace(await worldPlaces(db, title.world.id, opening.seq), opening.line) : null;
  return drawnPlate(title.world.id, title.rating, title.planId, place, place ? styleRef(await styleAt(db, title.world.id, opening!.seq)) : "", dir);
}

/** A ready candidate's cover for its authorized author preview; after publication it is shown only if that exact asset was included. */
export async function plateForAuthorCandidate(db: Db, worldId: string, candidateId: string, dir?: string): Promise<Plate | null> {
  const row = await db
    .selectFrom("author_story")
    .select(["plan", "world_seq", "state", "published_at", "pool_id"])
    .where("id", "=", candidateId)
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  if (!row || row.state !== "ready" || !row.plan || (row.published_at && row.pool_id !== candidateId)) return null;
  const plan = StoryPlan.safeParse(row.plan);
  const first = plan.success ? plan.data.acts[0] : undefined;
  if (!first) return null;
  const world = (await readyWorlds(db)).find((w) => w.id === worldId);
  if (!world) return null;
  const seq = Number(row.world_seq);
  const place = matchPlace(await worldPlaces(db, worldId, seq), first.place);
  return drawnPlate(worldId, world.rating, candidateId, place, styleRef(await styleAt(db, worldId, seq)), dir);
}

/** plateFor for several titles at once, by slug. */
export async function platesFor(db: Db, titles: Pick<Title, "slug" | "planId" | "world" | "rating">[], dir?: string): Promise<Record<string, Plate | null>> {
  const openings = await planOpenings(db, titles.map((t) => t.planId));
  const authorChoices = await authorCoverChoices(db, titles.map((t) => t.planId));
  const places = new Map<string, WorldPlace[]>();
  const styles = new Map<string, string>();
  const out: Record<string, Plate | null> = {};
  for (const title of titles) {
    if (authorChoices.get(title.planId) === "type-only") {
      out[title.slug] = null;
      continue;
    }
    const opening = openings.get(title.planId);
    const key = `${title.world.id}:${opening?.seq ?? ""}`;
    if (opening?.line && !places.has(key)) {
      places.set(key, await worldPlaces(db, title.world.id, opening.seq));
      styles.set(key, styleRef(await styleAt(db, title.world.id, opening.seq)));
    }
    out[title.slug] = await drawnPlate(title.world.id, title.rating, title.planId, opening?.line ? matchPlace(places.get(key)!, opening.line) : null, styles.get(key) ?? "", dir);
  }
  return out;
}
