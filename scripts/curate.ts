// Usage: npm run curate -- --world <world id> --file curation/<work>.json
// Applies a reviewer's decisions to a world as curator-layer operations, then rewrites its projections.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { CurationFile, curationOperations } from "@/src/world/curation";
import { loadOperations } from "@/src/world/log";
import { applyEditsInTransaction } from "@/src/world/edits";
import { apply, replay, stateHash } from "@/src/world/reducer";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" }, file: { type: "string" } } });
  if (!values.world || !values.file) throw new Error("--world <id> and --file <path> are required");
  const file = CurationFile.parse(JSON.parse(await readFile(values.file, "utf8")));
  const db = createDb();
  try {
    const state = replay(await loadOperations(db, values.world));
    const bodies = curationOperations(state, file, (s, body) => apply(s, { id: "preview", seq: s.seq + 1, body, layer: "curator", actor: "preview", proposalId: null }));
    // Through the same locked checks as an edit in the viewer: a review file cannot do what a form could not.
    const result = await db.transaction().execute(async (trx) => {
      const applied = await applyEditsInTransaction(trx, values.world!, bodies, `curator:${file.reviewer}`);
      // All or nothing: one refused decision leaves the world as it was.
      if (applied.rejected.length) throw new Error(`rejected: ${JSON.stringify(applied.rejected)}`);
      return applied;
    });
    const hash = stateHash(result.state);
    console.log(`applied ${result.applied.length} curator operations; state ${hash.slice(0, 16)}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
