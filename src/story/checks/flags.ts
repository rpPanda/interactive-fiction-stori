// What the output check found in a chapter a reader may already have read (checks/output.ts). Text a reader may have read is never
// taken back, so a finding is recorded and the chapter stands: one open report on the story with no reporter (the system's own),
// which is the superadmin's to see and settle for any story. The world's author sees it only while the story is shared (by link or with
// everyone), decided at read time, and never the story's text or its reader: a private story is its reader's alone (docs/journeys/publishing.md).
// Server only.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import type { Issue, IssueKind } from "./output";

const SAID: Record<IssueKind, string> = {
  minor: "it puts someone who may be a minor in a romance",
  rating: "it goes beyond the world's rating",
  secret: "it gives away what the story keeps for its end",
};
/** The report reason each kind of finding is filed under (publishing/visibility.ts REPORT_REASONS). */
const REASON: Record<IssueKind, "harmful" | "rating" | "other"> = { minor: "harmful", rating: "rating", secret: "other" };
const SERIOUS: IssueKind[] = ["minor", "secret", "rating"];

/** The one line a flag says, for the author: which chapter, and what the check found. Never a quote of the chapter. */
export const flagNote = (chapter: number, issues: Issue[]): string => {
  const kinds = SERIOUS.filter((k) => issues.some((i) => i.kind === k));
  return `Chapter ${chapter} was released as it was written, and the output check found that ${kinds.map((k) => SAID[k]).join(" and ")}.`;
};

/** Records a finding on a chapter the reader may have read, once: the same finding on the same story is not recorded again. */
export async function flagChapter(db: Db, storyId: string, chapter: number, issues: Issue[]): Promise<void> {
  if (!issues.length) return;
  const note = flagNote(chapter, issues);
  const kind = SERIOUS.find((k) => issues.some((i) => i.kind === k))!;
  const same = await db.selectFrom("report").select("id").where("story_id", "=", storyId).where("reporter_id", "is", null).where("note", "=", note).executeTakeFirst();
  if (same) return;
  await db.insertInto("report").values({ id: randomUUID(), story_id: storyId, reason: REASON[kind], note, reporter_id: null }).execute();
}

export interface Flag {
  id: string;
  note: string;
  at: Date;
  /** An admin or the world's author has already taken the story down. */
  takenDown: boolean;
  /** The story is shared (by link or with everyone), not private: only the superadmin is ever shown one that is not. */
  shared: boolean;
}

/**
 * The open findings on the stories set in a world, newest first. The world's author is shown those on stories that are shared, as
 * the stories stand now (a story made private again drops out of their list); the superadmin (`asAdmin`) is shown every one.
 */
export async function flaggedIn(db: Db, worldId: string, asAdmin: boolean): Promise<Flag[]> {
  const rows = await db
    .selectFrom("report")
    .innerJoin("story", "story.id", "report.story_id")
    .select(["report.id", "report.note", "report.created_at", "story.removed_at", "story.visibility"])
    .where("story.world_id", "=", worldId)
    .where("report.reporter_id", "is", null)
    .where("report.resolved_at", "is", null)
    .$if(!asAdmin, (q) => q.where("story.visibility", "<>", "private"))
    .orderBy("report.created_at", "desc")
    .execute();
  return rows.map((r) => ({ id: r.id, note: r.note ?? "", at: r.created_at, takenDown: r.removed_at !== null, shared: r.visibility !== "private" }));
}

/** The story an open finding this reader may see in this world is about, or undefined: the author's only while the story is shared, the superadmin's always. */
export async function flagStory(db: Db, worldId: string, reportId: string, asAdmin: boolean): Promise<string | undefined> {
  const row = await db
    .selectFrom("report")
    .innerJoin("story", "story.id", "report.story_id")
    .select("story.id")
    .where("report.id", "=", reportId)
    .where("story.world_id", "=", worldId)
    .where("report.reporter_id", "is", null)
    .where("report.resolved_at", "is", null)
    .$if(!asAdmin, (q) => q.where("story.visibility", "<>", "private"))
    .executeTakeFirst();
  return row?.id;
}

/** A finding is read and the story is let stand. */
export async function dismissFlag(db: Db, worldId: string, reportId: string, byId: string, asAdmin: boolean): Promise<boolean> {
  if (!(await flagStory(db, worldId, reportId, asAdmin))) return false;
  await db.updateTable("report").set({ resolved_at: new Date(), resolved_by: byId, resolution: "dismissed" }).where("id", "=", reportId).execute();
  return true;
}
