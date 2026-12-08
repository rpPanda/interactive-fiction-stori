import { createDb } from "@/src/db";
import { migrateToLatest } from "@/src/db/migrate";

async function main() {
  const db = createDb();
  try {
    const applied = await migrateToLatest(db);
    console.log(applied.length ? `applied: ${applied.join(", ")}` : "database is up to date");
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
