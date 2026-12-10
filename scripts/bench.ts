// The prose bench: every test scene written by every candidate writer, saved for blind reading at /bench.
// npm run bench -- [--samples 2] [--scenes client,roylott] [--writers luna-high,sonnet] [--cap 3] [--show client]
//   [--extend eval/prose-bench/runs/<run>.json]  adds the chosen writers to an earlier run, as a new run
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { runBench, sceneContext } from "@/eval/prose-bench/run";
import { SCENES } from "@/eval/prose-bench/fixtures";
import { writerPrompt } from "@/src/story/telling/prompt";
import type { BenchRun } from "@/src/story/bench";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      samples: { type: "string", default: "2" },
      scenes: { type: "string" },
      writers: { type: "string" },
      cap: { type: "string", default: "3" },
      concurrency: { type: "string", default: "4" },
      show: { type: "string" },
      extend: { type: "string" },
    },
  });
  const stopTelemetry = startTelemetry("edition-of-one-bench");
  const db = createDb();
  try {
    if (values.show) {
      const scene = SCENES.find((s) => s.id === values.show);
      if (!scene) throw new Error(`No scene "${values.show}"`);
      const prompt = writerPrompt(await sceneContext(db, scene));
      console.log(`${prompt.system}\n\n----\n\n${prompt.prompt}`);
      console.log(`\n~${Math.round((prompt.system.length + prompt.prompt.length) / 4)} tokens`);
      return;
    }
    await mkdir("eval/prose-bench/runs", { recursive: true });
    const base = values.extend ? (JSON.parse(await readFile(values.extend, "utf8")) as BenchRun) : undefined;
    let file = "";
    const run = await runBench(db, {
      samples: Number(values.samples),
      sceneIds: values.scenes?.split(","),
      writerIds: values.writers?.split(","),
      capUsd: Number(values.cap),
      concurrency: Number(values.concurrency),
      base,
      onProgress: (done, total, spent, o) =>
        console.log(
          `${String(done).padStart(3)}/${total}  ${o.sceneId}/${o.writerId}/${o.sample}  ${o.error ?? `${o.words} words`}  $${o.costUsd.toFixed(4)}  ${(o.latencyMs / 1000).toFixed(1)}s  (spent $${spent.toFixed(3)})`,
        ),
      onSave: async (r) => {
        file = `eval/prose-bench/runs/${r.createdAt.slice(0, 10)}-${r.id.slice(0, 8)}.json`;
        // Written whole, then renamed into place, so a reader never sees half a file.
        await writeFile(`${file}.tmp`, `${JSON.stringify(r, null, 2)}\n`);
        await rename(`${file}.tmp`, file);
      },
    });
    console.log(`\n${run.outputs.length} chapters, $${run.totalCostUsd.toFixed(3)}, saved to ${file}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
