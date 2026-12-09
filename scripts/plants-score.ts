// Scores fixed plant sets with the current check, without a stress run. Makes model calls (Luna; about a cent a plant).
// npm run -s plants-score -- <set.json> [<set.json> ...]
import { readFile } from "node:fs/promises";
import { createDb } from "@/src/db";
import { checkPlants, PlantSet } from "@/eval/stress/run";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  const stopTelemetry = startTelemetry("edition-of-one-plants-score");
  const db = createDb();
  try {
    for (const file of process.argv.slice(2)) {
      const set = PlantSet.parse(JSON.parse(await readFile(file, "utf8")));
      const results = await checkPlants(db, set, `plants-score/${Date.now()}`);
      console.log(`${file}: ${results.filter((r) => r.caught).length} of ${results.length} caught`);
      for (const r of results) console.log(`  ${r.caught ? "caught" : "MISSED"} ${r.kind} ${r.factId}`);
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
