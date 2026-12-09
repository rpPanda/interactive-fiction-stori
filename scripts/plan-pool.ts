// Tops up a world's pool of story plans made ahead. Makes model calls (about $0.05 and 3 minutes a plan).
// npm run plan-pool -- (--world "<world name>" | --world-id <id>) [--count 3]
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { fillPool, freePlans } from "@/src/story/pool";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" }, "world-id": { type: "string" }, count: { type: "string", default: "3" } } });
  if (!values.world && !values["world-id"]) throw new Error("--world or --world-id is required");
  const stopTelemetry = startTelemetry("edition-of-one-plan-pool");
  const db = createDb();
  try {
    const world = await db
      .selectFrom("world")
      .select(["id", "name"])
      .$call((q) => (values["world-id"] ? q.where("id", "=", values["world-id"]) : q.where("name", "=", values.world!)))
      .where("archived_at", "is", null)
      .executeTakeFirst();
    if (!world) throw new Error(`No world ${values["world-id"] ? `with id ${values["world-id"]}` : `named "${values.world}"`}`);
    const made = await fillPool(db, world.id, Number(values.count));
    console.log(`made ${made}; ${await freePlans(db, world.id)} free titles for ${world.name}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
