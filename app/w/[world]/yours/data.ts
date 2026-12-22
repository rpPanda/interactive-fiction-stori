// What the "Your world" page reads: the reader's own layer on a world, each change under the story that caused it. Server only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { readySlugged, titleSlug } from "@/src/story/titles";
import { describeChange, loadReaderOperations, newerEdition, readerSnapshot, type ReaderWorld } from "@/src/world/reader-world";

export interface StoryChanges {
  id: string;
  title: string;
  /** Where the story is read, or null when no copy of its title is known. */
  href: string | null;
  changes: { line: string; chapter: number; kind: "change" | "belief" | "joined" }[];
}

export interface YourWorld {
  begun: Date;
  stories: StoryChanges[];
  changeCount: number;
  /** An edition of the world newer than the one this world was built on. */
  newerEdition: boolean;
  dropped: { line: string; reason: string; story: string | null; chapter: number }[];
  next: { title: string; premise: string; people: string[]; href: string } | null;
}

/** The title and the reading link of each of the stories, by id. */
async function storiesOf(db: Db, ids: string[]): Promise<Map<string, { title: string; href: string | null }>> {
  if (!ids.length) return new Map();
  const titles = await db
    .selectFrom("story_operation")
    .select(["story_id", sql<string>`payload->'plan'->>'title'`.as("title")])
    .where("story_id", "in", ids)
    .where("kind", "=", "story.start")
    .execute();
  const copies = await db
    .selectFrom("story_plan_pool")
    .select(["story_id", sql<string | null>`plan->>'copyOf'`.as("copy_of")])
    .where("story_id", "in", ids)
    .where(sql<boolean>`plan->>'copyOf' is not null`)
    .execute();
  const copyOf = new Map(copies.map((c) => [c.story_id, c.copy_of]));
  return new Map(titles.map((t) => [t.story_id, { title: t.title ?? "A story", href: copyOf.get(t.story_id) ? `/t/${titleSlug(t.title ?? "story", copyOf.get(t.story_id)!)}/read` : null }]));
}

export async function yourWorld(db: Db, rw: ReaderWorld, worldSlug: string): Promise<YourWorld> {
  const operations = loadReaderOperations(db, rw.id);
  const [ops, { state }, newer] = await Promise.all([
    operations,
    operations.then((loaded) => readerSnapshot(db, rw.id, undefined, loaded)),
    newerEdition(db, rw),
  ]);
  const known = await storiesOf(db, [...new Set([...ops.map((o) => o.storyId), ...rw.dropped.map((d) => d.storyId)])]);
  const stories = new Map<string, StoryChanges>();
  for (const op of ops) {
    const story = known.get(op.storyId);
    const group = stories.get(op.storyId) ?? { id: op.storyId, title: story?.title ?? "A story", href: story?.href ?? null, changes: [] };
    group.changes.push({ line: describeChange(state, op.body), chapter: op.chapter, kind: op.actor === "reflection" ? "belief" : op.actor === "legacy" ? "joined" : "change" });
    stories.set(op.storyId, group);
  }
  const next = rw.nextRead
    ? {
        title: rw.nextRead.title,
        premise: rw.nextRead.premise,
        people: rw.nextRead.featured.flatMap((id) => (state.entities[id] ? [state.entities[id].name] : [])),
        // The world page begins the ask on opening (rules.ts startAskOf, startCastOf), for the people the suggestion features.
        href: `/w/${worldSlug}?ask=short&cast=${encodeURIComponent(JSON.stringify({ default: "leads-present", presence: Object.fromEntries(rw.nextRead.featured.map((id) => [id, "featured"])) }))}`,
      }
    : null;
  return {
    begun: rw.createdAt,
    stories: [...stories.values()],
    changeCount: ops.length,
    newerEdition: newer !== null,
    dropped: rw.dropped.map((d) => ({ line: d.text, reason: d.reason, story: known.get(d.storyId)?.title ?? null, chapter: d.chapter })),
    next,
  };
}

/** The worlds the reader has a world of their own in, to link to from Your books: only worlds that are open as they now stand. */
export async function yourWorlds(db: Db, readerId: string): Promise<{ slug: string; name: string }[]> {
  const mine = await db.selectFrom("reader_world").select("world_id").where("reader_id", "=", readerId).where("ended_at", "is", null).execute();
  if (!mine.length) return [];
  const ids = new Set(mine.map((m) => m.world_id));
  return (await readySlugged(db)).filter((w) => ids.has(w.id)).map((w) => ({ slug: w.slug, name: w.name }));
}
