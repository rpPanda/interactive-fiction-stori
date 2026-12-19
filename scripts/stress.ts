// The S2 stress run. Makes model calls (Luna; about $1 for 100 chapters), so it needs --max-usd <n>: every paid call (chapters,
// checks, plant scoring) is admitted against that dollar cap (stressBudget, eval/stress/run.ts). The cap counts what the model calls
// recorded since this run began have cost, in the database the run uses, from every key owner. A --resume run counts from its own
// start, so the earlier chapters' cost is not counted again. No call starts once that spend reaches 80% of the cap, or when its worst
// case would pass the cap, and a call with no recorded cost stops the run. A halt ends the run where it stands, keeps what was written
// and exits 2 with the line to go on. Stated limits: an embedding request (about $0.000001 each) is counted in the ledger but not
// stopped before it runs, so the overshoot is the embeddings between two admissions; and run one stress run at a time per database,
// since each run admits against its own reservations only.
// npm run stress -- --max-usd <n> [--chapters 100] [--resume <storyId>] [--plants <file>] [--old-plants <file>] [--guard-plants <file>] [--narrow-plants <file>] [--world "<name>"]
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
import { requireCap } from "@/eval/runner/run";
import { checkPlants, ledgerSince, PlantSet, runStart, runStress, STOP_LINE, stressBudget, type PlantResult } from "@/eval/stress/run";
import { Script, writeScript } from "@/eval/stress/script";
import { BuildHalt, withBudget } from "@/src/llm/budget";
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
      "max-usd": { type: "string" },
      plants: { type: "string", default: "eval/stress/plants/669842ce-v2.json" },
      "old-plants": { type: "string", default: "eval/stress/plants/669842ce-run2.json" },
      "guard-plants": { type: "string", default: "eval/stress/plants/669842ce-guard.json" },
      "narrow-plants": { type: "string", default: "eval/stress/plants/669842ce-narrow.json" },
      world: { type: "string", default: "The Adventures of Sherlock Holmes" },
      checker: { type: "string", default: "independent" },
    },
  });
  // A paid run has a dollar cap, or it does not run: refused before a key is read or the database is opened.
  const capUsd = requireCap(values["max-usd"]);
  if (values.checker !== "independent" && values.checker !== "production") throw new Error("--checker is independent or production");
  const grader = values.checker === "independent" ? graderConfig() : null;
  if (grader && !grader.independent) console.warn(`warning: the checker ${grader.provider}/${grader.model} is of production's own family`);
  const stopTelemetry = startTelemetry("edition-of-one-stress");
  const db = createDb();
  try {
    // Read once, on the database's clock: the cap counts the calls recorded from here on.
    const since = await runStart(db);
    const budget = stressBudget(db, capUsd, since);
    const asChecker = <T>(work: () => Promise<T>) => withBudget(budget, () => (grader ? withKeyScope(graderScope(grader), work) : work()));
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirstOrThrow();
    const chapters = Number(values.chapters);
    let script: Script;
    if (existsSync(SCRIPT_FILE)) script = Script.parse(JSON.parse(await readFile(SCRIPT_FILE, "utf8")));
    else {
      script = await withBudget(budget, () => writeScript(db, 100));
      await writeFile(SCRIPT_FILE, `${JSON.stringify(script, null, 2)}\n`);
      console.log(`script written: ${script.beats.length} beats`);
    }
    const started = Date.now();
    const run = await withBudget(budget, () =>
      runStress(db, world.id, script, {
        chapters,
        resume: values.resume,
        budget,
        onChapter: (r, id) =>
          console.log(
            `${String(r.number).padStart(3)}  ${r.error ?? `${r.words} words, ${r.facts} facts${r.repaired ? `, ${r.repaired} repaired` : ""}${r.remembered ? "" : ", NOT REMEMBERED"}`}  ${r.findings.length ? `CONTRADICTIONS ${r.findings.map((f) => `${f.factId}: "${f.quote}"`).join("; ")}` : ""}  $${r.costUsd.toFixed(4)}  [${id.slice(0, 8)}]`,
          ),
      }),
    );
    const found = run.results.flatMap((r) => r.findings.map((f) => ({ chapter: r.number, ...f })));
    const complete = run.results.filter((r) => !r.error && r.remembered).length;
    // A halt by the cap, the stop line or a call with no cost: what was written is kept, and the line says how to go on.
    const stopped = async () => {
      const halt = budget.halt;
      if (!halt) return false;
      const { usd, unpriced } = await ledgerSince(db, since);
      const why = unpriced
        ? "a call without a price since the start, so its cost is unknown and spend counts as the cap"
        : halt.reason === "cap"
          ? `the cap of $${capUsd} would be passed by the next call`
          : `spend reached the stop line, ${STOP_LINE * 100}% of the $${capUsd} cap`;
      console.log(
        `\nSTOPPED: ${why}. ${complete} of ${chapters} chapters remembered, $${(unpriced ? capUsd : usd).toFixed(3)} counted from this run's start. Story ${run.storyId} is kept; to go on, raise --max-usd and run: npm run stress -- --resume ${run.storyId} --chapters ${chapters} --max-usd <n>`,
      );
      process.exitCode = 2;
      return true;
    };
    if (await stopped()) return;
    const plantSet = PlantSet.parse(JSON.parse(await readFile(values.plants!, "utf8")));
    const tally = (r: PlantResult[]) => ({ planted: r.length, found: r.filter((x) => x.caught).length, results: r });
    const planted = tally(await asChecker(() => checkPlants(db, plantSet, `stress/${run.storyId}/plants`, { budget })));
    // The set used before 9 December, scored the same way, so a change of plants is visible next to the gate's.
    // What check prompt v5's exemption must still catch, scored apart from the gate.
    const guardPlants = tally(await asChecker(async () => checkPlants(db, PlantSet.parse(JSON.parse(await readFile(values["guard-plants"]!, "utf8"))), `stress/${run.storyId}/guard-plants`, { budget })));
    // The narrow check's kinds (a change off the page, words credited to the wrong person), reported apart from the gate.
    const narrowPlants = tally(await asChecker(async () => checkPlants(db, PlantSet.parse(JSON.parse(await readFile(values["narrow-plants"]!, "utf8"))), `stress/${run.storyId}/narrow-plants`, { budget })));
    const oldPlants = tally(await asChecker(async () => checkPlants(db, PlantSet.parse(JSON.parse(await readFile(values["old-plants"]!, "utf8"))), `stress/${run.storyId}/old-plants`, { budget })));
    if (await stopped()) return;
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
  // A halt that reaches the top (outside the run's own stages) still exits 2.
  process.exitCode = error instanceof BuildHalt ? 2 : 1;
});
