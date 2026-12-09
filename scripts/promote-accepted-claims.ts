// Usage: npm run review:promote -- --world <world id>
// Claims the builder accepted under Review before acceptance counted a party's own account as told (or confirmed a
// claim another speaker makes) are revised to what accepting them makes now, each as its own undoable builder edit.
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { promoteAcceptedClaims } from "@/src/builder/extract/review";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const { changed, skipped } = await promoteAcceptedClaims(db, values.world);
    for (const line of changed) console.log(line);
    for (const line of skipped) console.log(`skipped: ${line}`);
    console.log(`${changed.length} accepted claims now count; ${skipped.length} skipped`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
