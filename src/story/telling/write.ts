// Writes one chapter into storage, whole paragraph by whole paragraph, as the stream completes them. A lease on the
// row lets one writer at a time hold it, and lets a chapter whose writer died be written again.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { namedChoice } from "@/src/llm/providers";
import { Brief } from "@/src/story/brief";
import { loadStory } from "@/src/story/store";
import { loadWorldMaterial, passageTexts } from "@/src/story/world";
import { chapterContext, voicePassageAddresses } from "./context";
import { writerPrompt } from "./prompt";
import { streamProse } from "./stream";
import { typeset } from "./typeset";

const LEASE = "3 minutes";
const MAX_OUTPUT_TOKENS = 16_000;
/** The writer chosen on the bench (eval/prose-bench/verdict-2026-12-09.md). */
export const proseModel = () => namedChoice("openai", "gpt-6.1-terra", "high");

export interface ChapterKey {
  storyId: string;
  number: number;
  /** The action that leads to this chapter, or "" for the first. */
  branch: string;
}

/** Whole paragraphs in text so far: all but the last, unless the text is finished. */
export function wholeParagraphs(text: string, finished: boolean): string[] {
  const parts = text.split(/\n\s*\n/).map((p) => p.trim());
  return (finished ? parts : parts.slice(0, -1)).filter(Boolean).map(typeset);
}

const where = (db: Db, k: ChapterKey) =>
  db.updateTable("story_chapter").where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch);

/** Takes the chapter if nobody holds it and it is not done. False when another writer has it or it is finished. */
async function claim(db: Db, k: ChapterKey): Promise<boolean> {
  const row = await where(db, k)
    .set({ lease_until: sql`now() + ${LEASE}::interval`, paragraphs: JSON.stringify([]), error: null })
    .where("complete", "=", false)
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`now()`)]))
    .returning("number")
    .executeTakeFirst();
  return Boolean(row);
}

/**
 * The text of the chapters before this one, in order, for the writer's story so far. Chapter n was reached by the
 * (n-1)th choice, so chosen must hold the choices up to the chapter before; a chapter written ahead is never among them.
 */
async function storySoFar(db: Db, storyId: string, chosen: { after: number; action: string }[], upTo: number): Promise<string> {
  if (upTo <= 1) return "This is the first chapter.";
  const branches = ["", ...chosen.map((c) => c.action)];
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "title", "paragraphs"])
    .where("story_id", "=", storyId)
    .where("number", "<", upTo)
    .execute();
  return Array.from({ length: upTo - 1 }, (_, i) => {
    const row = rows.find((r) => r.number === i + 1 && r.branch === branches[i]);
    return row ? `Chapter ${i + 1}: ${row.title}\n\n${(row.paragraphs as string[]).join("\n\n")}` : "";
  })
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Writes a chapter that has been planned (its row and brief exist). Returns quietly if another writer holds it or
 * it is already complete. On a failed write the row keeps the error and the lease is let go.
 */
export async function writeChapter(db: Db, k: ChapterKey): Promise<void> {
  if (!(await claim(db, k))) return;
  const row = await db
    .selectFrom("story_chapter")
    .select(["brief"])
    .where("story_id", "=", k.storyId)
    .where("number", "=", k.number)
    .where("branch", "=", k.branch)
    .executeTakeFirstOrThrow();
  const brief = Brief.parse(row.brief);
  const state = await loadStory(db, k.storyId);
  const story = await db.selectFrom("story").select("world_id").where("id", "=", k.storyId).executeTakeFirstOrThrow();
  const world = await loadWorldMaterial(db, story.world_id);
  const ctx = chapterContext(state, brief, world, await passageTexts(db, voicePassageAddresses(world)), await storySoFar(db, k.storyId, state.chosen, k.number));

  let stored = 0;
  const result = await streamProse(db, proseModel(), writerPrompt(ctx), {
    stage: "story-chapter",
    unit: `story/${k.storyId}/${k.number}/${k.branch || "start"}`,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onText: async (text) => {
      const paragraphs = wholeParagraphs(text, false);
      if (paragraphs.length === stored && text) return;
      stored = paragraphs.length;
      await where(db, k).set({ paragraphs: JSON.stringify(paragraphs), lease_until: sql`now() + ${LEASE}::interval` }).execute();
    },
  });
  if (result.error) {
    await where(db, k).set({ error: result.error, lease_until: null }).execute();
    return;
  }
  await where(db, k).set({ paragraphs: JSON.stringify(wholeParagraphs(result.text, true)), complete: true, lease_until: null }).execute();
}
