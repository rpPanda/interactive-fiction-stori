// Tops up a world's shelf of titles through the service's budgeted path: each plan and each first chapter is reserved
// against the day's limit like any other paid work. Makes model calls (about $0.05 and 3 minutes a plan, about $0.03 a
// first chapter).
// npm run plan-pool -- (--world "<world name>" | --world-id <id>) [--count 3]
import { parseArgs } from "node:util";
import { eligibleTitles } from "@/src/story/titles";
import { refillPool, storyDb } from "@/src/story/service";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" }, "world-id": { type: "string" }, count: { type: "string", default: "3" } } });
  if (!values.world && !values["world-id"]) throw new Error("--world or --world-id is required");
  const stopTelemetry = startTelemetry("edition-of-one-plan-pool");
  const db = storyDb();
  try {
    const world = await db
      .selectFrom("world")
      .select(["id", "name"])
      .$call((q) => (values["world-id"] ? q.where("id", "=", values["world-id"]) : q.where("name", "=", values.world!)))
      .where("archived_at", "is", null)
      .executeTakeFirst();
    if (!world) throw new Error(`No world ${values["world-id"] ? `with id ${values["world-id"]}` : `named "${values.world}"`}`);
    await refillPool(world.id, Number(values.count));
    console.log(`${await eligibleTitles(db, world.id)} titles listed or being written for ${world.name}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
