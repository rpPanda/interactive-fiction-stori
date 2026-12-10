// Reader bots with prose: each temperament plays a story to its end, every chapter it reads is graded, and a review
// proposes changes from what was found. Makes model calls (about $0.25 a story, plus grading and review).
// npm run bot-run -- [--temperaments cautious,reckless] [--plan file.json] [--review]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { createDb } from "@/src/db";
import { botChoose, TEMPERAMENTS, type Temperament } from "@/src/story/bots";
import { gradeChapter } from "@/src/story/grade";
import { keepWriting, makeChoice, startStory } from "@/src/story/play";
import { gatherEvidence, proposalsPage, review } from "@/src/story/review";
import { loadStory } from "@/src/story/store";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      temperaments: { type: "string", default: TEMPERAMENTS.join(",") },
      plan: { type: "string" },
      world: { type: "string", default: "The Adventures of Sherlock Holmes" },
      review: { type: "boolean", default: false },
      stories: { type: "string" },
    },
  });
  const stopTelemetry = startTelemetry("edition-of-one-bots");
  const db = createDb();
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirstOrThrow();
    const { plan, settings } = values.plan ? JSON.parse(await readFile(values.plan, "utf8")) : { plan: PLAN, settings: SETTINGS };
    const storyIds: string[] = values.stories ? values.stories.split(",") : [];
    if (!values.stories) {
      const runs = (values.temperaments!.split(",") as Temperament[]).map(async (t) => {
        const storyId = await startStory(db, world.id, plan, settings);
        for (;;) {
          await keepWriting(db, storyId);
          const state = await loadStory(db, storyId);
          await gradeChapter(db, storyId, state.chapter, state.chosen.at(-1)?.action ?? "", plan);
          if (state.ending) break;
          const offered = (state.offered[state.chapter] ?? []).map((c) => c.action);
          await makeChoice(db, storyId, botChoose(t, state, offered));
        }
        const end = await loadStory(db, storyId);
        console.log(`${t.padEnd(14)} ${end.ending} in ${end.chapter} chapters: ${end.chosen.map((c) => c.action).join(" → ")}  [${storyId}]`);
        return storyId;
      });
      storyIds.push(...(await Promise.all(runs)));
    }
    if (values.review) {
      const evidence = await gatherEvidence(db, storyIds);
      const output = await review(db, evidence, `review/${Date.now()}`);
      if (output) {
        await mkdir("eval/review", { recursive: true });
        const file = `eval/review/${new Date().toISOString().slice(0, 10)}-${storyIds[0].slice(0, 8)}.md`;
        await writeFile(file, proposalsPage(output, evidence, storyIds));
        console.log(`${output.proposals.length} proposals in ${file}`);
      }
    }
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
