// What the output check found in a chapter a reader may already have read (checks/output.ts). Text a reader may have read is never
// taken back, so a finding is recorded and the chapter stands: one open report on the story with no reporter (the system's own),
// which the world's author sees on the title desk without the story's text or its reader, and settles by dismissing it or taking the
// story down. Server only.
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
}

/** The open findings on the stories set in a world, newest first: for its author's review. */
export async function flaggedIn(db: Db, worldId: string): Promise<Flag[]> {
  const rows = await db
    .selectFrom("report")
    .innerJoin("story", "story.id", "report.story_id")
    .select(["report.id", "report.note", "report.created_at", "story.removed_at"])
    .where("story.world_id", "=", worldId)
    .where("report.reporter_id", "is", null)
    .where("report.resolved_at", "is", null)
    .orderBy("report.created_at", "desc")
    .execute();
  return rows.map((r) => ({ id: r.id, note: r.note ?? "", at: r.created_at, takenDown: r.removed_at !== null }));
}

/** The story an open finding in this world is about, or undefined. */
export async function flagStory(db: Db, worldId: string, reportId: string): Promise<string | undefined> {
  const row = await db
    .selectFrom("report")
    .innerJoin("story", "story.id", "report.story_id")
    .select("story.id")
    .where("report.id", "=", reportId)
    .where("story.world_id", "=", worldId)
    .where("report.reporter_id", "is", null)
    .where("report.resolved_at", "is", null)
    .executeTakeFirst();
  return row?.id;
}

/** The author has read a finding and lets the story stand. */
export async function dismissFlag(db: Db, worldId: string, reportId: string, byId: string): Promise<boolean> {
  if (!(await flagStory(db, worldId, reportId))) return false;
  await db.updateTable("report").set({ resolved_at: new Date(), resolved_by: byId, resolution: "dismissed" }).where("id", "=", reportId).execute();
  return true;
}
