import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { makeBlindSet, type BlindIncludedFailure, type BlindSkip, type BlindStory } from "@/eval/story-quality/blind";
import {
  continuityPrompt,
  measureContinuity,
  proseFromStoryMarkdown,
  runContinuityPasses,
} from "@/eval/story-quality/continuity";
import { requireCap } from "@/eval/runner/run";
import { requireIndependent } from "@/eval/prose-quality/judge";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { callStructured } from "@/src/llm/call";
import { RunBudget, withBudget } from "@/src/llm/budget";
import { graderChoice, graderConfig } from "@/src/quality/cascade";

const PRIVATE_ROOT = path.join(os.homedir(), ".opencode", "plan", "story-quality");
const USAGE = `Usage:
  npx tsx scripts/quality-measure.ts count --run <folder> --max-usd <dollars> [--out <private file>]
  npx tsx scripts/quality-measure.ts blind --run <folder> --run <folder> [--seed <text>] [--chapters <N>] [--out <private folder>]

Count writes a private JSON report. Blind writes private pages, key.json, scores.csv and how-to-score.md.
Every --out path must stay under ${PRIVATE_ROOT}.`;

interface RunRecord {
  storyId: string;
  dbStoryId: string | null;
  world: string;
  chaptersFinished: number;
  words: number;
  costUsd: number;
  seconds: number;
  failure: string | null;
}

interface RunFolder {
  folder: string;
  run: string;
  records: RunRecord[];
}

interface CountInput extends RunRecord {
  text: string;
}

interface BlindInputs {
  stories: BlindStory[];
  skipped: BlindSkip[];
  includedFailures: BlindIncludedFailure[];
}

interface PrivateFileReservation {
  path: string;
  handle: Awaited<ReturnType<typeof open>>;
}

class CountBudget extends RunBudget {
  spentUsd = 0;

  override note(usd: number) {
    this.spentUsd += usd;
    super.note(usd);
  }
}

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
  const id = asRecord(value)?.storyId;
  if (typeof id !== "string" || !id || id === "." || id === ".." || id.includes("/") || id.includes("\\") || id.includes("\0")) {
    throw new Error("run.json has a story without a safe story id");
  }
  return id;
}

function runRecordOf(value: unknown): RunRecord {
  const record = asRecord(value);
  if (!record) throw new Error("run.json must contain flat per-story records");

  const storyId = storyIdOf(record);
  const dbStoryId = record.dbStoryId;
  const chaptersFinished = record.chaptersFinished;
  const words = record.words;
  const costUsd = record.costUsd;
  const seconds = record.seconds;
  const failure = record.failure;
  if (dbStoryId !== null && typeof dbStoryId !== "string") throw new Error(`${storyId}: run record has an invalid dbStoryId`);
  if (typeof record.world !== "string") throw new Error(`${storyId}: run record has an invalid world`);
  if (!Number.isSafeInteger(chaptersFinished) || Number(chaptersFinished) < 0) {
    throw new Error(`${storyId}: run record has an invalid chaptersFinished`);
  }
  for (const [name, number] of [["words", words], ["costUsd", costUsd], ["seconds", seconds]] as const) {
    if (typeof number !== "number" || !Number.isFinite(number) || number < 0) {
      throw new Error(`${storyId}: run record has an invalid ${name}`);
    }
  }
  if (failure !== null && typeof failure !== "string") throw new Error(`${storyId}: run record has an invalid failure`);

  return {
    storyId,
    dbStoryId,
    world: record.world,
    chaptersFinished: Number(chaptersFinished),
    words: words as number,
    costUsd: costUsd as number,
    seconds: seconds as number,
    failure,
  };
}

async function readRun(runFolder: string): Promise<RunFolder> {
  const folder = path.resolve(runFolder);
  const raw: unknown = JSON.parse(await readFile(path.join(folder, "run.json"), "utf8"));
  if (!Array.isArray(raw)) throw new Error(`${folder}/run.json must be an array of per-story records`);
  const records = raw.map(runRecordOf);
  if (new Set(records.map((record) => record.storyId)).size !== records.length) {
    throw new Error(`${folder}/run.json has duplicate story ids`);
  }
  return { folder, run: path.basename(folder), records };
}

