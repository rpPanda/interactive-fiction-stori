// Usage: npx tsx scripts/write-you.ts [--again]
// Writes the front page's "you" (src/story/you.ts) for each title on the shelves that has none: titles written since have theirs from
// the shelf. --again writes every one afresh.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { listedTitles } from "@/src/story/titles";
import { writeYou } from "@/src/story/you";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { again: { type: "boolean" } } });
  const db = createDb();
  try {
    await Promise.all(
      (await listedTitles(db)).map(async (t) => {
        if (t.you && !values.again) return;
        const you = await writeYou(db, t.planId, values.again);
        console.log(you ? `${t.title}: ${you.who} ${you.where}. ${you.now} [${you.act}]` : `${t.title}: none written`);
      }),
    );
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
