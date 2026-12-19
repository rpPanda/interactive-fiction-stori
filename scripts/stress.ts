// The S2 stress run. Makes model calls (Luna; about $1 for 100 chapters).
// npm run stress -- [--chapters 100] [--resume <storyId>] [--plants <file>] [--old-plants <file>] [--guard-plants <file>] [--narrow-plants <file>] [--world "<name>"]
// --resume goes on from a run that stopped: its story is in the database, and the chapters it finished are kept, not written or checked again.
// Every chapter is checked by the two general checks and the narrow one (src/story/memory/record.ts), and every plant set by the same three.
// The plant sets measure the checker, so they run it on another model family than production's (--checker independent, the
// default; src/quality/cascade.ts, QUALITY_GRADER names the model): the production checker scoring itself would share its blind spots.
// --checker production keeps the old self-scoring, for a run that must compare with the earlier ones.
// (writes the script once to eval/stress/script.json; the plant sets are fixed files, committed before a run)
import { lockToLocalDatabase } from "@/src/db/local-only";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { checkPlants, PlantSet, runStress, type PlantResult } from "@/eval/stress/run";
import { Script, writeScript } from "@/eval/stress/script";
import { withKeyScope } from "@/src/llm/scope";
import { graderConfig, graderScope } from "@/src/quality/cascade";
import { startTelemetry } from "@/src/telemetry";

