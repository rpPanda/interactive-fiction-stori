// Usage: npm run relationships -- --world <world id> [--parts 1,13,34] [--reuse-run <run id>[,<run id>...]] [--force] [--concurrency 6]
// Extracts how characters regard each other, part by part, checks the evidence, and applies what passes.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { extractRelationships } from "@/src/builder/relationships/run";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-relationships");
  const { values } = parseArgs({
    options: {
      world: { type: "string" },
      parts: { type: "string" },
      "reuse-run": { type: "string" },
      force: { type: "boolean" },
      concurrency: { type: "string" },
    },
  });
  if (!values.world) throw new Error("--world <id> is required");
  const parts = values.parts?.split(",").map((p) => {
    const n = Number(p.trim());
    if (!Number.isInteger(n) || n < 1) throw new Error(`--parts takes part numbers, such as 1,13,34; got "${p}"`);
    return n;
  });
  const db = createDb();
  try {
    const report = await extractRelationships(db, {
      worldId: values.world,
      parts,
      reuseRunIds: values["reuse-run"]?.split(",").map((r) => r.trim()).filter(Boolean),
      force: values.force,
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
      log: (m) => console.log(m),
    });
    const { byUnit, ...summary } = report;
    console.log(JSON.stringify(summary, null, 2));
    console.log(`${byUnit.length} units; per unit in the run's report`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
