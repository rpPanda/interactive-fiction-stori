// Usage: npm run stays -- --world <world id> [--parts 1,13,34] [--reuse-run <run id>[,<run id>...]] [--concurrency 6]
// Closes "is at" and "lives at" facts the book ends off-page: one call per part asks which of the stays holding there it
// ends; an ending that passes its checks closes the stay at that part, a doubted one goes to Review. Run after facts
// has read every part (its proposals are stored in the facts stage, unit "stays:..."), and once: a second run proposes
// the same doubted endings again.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { endStays } from "@/src/builder/facts/stays";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-stays");
  const { values } = parseArgs({ options: { world: { type: "string" }, parts: { type: "string" }, "reuse-run": { type: "string" }, concurrency: { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const parts = values.parts?.split(",").map((p) => {
    const n = Number(p.trim());
    if (!Number.isInteger(n) || n < 1) throw new Error(`--parts takes part numbers, such as 1,13,34; got "${p}"`);
    return n;
  });
  const db = createDb();
  try {
    const { lines, ...report } = await endStays(db, {
      worldId: values.world,
      parts,
      reuseRunIds: values["reuse-run"]?.split(",").map((r) => r.trim()).filter(Boolean),
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
      log: (m) => console.log(m),
    });
    for (const line of lines) console.log(`ended: ${line}`);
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
