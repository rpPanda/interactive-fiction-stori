import { parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import {
  aggregateCostReport,
  formatCostReport,
  parseCostWindow,
  storyIdFromUnit,
  type CostCall,
  type CostChapter,
  type CostChoice,
  type CostPoolLink,
  type CostStory,
} from "@/src/story/cost-report";

const USAGE = "Usage: npx tsx scripts/report-cost.ts --from YYYY-MM-DD --to YYYY-MM-DD";

const callFields = [
  "id",
  "created_at as createdAt",
  "cost_usd as costUsd",
  "key_owner as keyOwner",
  "stage",
  "unit",
  "attempt",
  "fallback_used as fallbackUsed",
  "cached_input_tokens as cachedInputTokens",
] as const;

async function main(): Promise<void> {
  // Check before parsing arguments or opening a pool; createDb is locked to this local database for the process.
  lockToLocalDatabase();
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    options: {
      from: { type: "string" },
      to: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: false,
    args,
  });
  if (values.help || args.length === 0) {
    console.log(USAGE);
    return;
  }
  if (!values.from || !values.to) throw new Error(USAGE);
  const window = parseCostWindow(values.from, values.to);

  const db = createDb();
  try {
    const report = await db.transaction().execute(async (trx) => {
      await sql`set transaction read only`.execute(trx);

      const calls = (await trx
        .selectFrom("model_call")
        .select([...callFields])
        .where("created_at", ">=", window.from)
        .where("created_at", "<", window.to)
        .orderBy("created_at")
        .orderBy("id")
        .execute()) as CostCall[];
      const callStoryIds = [...new Set(calls.map((call) => storyIdFromUnit(call.unit)).filter((id): id is string => id !== null))];

      let startsQuery = trx
        .selectFrom("story_operation as start")
        .innerJoin("story", "story.id", "start.story_id")
        .select([
          "start.story_id as storyId",
          "start.actor as actor",
          "story.created_at as createdAt",
          sql<string>`coalesce(start.payload #>> '{settings,length}', start.payload #>> '{plan,length}', 'short')`.as("length"),
          sql<number | null>`jsonb_array_length(start.payload #> '{plan,acts}')`.as("targetChapters"),
        ])
        .where("start.kind", "=", "story.start");
      startsQuery = callStoryIds.length
        ? startsQuery.where((eb) =>
            eb.or([
              eb.and([eb("story.created_at", ">=", window.from), eb("story.created_at", "<", window.to)]),
              eb("start.story_id", "in", callStoryIds),
            ]),
          )
        : startsQuery.where("story.created_at", ">=", window.from).where("story.created_at", "<", window.to);
      const stories = (await startsQuery.execute()) as CostStory[];
      const storyIds = [...new Set([...callStoryIds, ...stories.map((story) => story.storyId)])];

      let chapters: CostChapter[] = [];
      let choices: CostChoice[] = [];
      let poolLinks: CostPoolLink[] = [];
      if (storyIds.length) {
        chapters = (await trx
          .selectFrom("story_chapter")
          .select(["story_id as storyId", "number", "branch", "complete", "created_at as createdAt"])
          .where("story_id", "in", storyIds)
          .where("created_at", "<", window.to)
          .execute()) as CostChapter[];
        choices = (await trx
          .selectFrom("story_operation")
          .select([
            "story_id as storyId",
            sql<number>`(payload->>'after')::integer`.as("after"),
            sql<string>`payload->>'action'`.as("action"),
            "created_at as createdAt",
          ])
          .where("kind", "=", "choice.make")
          .where("story_id", "in", storyIds)
          .where("created_at", "<", window.to)
          .execute()) as CostChoice[];
        poolLinks = (await trx
          .selectFrom("story_plan_pool")
          .select([
            "story_id as storyId",
            sql<boolean>`bool_or(begin_key is null)`.as("sharedShelf"),
            sql<boolean>`bool_or(begin_key like 'ask/%')`.as("ask"),
          ])
          .where("story_id", "in", storyIds)
          .groupBy("story_id")
          .execute()) as CostPoolLink[];
      }

      const cohortIds = stories
        .filter((story) => story.actor === "reader" && story.createdAt >= window.from && story.createdAt < window.to)
        .map((story) => story.storyId);
      let cohortCalls: CostCall[] = [];
      if (cohortIds.length) {
        const unitMatches = cohortIds.flatMap((id) => [
          `story/${id}/%`,
          `chronicle/${id}/%`,
          `next-read/${id}`,
          `reflect/${id}`,
        ]);
        cohortCalls = (await trx
          .selectFrom("model_call")
          .select([...callFields])
          .where("created_at", "<", window.to)
          .where((eb) => eb.or(unitMatches.map((pattern) => eb("unit", "like", pattern))))
          .orderBy("created_at")
          .orderBy("id")
          .execute()) as CostCall[];
      }

      return aggregateCostReport({ ...window, calls, cohortCalls, stories, chapters, choices, poolLinks });
    });
    console.log(formatCostReport(report));
  } finally {
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "cost report failed");
  process.exitCode = 1;
});
