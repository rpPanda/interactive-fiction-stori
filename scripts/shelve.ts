// Puts a finished story on the shelf as a title (src/story/shelf.ts). One small model call for its cover, and its spoiler check.
// npm run shelve -- --story <story id>
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { shelveStory } from "@/src/story/shelf";
import { titlesInWorld } from "@/src/story/titles";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { story: { type: "string" } } });
  if (!values.story) throw new Error("--story is required");
  const stopTelemetry = startTelemetry("edition-of-one-shelve");
  const db = createDb();
  try {
    const result = await shelveStory(db, values.story);
    if (!result.ok) throw new Error(`Not shelved: ${result.reason}`);
    const world = await db.selectFrom("story_plan_pool").select("world_id").where("id", "=", result.planId).executeTakeFirstOrThrow();
    const title = (await titlesInWorld(db, world.world_id)).find((t) => t.planId === result.planId);
    console.log(`${result.fresh ? "shelved" : "already on the shelf"}: ${title ? `${title.title} (/t/${title.slug})` : `plan ${result.planId} (its world is not ready, so it is not shown yet)`}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
