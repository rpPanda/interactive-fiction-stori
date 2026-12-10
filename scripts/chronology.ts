// Usage: npm run chronology -- --world <world id> [--reuse-run <run id>[,...]]
// Places each event the book tells after the fact into story order. Run after npm run facts.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { placeRecalled } from "@/src/builder/facts/order";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" }, "reuse-run": { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    await placeRecalled(db, { worldId: values.world, reuseRunIds: values["reuse-run"]?.split(",").map((r) => r.trim()).filter(Boolean), log: (m) => console.log(m) });
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
