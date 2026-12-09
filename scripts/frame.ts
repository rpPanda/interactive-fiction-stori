// Usage: npm run frame -- --world <world id> [--reuse-run <run id>[,...]] [--concurrency 6]
// Drafts the world's own link types and its rules from its books. Run before npm run facts.
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { draftFrame } from "@/src/builder/frame/run";

async function main() {
  const stopTelemetry = startTelemetry("edition-of-one-frame");
  const { values } = parseArgs({ options: { world: { type: "string" }, "reuse-run": { type: "string" }, concurrency: { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const report = await draftFrame(db, {
      worldId: values.world,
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
