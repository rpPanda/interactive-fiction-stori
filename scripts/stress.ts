// The S2 stress run. Makes model calls (Luna; about $1 for 100 chapters).
// npm run stress -- [--chapters 100] [--plant 10] [--world "<name>"]   (writes the script once to eval/stress/script.json)
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { plantAndCheck, runStress } from "@/eval/stress/run";
import { Script, writeScript } from "@/eval/stress/script";
import { startTelemetry } from "@/src/telemetry";

const SCRIPT_FILE = "eval/stress/script.json";
/** Planted contradictions the checker must find. */
const PLANT_FIND_RATE = 0.8;
const GATE_PLANTS = 10;
const GATE_CHAPTERS = 100;

async function main() {
  const { values } = parseArgs({
    options: {
      chapters: { type: "string", default: "100" },
      plant: { type: "string", default: "10" },
      world: { type: "string", default: "The Adventures of Sherlock Holmes" },
    },
  });
  const stopTelemetry = startTelemetry("edition-of-one-stress");
  const db = createDb();
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirstOrThrow();
    const chapters = Number(values.chapters);
    let script: Script;
    if (existsSync(SCRIPT_FILE)) script = Script.parse(JSON.parse(await readFile(SCRIPT_FILE, "utf8")));
    else {
      script = await writeScript(db, 100);
      await writeFile(SCRIPT_FILE, `${JSON.stringify(script, null, 2)}\n`);
      console.log(`script written: ${script.beats.length} beats`);
    }
    const started = Date.now();
    const run = await runStress(db, world.id, script, {
      chapters,
      onChapter: (r, id) =>
        console.log(
          `${String(r.number).padStart(3)}  ${r.error ?? `${r.words} words, ${r.facts} facts${r.repaired ? `, ${r.repaired} repaired` : ""}${r.remembered ? "" : ", NOT REMEMBERED"}`}  ${r.findings.length ? `CONTRADICTIONS ${r.findings.map((f) => `${f.factId}: "${f.quote}"`).join("; ")}` : ""}  $${r.costUsd.toFixed(4)}  [${id.slice(0, 8)}]`,
        ),
    });
    const found = run.results.flatMap((r) => r.findings.map((f) => ({ chapter: r.number, ...f })));
    const complete = run.results.filter((r) => !r.error && r.remembered).length;
    const plant = Number(values.plant);
    const planted = plant > 0 ? await plantAndCheck(db, run.storyId, plant) : null;
    // The gate (plan, S2): every chapter written, checked and recorded with nothing the checker still finds, and the
    // checker shown to catch most contradictions planted on purpose.
    // Only the full script with the full set of plants can pass; anything shorter is a smoke run.
    const gate = chapters >= GATE_CHAPTERS && chapters === script.beats.length && plant >= GATE_PLANTS;
    const pass = gate && complete === chapters && found.length === 0 && planted !== null && planted.planted === plant && planted.found >= PLANT_FIND_RATE * plant;
    const report = {
      gate,
      pass,
      storyId: run.storyId,
      chapters: run.results.length,
      complete,
      repaired: run.results.reduce((n, r) => n + r.repaired, 0),
      contradictions: found,
      facts: run.results.reduce((n, r) => n + r.facts, 0),
      planted,
      costUsd: run.results.reduce((n, r) => n + r.costUsd, 0),
      minutes: Math.round((Date.now() - started) / 60_000),
    };
    // Only gate runs are kept as reports.
    if (gate) await mkdir("eval/stress/runs", { recursive: true });
    if (gate) await writeFile(`eval/stress/runs/${new Date().toISOString().slice(0, 10)}-${run.storyId.slice(0, 8)}.json`, `${JSON.stringify({ ...report, results: run.results }, null, 2)}\n`);
    console.log(
      `\n${gate ? (pass ? "PASS" : "FAIL") : "SMOKE RUN, NOT THE GATE"}: ${complete} of ${chapters} chapters remembered, ${report.repaired} contradictions repaired, ${found.length} left, ${report.facts} facts, $${report.costUsd.toFixed(3)}, ${report.minutes} min`,
    );
    if (planted) {
      console.log(`planted ${planted.planted}, checker found ${planted.found}`);
      for (const m of planted.misses) console.log(`  missed: ${m}`);
    }
    if (gate && !pass) process.exitCode = 1;
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
