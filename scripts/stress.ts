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

async function main() {
  const { values } = parseArgs({
    options: {
      chapters: { type: "string", default: "100" },
      plant: { type: "string", default: "10" },
      world: { type: "string", default: "The Adventures of Sherlock Holmes" },
      story: { type: "string" },
    },
  });
  const stopTelemetry = startTelemetry("edition-of-one-stress");
  const db = createDb();
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirstOrThrow();
    const chapters = Number(values.chapters);
    let storyId = values.story;
    if (!storyId) {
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
            `${String(r.number).padStart(3)}  ${r.error ?? `${r.words} words, ${r.facts} facts`}  ${r.findings.length ? `CONTRADICTIONS ${r.findings.map((f) => `${f.factId}: "${f.quote}"`).join("; ")}` : ""}  $${r.costUsd.toFixed(4)}  [${id.slice(0, 8)}]`,
          ),
      });
      storyId = run.storyId;
      const found = run.results.flatMap((r) => r.findings.map((f) => ({ chapter: r.number, ...f })));
      const report = {
        storyId,
        chapters: run.results.length,
        contradictions: found,
        facts: run.results.reduce((n, r) => n + r.facts, 0),
        costUsd: run.results.reduce((n, r) => n + r.costUsd, 0),
        minutes: Math.round((Date.now() - started) / 60_000),
      };
      await mkdir("eval/stress/runs", { recursive: true });
      await writeFile(`eval/stress/runs/${new Date().toISOString().slice(0, 10)}-${storyId.slice(0, 8)}.json`, `${JSON.stringify({ ...report, results: run.results }, null, 2)}\n`);
      console.log(`\n${report.chapters} chapters, ${report.facts} facts, ${found.length} contradictions, $${report.costUsd.toFixed(3)}, ${report.minutes} min`);
    }
    if (Number(values.plant) > 0) {
      const planted = await plantAndCheck(db, storyId, Number(values.plant));
      console.log(`planted ${planted.planted}, checker found ${planted.found}`);
      for (const m of planted.misses) console.log(`  missed: ${m}`);
    }
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
