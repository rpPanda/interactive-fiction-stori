// Usage: npx tsx scripts/material.ts --world <world id> --stage situations|seeds|standings [--dry] [--reuse-run <run id>[,...]]
// Compiles the world's recurring scenes (situations), sifts it for story seeds (seeds) or judges the standing of its major
// pairs (standings), by a small model within the stage's own limits (a deadline, a cap on spending, a cap on each call). What
// it writes waits on the Material page as "proposed" until the author approves it. --dry prints what it would write and writes
// nothing. Run after the facts, relationships and derive stages; never for a reader's world.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { compileSituations } from "@/src/builder/situations/run";
import { siftSeeds } from "@/src/builder/seeds/run";
import { judgeStandings } from "@/src/builder/standings/run";

const STAGES = { situations: compileSituations, seeds: siftSeeds, standings: judgeStandings } as const;

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-material");
  const { values } = parseArgs({ options: { world: { type: "string" }, stage: { type: "string" }, dry: { type: "boolean" }, "reuse-run": { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const stage = values.stage as keyof typeof STAGES;
  if (!Object.hasOwn(STAGES, stage)) throw new Error("--stage must be situations, seeds or standings");
  const db = createDb();
  try {
    const report = await STAGES[stage](db, {
      worldId: values.world,
      dryRun: values.dry,
      reuseRunIds: values["reuse-run"]?.split(",").map((r) => r.trim()).filter(Boolean),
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
