// The release gates (plan/book-engine J8), measured from model_call and held to the limits in gates.json:
// cost per chapter and per act break, p95 time to the first paragraph and to an act plan, retry rate per stage.
// Exits non-zero when a gate is over its limit. A gate with too few samples is "no-data", which does not fail unless --require-data.
// npm run gates -- [--days 7] [--story <id>] [--thresholds gates.json] [--require-data] [--json]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { checkGates, describeMeasures, loadActTimings, loadChapterWaits, loadGateRows, measure, Thresholds } from "@/src/quality/gates";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: { days: { type: "string" }, story: { type: "string" }, thresholds: { type: "string", default: "gates.json" }, "require-data": { type: "boolean", default: false }, json: { type: "boolean", default: false } },
  });
  const thresholds = Thresholds.parse(JSON.parse(await readFile(values.thresholds!, "utf8")));
  const days = values.days === undefined ? thresholds.windowDays : Number(values.days);
  if (!Number.isFinite(days) || days <= 0) throw new Error("--days is a positive number");
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const db = createDb();
  try {
    const measures = measure(await loadGateRows(db, since, values.story), await loadActTimings(db, since, values.story), await loadChapterWaits(db, since, values.story), new Date());
    const results = checkGates(measures, thresholds);
    if (values.json) console.log(JSON.stringify({ since, measures, results }, null, 2));
    else {
      console.log(`gates over the last ${days} days${values.story ? ` of story ${values.story}` : ""}`);
      for (const r of results) console.log(`${r.status.toUpperCase().padEnd(7)} ${r.label.padEnd(44)} ${r.status === "no-data" ? `n=${r.n} (needs ${thresholds.minSamples})` : `${r.value < 10 ? r.value.toFixed(3) : Math.round(r.value)} against ${r.limit}, n=${r.n}`}${r.note ? `; ${r.note}` : ""}`);
      for (const line of describeMeasures(measures)) console.log(`        ${line}`);
    }
    const failed = results.filter((r) => r.status === "fail");
    const missing = values["require-data"] ? results.filter((r) => r.status === "no-data" && !r.id.startsWith("retryRate.")) : [];
    if (failed.length || missing.length) {
      console.error(`${failed.length} gate(s) over their limit${missing.length ? `, ${missing.length} without data` : ""}`);
      process.exitCode = 1;
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
