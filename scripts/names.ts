// Usage: npm run names -- --world <world id> [--dry]
// Mines the given names and surnames of a world's characters (from their names and aliases, splitting off honorifics such
// as Mr, Miss, Dr, Sir, Lady, Captain) and stores them on the world. Code only: no model calls, no cost. --dry prints
// the lists and writes nothing.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { mineWorldNames } from "@/src/builder/names/run";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" }, dry: { type: "boolean" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const report = await mineWorldNames(db, { worldId: values.world, dryRun: values.dry });
    console.log(JSON.stringify(report, null, 2));
    if (!values.dry && !report.stored) console.log("nothing stored: the world already holds these lists");
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
