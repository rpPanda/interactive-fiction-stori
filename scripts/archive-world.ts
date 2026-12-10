// Usage: npm run world:archive -- <world id> [<world id> ...]
// Hides worlds from the viewer. Their operation logs and stored model outputs stay.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { createDb } from "@/src/db";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const ids = process.argv.slice(2);
  if (!ids.length) throw new Error("usage: world:archive <world id> [...]");
  const db = createDb();
  try {
    const rows = await db
      .updateTable("world")
      .set({ archived_at: new Date() })
      .where("id", "in", ids)
      .where("archived_at", "is", null)
      .returning(["id", "name"])
      .execute();
    for (const r of rows) console.log(`archived ${r.id} ${r.name}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
