import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { loadStoryOperations } from "./store";
import { replayStory, StoryOperationRejected, type StoryState } from "./state";

export const MILESTONE_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const StoryId = z.uuid();

const MilestoneInput = z.discriminatedUnion("kind", [
  z.object({ storyId: StoryId, kind: z.literal("started"), chapter: z.literal(0) }).strict(),
  z
    .object({
      storyId: StoryId,
      kind: z.literal("page_seen"),
      chapter: z.number().int().min(1),
      elapsedMs: z.number().int().min(0).max(600_000).optional(),
    })
    .strict(),
  z.object({ storyId: StoryId, kind: z.literal("chosen"), chapter: z.number().int().min(1) }).strict(),
  z.object({ storyId: StoryId, kind: z.literal("finished"), chapter: z.literal(0) }).strict(),
  z.object({ storyId: StoryId, kind: z.literal("feedback"), chapter: z.literal(0), answer: z.enum(["yes", "maybe", "no"]) }).strict(),
]);

export type ReadingMilestoneInput = z.infer<typeof MilestoneInput>;
type ReadingMilestone = ReadingMilestoneInput extends infer Input
  ? Input extends { storyId: string }
    ? Omit<Input, "storyId">
    : never
  : never;

export function parseReadingMilestone(input: unknown): ReadingMilestoneInput | null {
  const parsed = MilestoneInput.safeParse(input);
  return parsed.success ? parsed.data : null;
}

function reachable(state: StoryState, milestone: ReadingMilestone): boolean {
  if (!state.plan) return false;
  const chapterCount = state.plan.acts.length;

  if (milestone.kind === "started") return true;
  if (milestone.kind === "finished" || milestone.kind === "feedback") return state.ending !== null;
  if (milestone.chapter > chapterCount) return false;

  if (milestone.kind === "chosen") {
    const chosen = state.chosen.find((choice) => choice.after === milestone.chapter);
    return Boolean(chosen && state.offered[milestone.chapter]?.some((choice) => choice.action === chosen.action));
  }

  return (
    milestone.chapter <= state.chapter &&
    (milestone.chapter === 1 || state.chosen.some((choice) => choice.after === milestone.chapter - 1))
  );
}

async function hasReadablePage(db: Db, storyId: string, state: StoryState, chapter: number): Promise<boolean> {
  const branch = chapter === 1 ? "" : state.chosen.find((choice) => choice.after === chapter - 1)?.action;
  if (branch === undefined) return false;
  const row = await db
    .selectFrom("story_chapter")
    .select("paragraphs")
    .where("story_id", "=", storyId)
    .where("number", "=", chapter)
    .where("branch", "=", branch)
    .executeTakeFirst();
  return Array.isArray(row?.paragraphs) && row.paragraphs.some((paragraph) => typeof paragraph === "string" && paragraph.trim().length > 0);
}

async function hasCompletedFinalChapter(db: Db, storyId: string, state: StoryState): Promise<boolean> {
  if (!state.ending) return false;
  const choice = state.chosen.find((item) => item.after === state.chapter - 1);
  if (!choice) return false;

  const chapter = await db
    .selectFrom("story_chapter")
    .select(["complete", "error"])
    .where("story_id", "=", storyId)
    .where("number", "=", state.chapter)
    .where("branch", "=", choice.action)
    .executeTakeFirst();
  return Boolean(chapter?.complete && chapter.error === null);
}

export async function recordMilestone(db: Db, storyId: string, milestone: ReadingMilestone): Promise<boolean> {
  let state: StoryState;
  try {
    state = replayStory(await loadStoryOperations(db, storyId));
  } catch (error) {
    if (error instanceof StoryOperationRejected) return false;
    throw error;
  }

  if (!reachable(state, milestone)) return false;
  if (
    (milestone.kind === "finished" || milestone.kind === "feedback") &&
    !(await hasCompletedFinalChapter(db, storyId, state))
  ) {
    return false;
  }
  if (milestone.kind === "page_seen" && !(await hasReadablePage(db, storyId, state, milestone.chapter))) return false;

  const story = milestone.kind === "started"
    ? await db.selectFrom("story").select("created_at").where("id", "=", storyId).executeTakeFirst()
    : undefined;
  if (milestone.kind === "started" && !story) return false;
  if (
    story &&
    story.created_at.getTime() < Date.now() - MILESTONE_RETENTION_DAYS * DAY_MS
  ) {
    return false;
  }

  const values = {
    story_id: storyId,
    kind: milestone.kind,
    chapter: milestone.chapter,
    elapsed_ms: milestone.kind === "page_seen" ? (milestone.elapsedMs ?? null) : null,
    answer: milestone.kind === "feedback" ? milestone.answer : null,
    ...(story ? { created_at: story.created_at } : {}),
  };
  const insert = db.insertInto("reading_milestone").values(values);
  if (milestone.kind === "feedback") {
    await insert
      .onConflict((conflict) =>
        conflict.columns(["story_id", "kind", "chapter"]).doUpdateSet({ answer: sql`excluded.answer` }),
      )
      .execute();
  } else {
    await insert.onConflict((conflict) => conflict.columns(["story_id", "kind", "chapter"]).doNothing()).execute();
  }
  return true;
}

export async function pruneMilestones(
  db: Db,
  { olderThanDays = MILESTONE_RETENTION_DAYS, now = new Date() }: { olderThanDays?: number; now?: Date } = {},
): Promise<number> {
  const cutoff = new Date(now.getTime() - olderThanDays * DAY_MS);
  const deleted = await db.deleteFrom("reading_milestone").where("created_at", "<", cutoff).executeTakeFirst();
  return Number(deleted.numDeletedRows);
}
