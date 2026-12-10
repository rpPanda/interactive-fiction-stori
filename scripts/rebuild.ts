// Usage: npm run rebuild -- <world id>
// Replays a world's operation log and rewrites its projections. Prints the state hash.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { createDb } from "@/src/db";
import { writeProjections } from "@/src/world/projection";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const worldId = process.argv[2];
  if (!worldId) throw new Error("usage: rebuild <world id>");
  const db = createDb();
  try {
    const { state, hash } = await writeProjections(db, worldId);
    console.log(`replayed ${state.seq} operations; state ${hash}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
