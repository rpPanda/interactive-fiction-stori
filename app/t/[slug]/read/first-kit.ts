// The kit the reading page first paints in. A story is read in the kit its edition pinned (for a story begun before pinning, the kit its
// world's log records as of the version it pinned), but only the reader's browser knows which story is theirs; a cookie (lib/comfort-cookie.ts)
// carries it to the server, so the first paint is already the story's own and a kit the author set since never shows for a moment. The cookie
// is a hint: it counts only for a story begun from the title the page names. With none, the title wears its own look: the kit frozen for it
// when it was published, else the kit a new story would pin. Server code only.
import { sql } from "kysely";
import { storyOfCookie } from "@/lib/comfort-cookie";
import type { Kit } from "@/lib/kit";
import { applyMood } from "@/lib/kit-mood";
import { resolveReadingExperience } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { currentKitForWorld } from "@/src/looks/current";
import { pinnedExperience, readTitleExperience } from "@/src/story/experience";
import { storyMood } from "@/src/story/mood";
import type { Title } from "@/src/story/titles";
import { publishedPin } from "@/src/world/snapshot";

/** What a title's first paint reads of it: its slug and plan, and its world. */
export type FirstPaintTitle = Pick<Title, "slug" | "planId" | "genre" | "chapters"> & { world: { id: string } };

/**
 * The kit a story is read in, with the mood it picked moved on top of it, so the first paint and the hydrated page agree; with `worldId`,
 * only if the story is in that world. Null for no such story. A pinned presentation that no longer validates is read in the kit its world
 * pinned, not in what is stored.
 */
export async function storyKit(db: Db, storyId: string, worldId?: string): Promise<Kit | null> {
  const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", storyId).executeTakeFirst();
  if (!story || (worldId && story.world_id !== worldId)) return null;
  const pinned = await pinnedExperience(db, storyId);
  const kit = pinned && pinned !== "damaged" ? pinned.kit : await currentKitForWorld(story.world_id, { seq: story.world_seq === null ? null : Number(story.world_seq) });
  const mood = await storyMood(db, storyId);
  return mood ? applyMood(kit, mood) : kit;
}

/** The kit a title wears before a story of it is begun: the one frozen for it at publication (if valid), else the one a new story would pin. */
async function titleKit(db: Db, title: FirstPaintTitle): Promise<Kit> {
  const row = await db.selectFrom("story_plan_pool").select("world_seq").where("id", "=", title.planId).executeTakeFirst();
  const pin = (await publishedPin(db, title.world.id)) ?? (row && row.world_seq !== null ? Number(row.world_seq) : null);
  const worldKit = await currentKitForWorld(title.world.id, { seq: pin });
  const stored = await readTitleExperience(db, title.planId);
  return resolveReadingExperience(stored, { worldKit, genre: title.genre, plannedChapters: title.chapters }).experience.kit;
}

/** Whether a story was begun from this title: a copy of it, or (before copies) the title's own row. Compared by the title's full plan id. */
async function beganFrom(db: Db, storyId: string, title: FirstPaintTitle): Promise<boolean> {
  const began = await db
    .selectFrom("story_plan_pool")
    .select("id")
    .where("story_id", "=", storyId)
    .where((eb) => eb.or([eb("id", "=", title.planId), eb(sql<string>`plan->>'copyOf'`, "=", title.planId)]))
    .executeTakeFirst();
  return began !== undefined;
}

/** The kit for a title's first paint: where the cookie names a story begun from this title, the kit that story is read in; else the title's own look. */
export async function kitForFirstPaint(db: Db, title: FirstPaintTitle, read: (name: string) => string | undefined): Promise<Kit> {
  const id = storyOfCookie(read, title.slug);
  const named = id && (await beganFrom(db, id, title)) ? id : null;
  return (named && (await storyKit(db, named, title.world.id))) || (await titleKit(db, title));
}
