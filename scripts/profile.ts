// Usage: npm run profile -- --world <world id> [--force] [--budget 16000] [--concurrency 6]
// Drafts the world's profile, voice and devices from its books, each line with the passages behind it.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { draftProfile } from "@/src/builder/profile/run";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-profile");
  const { values } = parseArgs({
    options: { world: { type: "string" }, force: { type: "boolean" }, budget: { type: "string" }, concurrency: { type: "string" } },
  });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const existing = await db.selectFrom("world_profile").select("profile").where("world_id", "=", values.world).executeTakeFirst();
    if (existing && Object.keys(existing.profile as object).length && !values.force) {
      throw new Error("this world already has a profile; pass --force to draft over it (the old lines stay in the log)");
    }
    const report = await draftProfile(db, {
      worldId: values.world,
      budgetTokens: values.budget ? Number(values.budget) : undefined,
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
      log: (m) => console.log(m),
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
