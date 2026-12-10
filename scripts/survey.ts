// Usage: npm run survey -- --work <slug> [--name <world name>] [--reuse-run <run id>] [--budget 16000] [--concurrency 6] [--out report.json]
// Creates a new world from one ingested work and runs the survey into it.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { runSurvey } from "@/src/builder/survey/run";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-survey");
  const { values } = parseArgs({
    options: {
      work: { type: "string" },
      name: { type: "string" },
      "reuse-run": { type: "string" },
      budget: { type: "string" },
      concurrency: { type: "string" },
      out: { type: "string" },
    },
  });
  if (!values.work) throw new Error("--work <slug> is required");
  const db = createDb();
  try {
    const work = await db.selectFrom("work").select(["id", "title"]).where("slug", "=", values.work).executeTakeFirstOrThrow();
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: values.name ?? work.title }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: work.id, publication_order: 1, in_world_order: 1 }).execute();
    console.log(`world ${worldId}`);

    const report = await runSurvey(db, {
      worldId,
      reuseRunId: values["reuse-run"],
      budgetTokens: values.budget ? Number(values.budget) : undefined,
      concurrency: values.concurrency ? Number(values.concurrency) : undefined,
      log: (m) => console.log(m),
    });
    if (values.out) await writeFile(values.out, JSON.stringify(report, null, 2));
    const { droppedList, ...aliasSummary } = report.aliases;
    console.log(JSON.stringify({ ...report, aliases: aliasSummary }, null, 2));
    console.log(`dropped aliases: ${droppedList.length} (full list in the report)`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
