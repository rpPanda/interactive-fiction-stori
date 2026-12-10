// Removes the worlds that eval runs left in the local development database (a name ending "(eval)", with their entities,
// facts, operations, stories and reader worlds), and the fixture book once no world reads it. A run removes its own worlds
// when it ends; this is for the ones a run that was killed left. Refuses any database that is not on this machine, and the
// cloud database whatever its address.
//
//   npm run eval:clean
import { readFileSync } from "node:fs";
import { BOOK, BOOK_FILE } from "@/eval/golden/agent.casting/world";
import { assertLocalDatabase, cleanEval } from "@/eval/runner/clean";
import { sha256 } from "@/src/corpus/parse";
import { createDb, DEFAULT_DATABASE_URL } from "@/src/db";

async function main() {
  const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  assertLocalDatabase(url);
  const db = createDb(url);
  try {
    const removed = await cleanEval(db, { slug: BOOK, fileSha256: sha256(readFileSync(BOOK_FILE, "utf8")) });
    console.log(`removed ${removed.worlds} eval world${removed.worlds === 1 ? "" : "s"}${removed.works ? ` and the fixture book ${BOOK}` : ""}`);
  } finally {
    await db.destroy();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
