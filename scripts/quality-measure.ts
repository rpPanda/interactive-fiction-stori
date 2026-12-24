import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { makeBlindSet, type BlindStory } from "@/eval/story-quality/blind";
import { continuityPrompt, measureContinuity, proseFromStoryMarkdown, type ContinuityFinding } from "@/eval/story-quality/continuity";
import { capBudget, requireCap } from "@/eval/runner/run";
import { requireIndependent } from "@/eval/prose-quality/judge";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { callStructured } from "@/src/llm/call";
import { withBudget } from "@/src/llm/budget";
import { graderChoice, graderConfig } from "@/src/quality/cascade";

const PRIVATE_ROOT = path.join(os.homedir(), ".opencode", "plan", "story-quality");
const USAGE = `Usage:
  npx tsx scripts/quality-measure.ts count --story <story.md> --max-usd <dollars> [--out <private file>]
  npx tsx scripts/quality-measure.ts blind --run <folder> --run <folder> [--seed <text>] [--chapters 1] [--out <private folder>]

Count writes a private JSON report. Blind writes private pages, key.json and scores.csv.
Every --out path must stay under ${PRIVATE_ROOT}.`;

function resolveUserPath(file: string): string {
  if (file === "~") return os.homedir();
  if (file.startsWith("~/")) return path.join(os.homedir(), file.slice(2));
  return path.resolve(file);
}

function privatePath(file: string): string {
  const resolved = resolveUserPath(file);
  const relative = path.relative(PRIVATE_ROOT, resolved);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`output must be inside ${PRIVATE_ROOT}`);
  }
  return resolved;
}

function defaultOutput(kind: "count" | "blind", extension: "json" | null): string {
  const name = `${kind}-${Date.now().toString(36)}`;
  return path.join(PRIVATE_ROOT, extension ? `${name}.${extension}` : name);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function storyIdOf(value: unknown): string {
  const record = asRecord(value);
  const id = record?.storyId;
  if (typeof id !== "string" || !id || id === "." || id === ".." || path.basename(id) !== id) {
    throw new Error("run.json has a story without a safe story id");
  }
  return id;
}

async function readRunStories(runFolder: string): Promise<BlindStory[]> {
  const folder = path.resolve(runFolder);
  const run = path.basename(folder);
  const records: unknown = JSON.parse(await readFile(path.join(folder, "run.json"), "utf8"));
  if (!Array.isArray(records)) throw new Error(`${folder}/run.json must be an array of per-story records`);
  return Promise.all(records.map(async (entry) => {
      const storyId = storyIdOf(entry);
      return { run, storyId, text: await readFile(path.join(folder, `${storyId}.md`), "utf8") };
  }));
}

async function writePrivateFile(file: string, contents: string) {
  const output = privatePath(file);
  await mkdir(path.dirname(output), { recursive: true, mode: 0o700 });
  await writeFile(output, contents, { mode: 0o600, flag: "wx" });
}

async function writeBlindSet(out: string, set: ReturnType<typeof makeBlindSet>) {
  const folder = privatePath(out);
  await mkdir(path.dirname(folder), { recursive: true, mode: 0o700 });
  await mkdir(folder, { mode: 0o700 });
  const pages = path.join(folder, "pages");
  await mkdir(pages, { mode: 0o700 });
  for (const page of set.pages) {
    const name = `${String(page.number).padStart(3, "0")}.md`;
    await writeFile(path.join(pages, name), page.markdown, { mode: 0o600, flag: "wx" });
  }
  await writeFile(path.join(folder, "key.json"), `${JSON.stringify(set.key, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  await writeFile(path.join(folder, "scores.csv"), set.scoresCsv, { mode: 0o600, flag: "wx" });
}

async function countStory(story: string, maxUsd: number) {
  const grader = requireIndependent(graderConfig(process.env, "strong"));
  const db = createDb();
  const unit = `story-quality/count/${randomUUID()}`;
  const budget = capBudget(maxUsd, async () => {
    const row = await db
      .selectFrom("model_call")
      .select((query) => query.fn.coalesce(query.fn.sum("cost_usd"), query.val("0")).as("spent"))
      .where("unit", "like", `${unit}/%`)
      .executeTakeFirst();
    return Number(row?.spent ?? 0);
  });

  try {
    const passes: ContinuityFinding[][] = await withBudget(budget, async () => {
      const results: ContinuityFinding[][] = [];
      for (let pass = 1; pass <= 2; pass++) {
        const result = await callStructured(
          {
            db,
            stage: "story-quality-continuity",
            tier: "strong",
            unit: `${unit}/pass-${pass}`,
            choice: graderChoice("medium", grader),
            maxInputTokens: 120_000,
            maxOutputTokens: 12_000,
          },
          continuityPrompt,
          { story },
        );
        if (!result.ok) throw new Error(`continuity pass ${pass} failed: ${result.error}`);
        results.push(result.output.findings);
      }
      return results;
    });
    return { ...measureContinuity(story, passes[0], passes[1]), grader: `${grader.provider}/${grader.model}` };
  } finally {
    await db.destroy();
  }
}

async function main() {
  lockToLocalDatabase();
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      story: { type: "string" },
      run: { type: "string", multiple: true },
      seed: { type: "string", default: "story-quality" },
      chapters: { type: "string" },
      "max-usd": { type: "string" },
      out: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(USAGE);
  if (positionals.length !== 1) throw new Error(USAGE);

  if (positionals[0] === "count") {
    if (!values.story || values.run?.length || values.chapters !== undefined) throw new Error(USAGE);
    const maxUsd = requireCap(values["max-usd"]);
    const output = privatePath(values.out ?? defaultOutput("count", "json"));
    const story = proseFromStoryMarkdown(await readFile(values.story, "utf8"));
    if (!story.trim()) throw new Error("story file is empty");
    const report = await countStory(story, maxUsd);
    await writePrivateFile(output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`counted ${report.words} words; ${report.eitherCount} findings by either pass (${report.eitherPer10kWords}/10,000 words), ${report.bothCount} by both (${report.bothPer10kWords}/10,000 words)`);
    console.log(`wrote private report to ${output}`);
    return;
  }

  if (positionals[0] === "blind") {
    if (values.story || values["max-usd"] !== undefined || (values.chapters !== undefined && values.chapters !== "1")) throw new Error(USAGE);
    const folders = values.run ?? [];
    if (folders.length < 2) throw new Error("blind needs --run for at least two run folders");
    const output = privatePath(values.out ?? defaultOutput("blind", null));
    const stories = (await Promise.all(folders.map(readRunStories))).flat();
    const set = makeBlindSet(stories, values.seed!, values.chapters === "1");
    await writeBlindSet(output, set);
    console.log(`wrote ${set.pages.length} private pages, key.json and scores.csv to ${output}`);
    return;
  }
  throw new Error(USAGE);
}

if (process.argv[1]?.endsWith("quality-measure.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
