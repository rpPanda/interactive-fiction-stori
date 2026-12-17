// Scores fixed plant sets with the current checks, without a stress run. Makes model calls (Luna; a few cents a set).
// npm run -s plants-score -- [--out <report.json>] [--narrow-only] <set.json> [<set.json> ...]
// Each plant is shown with the checks that caught it: the general checks in turn, then the narrow one.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { checkPlants, PlantSet } from "@/eval/stress/run";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values, positionals } = parseArgs({ options: { out: { type: "string" }, "narrow-only": { type: "boolean", default: false } }, allowPositionals: true });
  const stopTelemetry = startTelemetry("edition-of-one-plants-score");
  const db = createDb();
  try {
    const report: Record<string, unknown> = {};
    for (const file of positionals) {
      const set = PlantSet.parse(JSON.parse(await readFile(file, "utf8")));
      const results = await checkPlants(db, set, `plants-score/${Date.now()}`, { only: values["narrow-only"] ? "narrow" : undefined });
      report[file] = results.map((r) => ({ factId: r.factId, kind: r.kind, slip: r.slip, caught: r.caught, by: r.by, failed: r.failed }));
      console.log(`${file}: ${results.filter((r) => r.caught).length} of ${results.length} caught`);
      for (const r of results) {
        const by = `${r.by.general.map((c) => (c ? "x" : ".")).join("")}|${r.by.narrow ? "x" : "."}`;
        console.log(`  ${r.caught ? "caught" : "MISSED"} ${r.slip ?? r.kind} ${r.factId} [${by}]${r.failed ? " (checks failed twice)" : ""}`);
      }
    }
    if (values.out) await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
