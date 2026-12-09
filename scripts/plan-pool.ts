// Tops up a world's pool of story plans made ahead. Makes model calls (about $0.05 and 3 minutes a plan).
// npm run plan-pool -- --world "<world name>" [--count 2]
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { fillPool, freePlans } from "@/src/story/pool";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" }, count: { type: "string", default: "2" } } });
  if (!values.world) throw new Error("--world is required");
  const stopTelemetry = startTelemetry("edition-of-one-plan-pool");
  const db = createDb();
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirst();
    if (!world) throw new Error(`No world named "${values.world}"`);
    const made = await fillPool(db, world.id, Number(values.count));
    console.log(`made ${made}; ${await freePlans(db, world.id)} free plans for ${values.world}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
