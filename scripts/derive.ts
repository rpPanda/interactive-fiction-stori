// Usage: npm run derive -- --world <world id> [--characters 16] [--places 8] [--force] [--reuse-run <run id>[,...]] [--concurrency 6]
// Writes sheets for the entities that matter most, then entry seats, tensions, event dependencies and proposed invariants.
// Run after the facts stage (npm run facts, npm run chronology).
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { derive } from "@/src/builder/derive/run";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-derive");
  const { values } = parseArgs({
    options: {
      world: { type: "string" },
      characters: { type: "string" },
      places: { type: "string" },
      force: { type: "boolean" },
      "reuse-run": { type: "string" },
      concurrency: { type: "string" },
    },
  });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const report = await derive(db, {
      worldId: values.world,
      characters: values.characters ? Number(values.characters) : undefined,
      places: values.places ? Number(values.places) : undefined,
      force: values.force,
      reuseRunIds: values["reuse-run"]?.split(",").map((r) => r.trim()).filter(Boolean),
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
      log: (m) => console.log(m),
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
