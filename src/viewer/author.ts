// What an author's front page and sign-off sheet read beyond the map: the book's own facts, the questions still open, a
// test opening to set the looks in, and what is missing before a world can be marked ready. Server code only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import type { InvariantSnapshot, Rating } from "@/src/world/operations";
import { getFlagged } from "./review";
import type { OwnerScope } from "./queries";

/** The books a world is made of, as an author who brought them in would say it. */
export async function getFront(db: Db, worldId: string) {
  const works = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.title", "work.author", "work.rights_basis", "work.created_at", "work.report"])
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.in_world_order")
    .execute();
  return works.map((w) => ({
    title: w.title,
    author: w.author,
    rightsBasis: w.rights_basis,
    broughtIn: w.created_at,
    words: Number((w.report as { paragraphWords?: number } | null)?.paragraphWords ?? 0),
  }));
}

/** What the author said about the rights, in a sentence. The three answers on the way in map onto two stored values. */
export function rightsSentence(basis: string): string {
  if (basis === "public_domain_us") return "You said it’s in the public domain in the United States.";
  if (basis === "uploader_confirmed") return "You said you wrote it or have the rights holder’s written permission.";
  return "The rights basis recorded for it is “" + basis + "”.";
}

/** Questions waiting for an answer: what a check doubted, and changes proposed that nobody has decided. */
export async function openQuestions(db: Db, worldId: string): Promise<number> {
  const [flagged, pending] = await Promise.all([
    getFlagged(db, worldId),
    db
      .selectFrom("proposal")
      .innerJoin("builder_run", "builder_run.id", "proposal.run_id")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("proposal.world_id", "=", worldId)
      .where("builder_run.stage", "=", "edit")
      .where("proposal.status", "=", "pending")
      .executeTakeFirstOrThrow(),
  ]);
  return flagged.length + Number(pending.n);
}

/** What every story keeps true: the invariants the author has confirmed, and how many more are only proposed. */
export async function getAlwaysTrue(db: Db, worldId: string) {
  const row = await db.selectFrom("world_derived").select("invariants").where("world_id", "=", worldId).executeTakeFirst();
  const all = Object.values((row?.invariants ?? {}) as unknown as Record<string, InvariantSnapshot>);
  return { confirmed: all.filter((i) => i.confirmed), proposed: all.filter((i) => !i.confirmed).length };
}

export interface TestOpening {
  /** Where the words come from: a story told in this world, or the book itself when none has been. */
  from: "story" | "book";
  title: string;
  at: Date | null;
  paragraphs: string[];
}

const OPENING_MAX = 640;

/** The first paragraph, and the second if both together stay short. */
function shortOpening(paragraphs: string[]): string[] {
  const [first, second] = paragraphs;
  if (!first) return [];
  return second && first.length + second.length <= OPENING_MAX ? [first, second] : [first];
}

/**
 * The words to set each look in: the opening of a real story told in this world if there is one, else a short run
 * of the book's own paragraphs.
 */
export async function testOpening(db: Db, worldId: string): Promise<TestOpening | null> {
  const chapter = await db
    .selectFrom("story_chapter")
    .innerJoin("story", "story.id", "story_chapter.story_id")
    .select(["story_chapter.title", "story_chapter.paragraphs", "story_chapter.created_at"])
    .where("story.world_id", "=", worldId)
    .where("story_chapter.number", "=", 1)
    .where("story_chapter.branch", "=", "")
    .where("story_chapter.complete", "=", true)
    .where("story_chapter.error", "is", null)
    .orderBy("story_chapter.created_at")
    .limit(1)
    .executeTakeFirst();
  const told = shortOpening(((chapter?.paragraphs ?? []) as string[]).filter((p) => p.trim()));
  if (chapter && told.length) return { from: "story", title: chapter.title, at: chapter.created_at, paragraphs: told };

  const blocks = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .innerJoin("work", "work.id", "block.work_id")
    .select(["block.text", "work.title"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .where(sql<number>`length(block.text)`, ">=", 160)
    .where(sql<number>`length(block.text)`, "<=", OPENING_MAX)
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .limit(2)
    .execute();
  if (!blocks.length) return null;
  return { from: "book", title: blocks[0].title, at: null, paragraphs: shortOpening(blocks.map((b) => b.text)) };
}

/** Why a world cannot yet be marked ready, in the author's words; null when nothing is missing. */
export function missingBeforeReady(chosen: { look: boolean; rating: Rating | null }): string | null {
  if (!chosen.look && !chosen.rating) return "Choose the page and a rating first.";
  if (!chosen.look) return "Choose the page first.";
  if (!chosen.rating) return "Choose a rating first.";
  return null;
}

const SOFTENERS = /\b(no|not|never|without|none|mild|mildly|minimal|restrained|indirect|indirectly|implied|implicit|rare|rarely|little|absent|avoids?|avoided|free of|brief|briefly|light|lightly)\b/i;
const STRONG = /\b(graphic|explicit|extreme|gory|gore|erotic|pervasive|sexual violence|torture|strong (language|profanity|sexual))\b/i;
const MATURE = /\b(violence|violent|murder|killing|death|sexual|sensual|profanity|swearing|drug|drugs|abuse|suicide|disturbing|war)\b/i;

/**
 * A suggestion for the rating, read from the builder's drafted content note: sentences that name strong content
 * without a softening word push it up. Only a starting point; the author chooses.
 */
export function suggestRating(note: string | undefined): Rating | null {
  if (!note?.trim()) return null;
  const loud = note.split(/(?<=[.;!?])\s+/).filter((sentence) => !SOFTENERS.test(sentence));
  if (loud.some((s) => STRONG.test(s))) return "adults";
  if (loud.some((s) => MATURE.test(s))) return "teens";
  return "everyone";
}

/** A book's title and author as brought in. */
export async function workTitle(db: Db, workId: string) {
  return db.selectFrom("work").select(["title", "author"]).where("id", "=", workId).executeTakeFirst();
}

/** Books whose reading is not finished and not abandoned, newest first, so an author who closed the page can come back to one. */
export async function listBuilds(db: Db, scope: OwnerScope) {
  return db
    .selectFrom("build_job")
    .innerJoin("work", "work.id", "build_job.work_id")
    .select(["build_job.id", "build_job.status", "build_job.world_id", "build_job.created_at", "work.title"])
    .where("build_job.status", "in", ["queued", "running", "paused", "failed"])
    .$if(scope !== "all", (q) => q.where("work.owner_id", "=", (scope as { ownerId: string }).ownerId))
    .orderBy("build_job.created_at", "desc")
    .execute();
}

/**
 * Whether a book's own text may be shown at all: a public-domain book's always, an uploaded manuscript's only where editing is
 * on, and then only to its owner or an admin (src/auth/access.ts decides that; this is the switch's half).
 */
export const sourceServable = (rightsBasis: string, editing: boolean) => editing || rightsBasis === "public_domain_us";