async function readStoryMarkdown(run: RunFolder, storyId: string): Promise<string> {
  return readFile(path.join(run.folder, `${storyId}.md`), "utf8");
}

async function readCountInputs(run: RunFolder): Promise<CountInput[]> {
  return Promise.all(
    run.records.map(async (record) => {
      const text = proseFromStoryMarkdown(await readStoryMarkdown(run, record.storyId));
      if (!text.trim()) {
        throw new Error(`refusing to count ${run.run}: story ${record.storyId} has no prose`);
      }
      return { ...record, text };
    }),
  );
}

async function readBlindInputs(runs: RunFolder[], chapterLimit?: number): Promise<BlindInputs> {
  const stories: BlindStory[] = [];
  const skipped: BlindSkip[] = [];
  const includedFailures: BlindIncludedFailure[] = [];
  for (const run of runs) {
    for (const record of run.records) {
      if (chapterLimit !== undefined && record.chaptersFinished < chapterLimit) {
        skipped.push({
          run: run.run,
          storyId: record.storyId,
          reason: `finished ${record.chaptersFinished} chapters; --chapters ${chapterLimit} needs at least ${chapterLimit}`,
        });
        continue;
      }
      if (record.failure && chapterLimit === undefined) {
        skipped.push({ run: run.run, storyId: record.storyId, reason: `failed: ${record.failure}` });
        continue;
      }
      if (record.failure && chapterLimit !== undefined) {
        includedFailures.push({
          run: run.run,
          storyId: record.storyId,
          reason: `failed after ${record.chaptersFinished} chapters; included the first ${chapterLimit}`,
        });
      }
      stories.push({ run: run.run, storyId: record.storyId, text: await readStoryMarkdown(run, record.storyId) });
    }
  }
  return { stories, skipped, includedFailures };
}

async function reservePrivateFile(file: string): Promise<PrivateFileReservation> {
  const output = privatePath(file);
  await mkdir(path.dirname(output), { recursive: true, mode: 0o700 });
  return { path: output, handle: await open(output, "wx", 0o600) };
}

async function removeReservedFile(reservation: PrivateFileReservation) {
  try {
    const [created, current] = await Promise.all([reservation.handle.stat(), lstat(reservation.path)]);
    if (created.dev === current.dev && created.ino === current.ino) await unlink(reservation.path);
  } catch (error) {
    if (asRecord(error)?.code !== "ENOENT") throw error;
  }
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
  await writeFile(path.join(folder, "how-to-score.md"), set.howToScore, { mode: 0o600, flag: "wx" });
}

async function countRun(run: RunFolder, inputs: CountInput[], maxUsd: number) {
  const grader = requireIndependent(graderConfig(process.env, "strong"));
  const choice = graderChoice("medium", grader);
  const db = createDb();
  const unit = `story-quality/count/${randomUUID()}`;
  const budget = new CountBudget(maxUsd);

  try {
    const stories = await withBudget(budget, async () => {
      const counted = [];
      for (const input of inputs) {
        const passes = await runContinuityPasses(async (pass) => {
          const result = await callStructured(
            {
              db,
              stage: "story-quality-continuity",
              tier: "strong",
              unit: `${unit}/${input.storyId}/pass-${pass}`,
              choice,
              maxInputTokens: 256_000,
              maxOutputTokens: 32_000,
            },
            continuityPrompt,
            { story: input.text },
          );
          if (!result.ok) throw new Error(result.error);
          return result.output.findings;
        });
        counted.push({
          storyId: input.storyId,
          dbStoryId: input.dbStoryId,
          world: input.world,
          chaptersFinished: input.chaptersFinished,
          runRecord: {
            words: input.words,
            costUsd: input.costUsd,
            seconds: input.seconds,
            failure: input.failure,
          },
          ...measureContinuity(input.text, passes),
        });
      }
      return counted;
    });
    let costUsd = budget.spentUsd;
    let costSource = "run budget";
    let spendQueryError: string | undefined;
    try {
      const row = await db
        .selectFrom("model_call")
        .select((query) => query.fn.coalesce(query.fn.sum("cost_usd"), query.val("0")).as("spent"))
        .where("unit", "like", `${unit}/%`)
        .executeTakeFirst();
      costUsd = Number(row?.spent ?? 0);
      costSource = "model_call rows";
    } catch (error) {
      spendQueryError = error instanceof Error ? error.message : String(error);
    }
    const report = {
      run: run.run,
      capUsd: maxUsd,
      costUsd,
      costSource,
      ...(spendQueryError ? { spendQueryError } : {}),
      grader: {
        model: `${grader.provider}/${grader.model}`,
        independent: grader.independent,
        independenceBasis:
          "requireIndependent checked the grader against graderConfig's production model family; run.json has no writer-model field, so independence from a specific recorded writer model cannot be verified.",
      },
      stories,
    };
    return report;
  } finally {
    await db.destroy();
  }
}

