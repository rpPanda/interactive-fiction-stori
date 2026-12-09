// Usage: npm run world:copy -- --world <world id> --name <new name>
// A new world with the same books and the same operations, replayed in order: a free copy to try a stage on.
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { appendOperations, loadOperations } from "@/src/world/log";
import { writeProjections } from "@/src/world/projection";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" }, name: { type: "string" } } });
  if (!values.world || !values.name) throw new Error("--world <id> and --name <name> are required");
  const db = createDb();
  try {
    const sources = await db.selectFrom("world_source").selectAll().where("world_id", "=", values.world).execute();
    if (!sources.length) throw new Error(`no world ${values.world}`);
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: values.name }).execute();
    await db.insertInto("world_source").values(sources.map((s) => ({ ...s, world_id: worldId }))).execute();
    const ops = await loadOperations(db, values.world);
    const result = await appendOperations(
      db,
      worldId,
      ops.map((o) => ({ body: o.body, layer: o.layer, actor: o.actor })),
    );
    if (result.rejected.length) throw new Error(`rejected: ${JSON.stringify(result.rejected)}`);
    const { hash } = await writeProjections(db, worldId);
    console.log(`world ${worldId}: ${result.applied.length} operations; state ${hash.slice(0, 16)}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
