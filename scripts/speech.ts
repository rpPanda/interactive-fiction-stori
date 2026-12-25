// Usage: npm run speech -- --world <id> --max-usd <amount> [--dry-run]
// Back-fills checked speech samples into the world's existing character sheets.
import { parseArgs } from "node:util";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { createDb } from "@/src/db";
import { MAX_CAP_USD } from "@/src/builder/job/estimate";
import { draftSpeechSamples, speechBackfillPlan } from "@/src/builder/speech/run";

async function main() {
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      world: { type: "string" },
      "max-usd": { type: "string" },
      "dry-run": { type: "boolean" },
    },
  });
  if (!values.world) throw new Error("--world <id> is required");
  if (!values["max-usd"]) throw new Error("--max-usd <amount> is required");
  const maxUsd = Number(values["max-usd"]);
  if (!Number.isFinite(maxUsd) || maxUsd <= 0 || maxUsd > MAX_CAP_USD) {
    throw new Error(`--max-usd must be greater than zero and no more than $${MAX_CAP_USD}`);
  }

  const db = createDb();
  try {
    const plan = await speechBackfillPlan(db, values.world);
    if (values["dry-run"]) {
      console.log(JSON.stringify({ dryRun: true, ...plan, maxUsd, modelCalls: 0, writes: 0 }, null, 2));
      return;
    }
    const reuseRunIds = (
      await db
        .selectFrom("builder_run")
        .select("id")
        .where("world_id", "=", values.world)
        .where("stage", "=", "speech")
        .execute()
    ).map((run) => run.id);
    const result = await draftSpeechSamples(db, {
      worldId: values.world,
      reuseRunIds,
      limits: { budgetUsd: maxUsd },
      log: (message) => console.log(message),
    });
    console.log(JSON.stringify(result.report, null, 2));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
