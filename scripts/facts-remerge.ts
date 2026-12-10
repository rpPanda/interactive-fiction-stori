// Usage: npm run facts:remerge -- --world <world id> --run <facts run id> [--dry-run]
//        npm run facts:remerge -- --world <world id> --undo <re-merge run id>
// Decides a facts run's outcome again from its stored calls, after its checks or merge changed, and changes the world by
// the difference, as builder edits. No model calls. --dry-run shows the difference and changes nothing; --undo puts back
// the world, the proposals and the run's report as they were before that re-merge.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { remergeFacts, undoRemerge } from "@/src/builder/facts/remerge";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" }, run: { type: "string" }, undo: { type: "string" }, "dry-run": { type: "boolean" } } });
  if (!values.world || (!values.run && !values.undo)) throw new Error("--world <id> and --run <facts run id> (or --undo <re-merge id>) are required");
  const db = createDb();
  try {
    if (values.undo) {
      const { seqs } = await undoRemerge(db, values.world, values.undo);
      console.log(`undone: ${seqs.length} operations written`);
      return;
    }
    const { lines, previous, left, ...report } = await remergeFacts(db, { worldId: values.world, runId: values.run!, dryRun: values["dry-run"], log: (m) => console.log(m) });
    for (const line of lines) console.log(line);
    console.log(JSON.stringify({ ...report, proposalsChanged: previous.proposals.length, proposalsLeft: left.proposals.length }, null, 2));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
