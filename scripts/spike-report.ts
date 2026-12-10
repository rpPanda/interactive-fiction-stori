// Reads the A7 queue spike's heartbeats from the cloud database, read-only, and says how long the queue consumer ran.
//   bash -c 'source scripts/cloud/env.sh && npm run spike:report'           the last few runs
//   bash -c 'source scripts/cloud/env.sh && npm run spike:report -- <run id>'
// CLOUD_DATABASE_URL is the direct connection string from ~/.config/ifstori/deploy.env. Steps in docs/DEPLOY.md, "Queue time limit (A7)".
import { sql } from "kysely";
import { createDb } from "@/src/db";
import { describeRun, summarize, type BeatRow } from "@/src/spike/report";

const RECENT_RUNS = 3;

async function main() {
  const url = process.env.CLOUD_DATABASE_URL;
  if (!url) throw new Error("CLOUD_DATABASE_URL is not set: source scripts/cloud/env.sh first");
  const [runId] = process.argv.slice(2).filter((a) => a !== "--");
  const db = createDb(url);
  try {
    const rows = await db.transaction().execute(async (trx) => {
      await sql`set transaction read only`.execute(trx);
      const wanted = runId
        ? trx.selectFrom("queue_spike_beat").selectAll().where("run_id", "=", runId)
        : trx
            .selectFrom("queue_spike_beat")
            .selectAll()
            .where("run_id", "in", trx.selectFrom("queue_spike_beat").select("run_id").groupBy("run_id").orderBy(sql`min(beat_at)`, "desc").limit(RECENT_RUNS));
      return (await wanted.orderBy("beat_at").execute()) satisfies BeatRow[];
    });
    const runs = summarize(rows);
    if (!runs.length) console.log(runId ? `No heartbeats for run ${runId}.` : "No heartbeats yet: start the spike first (npm run spike:queue).");
    for (const run of runs) console.log(describeRun(run).join("\n"));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
