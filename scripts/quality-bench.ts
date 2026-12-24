import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { requireCap } from "@/eval/runner/run";
import { runBenchStories, type BenchStoryFile } from "@/eval/story-quality/bench/run";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { getPack } from "@/src/packs";
import { allRoutes, describePlan } from "@/src/story/headless";
import { TELLING_MODES } from "@/src/story/plan";
import { planStory } from "@/src/story/planner";
import { recentPlans } from "@/src/story/recent";
import { Settings } from "@/src/story/state";
import { CANONS, DEFAULT_CANON, DEFAULT_GENRE, LENGTHS, type Length } from "@/src/story/terms";
import { loadWorldMaterial } from "@/src/story/world";
import { startTelemetry } from "@/src/telemetry";

const qualityRoot = path.join(os.homedir(), ".opencode", "plan", "story-quality");

function wholeNumber(name: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} is a positive whole number`);
  return value;
}

async function plan(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      world: { type: "string" },
      name: { type: "string" },
      about: { type: "string", default: "" },
      tone: { type: "string", default: "tense" },
      person: { type: "string", default: "third" },
      mode: { type: "string" },
      canon: { type: "string" },
      genre: { type: "string", default: DEFAULT_GENRE },
      length: { type: "string", default: "short" },
      out: { type: "string" },
    },
  });
  if (!values.world || !values.name) throw new Error("plan requires --world and --name");
  if (!LENGTHS.includes(values.length as Length)) throw new Error(`--length is ${LENGTHS.join(", ")}`);
  if (values.canon && !CANONS.includes(values.canon as (typeof CANONS)[number])) throw new Error(`--canon is ${CANONS.join(", ")}`);
  const mode = values.mode ? TELLING_MODES.find((item) => item === values.mode) : undefined;
  if (values.mode && !mode) throw new Error(`--mode is one of ${TELLING_MODES.join(", ")}`);
  if (!getPack("genre", values.genre)) throw new Error(`--genre is not an installed genre: ${values.genre}`);

  const length = values.length as Length;
  const id = randomUUID();
  const outputPath = values.out ?? path.join(qualityRoot, "stories", `${id}.json`);
  const stopTelemetry = startTelemetry("edition-of-one-quality-bench-plan");
  const db = createDb();
  try {
    const world = await db
      .selectFrom("world")
      .select("id")
      .where("name", "=", values.world)
      .where("archived_at", "is", null)
      .executeTakeFirst();
    if (!world) throw new Error(`No world named "${values.world}"`);
    const settings = Settings.parse({
      protagonist: { name: values.name, about: values.about },
      tone: values.tone,
      person: values.person,
      canon: values.canon ?? DEFAULT_CANON,
      length,
      outputCheck: true,
    });
    const result = await planStory(
      db,
      {
        world: await loadWorldMaterial(db, world.id),
        settings,
        recent: await recentPlans(db, world.id),
        ...(mode ? { mode } : {}),
        ...(length === "short" ? {} : { length }),
        ...(values.genre === DEFAULT_GENRE ? {} : { genre: values.genre }),
      },
      `quality-bench/plan/${id}`,
    );
    const benchStory: BenchStoryFile = {
      id,
      world: world.id,
      plan: result.ok ? result.plan : null,
      settings,
      route: [],
      ...(!result.ok ? { problems: result.problems } : {}),
    };
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(benchStory, null, 2)}\n`, { flag: "wx" });
    if (result.ok) {
      if (result.plan.acts.length > 4) console.log(describePlan(result.plan, settings));
      else for (const route of allRoutes(result.plan, settings).routes) console.log(`  ${route.actions.join(" → ").padEnd(50)} ${route.ending}`);
      console.log(`saved ${outputPath}`);
    } else {
      console.error(`plan refused: ${result.problems.join("; ")}`);
      console.error(`saved the refusal and problems to ${outputPath}`);
      process.exitCode = 1;
    }
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

async function run(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      "max-usd": { type: "string" },
      chapters: { type: "string" },
      story: { type: "string" },
      out: { type: "string" },
    },
  });
  const maxUsd = requireCap(values["max-usd"]);
  if (values.story && positionals.length) throw new Error("give story files as positionals or use --story <file>, not both");
  const storyFiles = values.story ? [values.story] : positionals;
  if (!storyFiles.length) throw new Error("run needs a story file path (or paths)");
  const chapters = values.chapters ? wholeNumber("chapters", values.chapters) : undefined;
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
  const outputDirectory = values.out ?? path.join(qualityRoot, "runs", runId);
  const stopTelemetry = startTelemetry("edition-of-one-quality-bench-run");
  const db = createDb();
  try {
    const records = await runBenchStories(db, storyFiles, { maxUsd, outputDirectory, ...(chapters ? { chapters } : {}) });
    for (const record of records) {
      console.log(`${record.storyId}: ${record.chaptersFinished} chapters, ${record.words} words, $${record.costUsd.toFixed(3)}${record.failure ? `, failed: ${record.failure}` : ""}`);
    }
    console.log(`saved ${path.join(outputDirectory, "run.json")}`);
    if (records.some((record) => record.failure)) process.exitCode = 1;
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

function requireQualityDatabase(url: string) {
  const database = decodeURIComponent(new URL(url).pathname.slice(1));
  if (database !== "eoo_quality") throw new Error("the quality bench only uses the eoo_quality scratch database");
}

async function main() {
  const databaseUrl = lockToLocalDatabase();
  const [command, ...args] = process.argv.slice(2);
  if (command === "plan" || command === "run") requireQualityDatabase(databaseUrl);
  if (command === "plan") return plan(args);
  if (command === "run") return run(args);
  throw new Error("usage: npx tsx scripts/quality-bench.ts plan|run [options]");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
