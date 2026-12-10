// Removes the worlds and books that eval runs made and left in the local development database: only rows that carry an eval mark
// (world.eval_run, work.eval_run: set when a run creates them), with their entities, facts, operations, stories and reader worlds,
// and a book once no world reads it. A run removes its own when it ends; this is for the ones a run that was killed left. Nothing
// is removed by its name: a world that is called like a fixture and was not made by a run is left alone. Refuses any database that
// is not on this machine, and the cloud database whatever its address (src/db/local-only.ts).
//
//   npm run eval:clean
import { cleanEval } from "@/eval/runner/clean";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";

async function main() {
  const url = lockToLocalDatabase();
  const db = createDb(url);
  try {
    const removed = await cleanEval(db);
    console.log(`removed ${removed.worlds} eval world${removed.worlds === 1 ? "" : "s"} and ${removed.works} book${removed.works === 1 ? "" : "s"}`);
  } finally {
    await db.destroy();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
