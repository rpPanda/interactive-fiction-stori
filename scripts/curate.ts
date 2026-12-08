// Usage: npm run curate -- --world <world id> --file curation/<work>.json
// Applies a reviewer's decisions to a world as curator-layer operations, then rewrites its projections.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { CurationFile, curationOperations } from "@/src/world/curation";
import { appendOperations, loadOperations } from "@/src/world/log";
import { writeProjections } from "@/src/world/projection";
import { apply, replay } from "@/src/world/reducer";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" }, file: { type: "string" } } });
  if (!values.world || !values.file) throw new Error("--world <id> and --file <path> are required");
  const file = CurationFile.parse(JSON.parse(await readFile(values.file, "utf8")));
  const db = createDb();
  try {
    const state = replay(await loadOperations(db, values.world));
    const bodies = curationOperations(state, file, (s, body) => apply(s, { id: "preview", seq: s.seq + 1, body, layer: "curator", actor: "preview", proposalId: null }));
    const result = await appendOperations(
      db,
      values.world,
      bodies.map((body) => ({ body, layer: "curator", actor: `curator:${file.reviewer}` })),
    );
    if (result.rejected.length) throw new Error(`rejected: ${JSON.stringify(result.rejected)}`);
    const { hash } = await writeProjections(db, values.world);
    console.log(`applied ${result.applied.length} curator operations; state ${hash.slice(0, 16)}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