const SCRIPT_FILE = "eval/stress/script.json";
/** Planted contradictions the checker must find. */
const PLANT_FIND_RATE = 0.8;
const GATE_PLANTS = 10;
const GATE_CHAPTERS = 100;

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      chapters: { type: "string", default: "100" },
      resume: { type: "string" },
      plants: { type: "string", default: "eval/stress/plants/669842ce-v2.json" },
      "old-plants": { type: "string", default: "eval/stress/plants/669842ce-run2.json" },
      "guard-plants": { type: "string", default: "eval/stress/plants/669842ce-guard.json" },
      "narrow-plants": { type: "string", default: "eval/stress/plants/669842ce-narrow.json" },
      world: { type: "string", default: "The Adventures of Sherlock Holmes" },
      checker: { type: "string", default: "independent" },
    },
  });
  if (values.checker !== "independent" && values.checker !== "production") throw new Error("--checker is independent or production");
  const grader = values.checker === "independent" ? graderConfig() : null;
  if (grader && !grader.independent) console.warn(`warning: the checker ${grader.provider}/${grader.model} is of production's own family`);
  const asChecker = <T>(work: () => Promise<T>) => (grader ? withKeyScope(graderScope(grader), work) : work());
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
      resume: values.resume,
      onChapter: (r, id) =>
        console.log(
          `${String(r.number).padStart(3)}  ${r.error ?? `${r.words} words, ${r.facts} facts${r.repaired ? `, ${r.repaired} repaired` : ""}${r.remembered ? "" : ", NOT REMEMBERED"}`}  ${r.findings.length ? `CONTRADICTIONS ${r.findings.map((f) => `${f.factId}: "${f.quote}"`).join("; ")}` : ""}  $${r.costUsd.toFixed(4)}  [${id.slice(0, 8)}]`,
        ),
    });
    const found = run.results.flatMap((r) => r.findings.map((f) => ({ chapter: r.number, ...f })));
    const complete = run.results.filter((r) => !r.error && r.remembered).length;
    const plantSet = PlantSet.parse(JSON.parse(await readFile(values.plants!, "utf8")));
    const tally = (r: PlantResult[]) => ({ planted: r.length, found: r.filter((x) => x.caught).length, results: r });
    const planted = tally(await asChecker(() => checkPlants(db, plantSet, `stress/${run.storyId}/plants`)));
    // The set used before 9 December, scored the same way, so a change of plants is visible next to the gate's.
    // What check prompt v5's exemption must still catch, scored apart from the gate.
    const guardPlants = tally(await asChecker(async () => checkPlants(db, PlantSet.parse(JSON.parse(await readFile(values["guard-plants"]!, "utf8"))), `stress/${run.storyId}/guard-plants`)));
    // The narrow check's kinds (a change off the page, words credited to the wrong person), reported apart from the gate.
    const narrowPlants = tally(await asChecker(async () => checkPlants(db, PlantSet.parse(JSON.parse(await readFile(values["narrow-plants"]!, "utf8"))), `stress/${run.storyId}/narrow-plants`)));
    const oldPlants = tally(await asChecker(async () => checkPlants(db, PlantSet.parse(JSON.parse(await readFile(values["old-plants"]!, "utf8"))), `stress/${run.storyId}/old-plants`)));
    // The gate (plan, S2): every chapter written, checked and recorded with nothing the checker still finds, and the
    // checker shown to catch most contradictions planted on purpose.
    // Only the full script with a full set of ten plants, covering event, detail and status, can pass; anything else is a
    // smoke run. checkPlants refuses a set with repeated, retired or mislabelled targets.
    const kinds = new Set(plantSet.plants.map((p) => p.kind));
    const gate = chapters >= GATE_CHAPTERS && chapters === script.beats.length && planted.planted === GATE_PLANTS && kinds.size === 3;
    const pass = gate && complete === chapters && found.length === 0 && planted.found >= PLANT_FIND_RATE * GATE_PLANTS;
    const report = {
      gate,
      pass,
      storyId: run.storyId,
      chapters: run.results.length,
      complete,
      repaired: run.results.reduce((n, r) => n + r.repaired, 0),
      contradictions: found,
      facts: run.results.reduce((n, r) => n + r.facts, 0),
      plantSet: values.plants,
      plantChecker: grader ? `${grader.provider}/${grader.model}` : "production",
      planted,
      oldPlants: { file: values["old-plants"], ...oldPlants },
      guardPlants: { file: values["guard-plants"], ...guardPlants },
      narrowPlants: { file: values["narrow-plants"], ...narrowPlants },
      costUsd: run.results.reduce((n, r) => n + r.costUsd, 0),
      minutes: Math.round((Date.now() - started) / 60_000),
    };
    // Only gate runs are kept as reports.
    if (gate) await mkdir("eval/stress/runs", { recursive: true });
    if (gate) await writeFile(`eval/stress/runs/${new Date().toISOString().slice(0, 10)}-${run.storyId.slice(0, 8)}.json`, `${JSON.stringify({ ...report, results: run.results }, null, 2)}\n`);
    console.log(
      `\n${gate ? (pass ? "PASS" : "FAIL") : "SMOKE RUN, NOT THE GATE"}: ${complete} of ${chapters} chapters remembered, ${report.repaired} contradictions repaired, ${found.length} left, ${report.facts} facts, $${report.costUsd.toFixed(3)}, ${report.minutes} min`,
    );
    {
      console.log(`plants (${values.plants}), checked by ${report.plantChecker}: ${planted.found} of ${planted.planted} caught`);
      for (const m of planted.results.filter((x) => !x.caught)) console.log(`  missed ${m.kind} ${m.factId}: ${m.sentence}`);
      console.log(`old plants (${values["old-plants"]}): ${oldPlants.found} of ${oldPlants.planted} caught`);
      console.log(`guard plants (${values["guard-plants"]}): ${guardPlants.found} of ${guardPlants.planted} caught`);
      for (const m of guardPlants.results.filter((x) => !x.caught)) console.log(`  missed guard ${m.kind} ${m.factId}: ${m.sentence}`);
      console.log(`narrow plants (${values["narrow-plants"]}): ${narrowPlants.found} of ${narrowPlants.planted} caught`);
      for (const m of narrowPlants.results.filter((x) => !x.caught)) console.log(`  missed narrow ${m.slip ?? m.kind} ${m.factId}: ${m.sentence}`);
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