function chapterLimitOf(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error("--chapters must be a positive whole number");
  return value;
}

async function main() {
  lockToLocalDatabase();
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      run: { type: "string", multiple: true },
      seed: { type: "string" },
      chapters: { type: "string" },
      "max-usd": { type: "string" },
      out: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(USAGE);
  if (positionals.length !== 1) throw new Error(USAGE);

  if (positionals[0] === "count") {
    if (!values.run || values.run.length !== 1 || values.chapters !== undefined || values.seed !== undefined) throw new Error(USAGE);
    const maxUsd = requireCap(values["max-usd"]);
    const run = await readRun(values.run[0]);
    const inputs = await readCountInputs(run);
    const output = values.out ?? defaultOutput("count", "json");
    const reservation = await reservePrivateFile(output);
    let reportWritten = false;
    try {
      const report = await countRun(run, inputs, maxUsd);
      await reservation.handle.writeFile(`${JSON.stringify(report, null, 2)}\n`);
      reportWritten = true;
      for (const story of report.stories) {
        for (const pass of story.passes) {
          if (pass.status === "failed") {
            console.log(`${story.storyId}: pass ${pass.pass} failed: ${pass.reason ?? "unknown reason"}`);
          }
        }
        console.log(
          `${story.storyId}: either ${story.eitherCount ?? "unavailable"}, both ${story.bothCount ?? "unavailable"} findings`,
        );
      }
      console.log(
        `grader ${report.grader.model}; spent $${report.costUsd.toFixed(3)} of $${maxUsd.toFixed(2)} (${report.costSource})`,
      );
      if ("spendQueryError" in report) console.log(`spend query failed; used budget total: ${report.spendQueryError}`);
      console.log(`wrote private report to ${privatePath(output)}`);
    } catch (error) {
      if (!reportWritten) {
        try {
          await removeReservedFile(reservation);
        } catch (cleanupError) {
          console.error(`could not remove reserved output ${reservation.path}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
        }
      }
      throw error;
    } finally {
      await reservation.handle.close();
    }
    return;
  }

  if (positionals[0] === "blind") {
    if (values["max-usd"] !== undefined) throw new Error(USAGE);
    const folders = values.run ?? [];
    if (folders.length < 2) throw new Error("blind needs --run for at least two run folders");
    const chapterLimit = chapterLimitOf(values.chapters);
    const runs = await Promise.all(folders.map(readRun));
    if (new Set(runs.map((run) => run.run)).size !== runs.length) {
      throw new Error("blind run folders must have distinct folder names");
    }
    const inputs = await readBlindInputs(runs, chapterLimit);
    const seed = values.seed ?? randomUUID();
    const set = makeBlindSet(inputs.stories, seed, {
      ...(chapterLimit === undefined ? {} : { chapterLimit }),
      runs: runs.map((run) => run.run),
      skipped: inputs.skipped,
      includedFailures: inputs.includedFailures,
    });
    const output = values.out ?? defaultOutput("blind", null);
    await writeBlindSet(output, set);
    for (const skipped of set.key.skipped) {
      console.log(`skipped ${skipped.run}/${skipped.storyId}: ${skipped.reason}`);
    }
    for (const omitted of set.key.omitted) {
      console.log(`omitted ${omitted.storyId}: missing from ${omitted.missingRuns.join(", ")}`);
    }
    for (const included of set.key.includedFailures) {
      console.log(`included ${included.run}/${included.storyId}: ${included.reason}`);
    }
    console.log(`wrote ${set.pages.length} private pages, key.json, scores.csv and how-to-score.md to ${privatePath(output)}`);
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
