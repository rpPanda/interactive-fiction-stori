// Deletes reading observations older than the retention (RETENTION_DAYS, M1 step 4) and prints only how many it removed. The
// operator runs it weekly. It reads DATABASE_URL (the local database when that is unset) and takes no arguments.
//   npm run prune:milestones
//   bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run prune:milestones'
import { createDb } from "@/src/db";
import { pruneMilestones } from "@/src/story/milestones";
import { RETENTION_DAYS } from "@/src/story/reading-report";

async function main() {
  // Nothing is deleted when an argument is given: a mistyped flag must not run the default deletion.
  const extra = process.argv.slice(2).filter((arg) => arg !== "--");
  if (extra.length) throw new Error(`prune:milestones takes no arguments, got ${extra.join(" ")}`);
  const db = createDb();
  try {
    console.log(await pruneMilestones(db, { olderThanDays: RETENTION_DAYS }));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
