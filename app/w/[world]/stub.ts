// STAND-IN for the engine's worldSlug, worldBySlug and worldPage (src/story). Deleted at merge: data.ts then imports
// the engine's. It reads the world directly so the page can be walked; it makes no model call.
import type { Db } from "@/src/db";
import { readyWorldsWithTitles, titlesInWorld, type Title as EngineTitle } from "@/src/story/titles";
import type { Rating } from "@/src/world/operations";

/** The engine's Title, plus the first sentence of chapter one when the plan has one. */
export type Title = EngineTitle & { firstSentence?: string };

export interface WorldPage {
  id: string;
  name: string;
  setting: string | null;
  period: string | null;
  summary: string | null;
  rating: Rating;
  book: string | null;
  author: string | null;
  /** False for a book its author shares with the readers they invite. */
  publicDomain: boolean;
  /** Major cast, each with a short part a reader may know. */
  cast: { name: string; part: string }[];
  places: { name: string; line: string }[];
  titles: Title[];
  /** A passage of the book, for the page set in the world's look when no title has a first sentence. */
  passage: string | null;
}

export const worldSlug = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export async function worldBySlug(db: Db, slug: string): Promise<{ id: string; name: string } | null> {
  return (await readyWorldsWithTitles(db)).find((w) => worldSlug(w.name) === slug) ?? null;
}

const firstSentence = (text: string) => text.trim().match(/^[^.!?]+[.!?]/)?.[0] ?? text.trim();

export async function worldPage(db: Db, worldId: string): Promise<WorldPage | null> {
  const shelf = (await readyWorldsWithTitles(db)).find((w) => w.id === worldId);
  if (!shelf) return null;
  const profileRow = await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst();
  const profile = (profileRow?.profile ?? {}) as Record<string, { text?: string; passages?: string[] } | undefined>;
  const text = (field: string) => profile[field]?.text?.trim() || null;
  const source = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select("work.rights_basis")
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.publication_order")
    .executeTakeFirst();
  const entities = await db
    .selectFrom("entity")
    .select(["name", "kind", "description"])
    .where("world_id", "=", worldId)
    .where("merged_into", "is", null)
    .where("kind", "in", ["character", "place"])
    .orderBy("mention_count", "desc")
    .limit(80)
    .execute();
  const address = profile.setting?.passages?.[0];
  const block = address ? await db.selectFrom("block").select("text").where("address", "=", address).executeTakeFirst() : undefined;
  const titles: Title[] = await titlesInWorld(db, worldId);
  for (const t of titles) {
    const row = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", t.planId).executeTakeFirst();
    const sentence = (row?.plan as { firstSentence?: string } | undefined)?.firstSentence;
    if (sentence) t.firstSentence = sentence;
  }
  return {
    id: shelf.id,
    name: shelf.name,
    setting: text("setting"),
    period: text("period"),
    summary: text("summary"),
    rating: shelf.rating,
    book: shelf.book,
    author: shelf.author,
    publicDomain: source?.rights_basis !== "uploader_confirmed",
    cast: entities.filter((e) => e.kind === "character").slice(0, 6).map((e) => ({ name: e.name, part: firstSentence(e.description).replace(/[.]$/, "") })),
    places: entities.filter((e) => e.kind === "place").slice(0, 6).map((e) => ({ name: e.name, line: firstSentence(e.description).replace(/[.]$/, "") })),
    titles,
    passage: block?.text ?? null,
  };
}
