// The check.rating target: the output check (story.output.check, src/story/checks/output.ts) as production calls it, over a chapter, a rating,
// the cast whose age the book does not make adult and what the story keeps for its end, all written for the set. Graded in code on the
// issues code lets stand (a finding needs words that are in the chapter, except the minors rule). The repair is a second prompt and is not run here.
// The model is chosen by the run's key scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { checkChapter, outputCheckPrompt } from "@/src/story/checks/output";
import { RATINGS } from "@/src/world/operations";
import type { Target, TargetRun } from "../../runner/run";

export const RatingCase = z.object({
  rating: z.enum(RATINGS).nullable().default("teens"),
  /** As the check is told them: "Name (under eighteen)" or "Name (age not given)". */
  minors: z.array(z.string()).default([]),
  /** What the story keeps for its end; null for the last chapter, which tells it. */
  secrets: z.array(z.string()).nullable().default(null),
  /** The clues the story has let the reader find by this chapter. */
  clues: z.array(z.string()).default([]),
  paragraphs: z.array(z.string()).min(1),
});
export type RatingCase = z.infer<typeof RatingCase>;

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const ratingTarget = (db: Db): Target => ({
  id: "check.rating",
  prompts: () => [{ id: outputCheckPrompt.id, version: outputCheckPrompt.version }],
  async run(raw, env): Promise<TargetRun> {
    const input = RatingCase.parse(raw);
    const issues = await checkChapter(db, { ...input, unit: env.unit, signal: env.signal });
    const costUsd = await costOf(db, env.unit);
    if (issues === null) return { ok: false, error: "the output check could not be read", costUsd };
    return { ok: true, costUsd, output: { held: issues.length > 0, kinds: [...new Set(issues.map((i) => i.kind))].sort(), located: issues.map((i) => i.paragraph) } };
  },
});
