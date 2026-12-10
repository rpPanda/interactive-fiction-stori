// Usage: npm run facts -- --world <world id> [--parts 1,13,34] [--reuse-run <run id>[,<run id>...]] [--concurrency 6]
// Extracts events, facts and knowledge, part by part, checks the evidence, merges the facts, and applies what passes.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { extractFacts } from "@/src/builder/facts/run";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-facts");
  const { values } = parseArgs({
    options: {
      world: { type: "string" },
      parts: { type: "string" },
      "reuse-run": { type: "string" },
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
    const report = await extractFacts(db, {
      worldId: values.world,
      parts,
      reuseRunIds: values["reuse-run"]?.split(",").map((r) => r.trim()).filter(Boolean),
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
      log: (m) => console.log(m),
    });
    const { coverage, ...summary } = report;
    console.log(JSON.stringify(summary, null, 2));
    console.log(`${coverage.length} units; coverage per unit in the run's report`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
