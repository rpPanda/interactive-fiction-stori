// Bot run (plan/book-engine J6): reader bots that begin a story through the engine's reading path, read each chapter for the
// time a reader takes, choose, and go on to the ending, timing everything a reader would feel. Makes PAID model calls, so it
// refuses to start without --max-usd, and every call is reserved against that cap before it is sent (src/botrun/spend.ts).
// Needs the dev database (npm run db:up) and a world with a shelf (or an ask for a medium story or a novel).
//
//   npm run botrun -- --world <slug> --genre mystery --length short --stories 2 --reading-seconds 20 --max-usd 3
//   npm run botrun -- --world <slug> --length medium --stories 3 --wpm 238 --max-usd 25 --model-override openai/gpt-6-luna
//   npm run botrun -- --dry-run --length medium --stories 10     (a stub model: no calls, no database, no cap needed)
//
// Options: --start shelf|ask|auto (auto: a shelf title for short, an ask for medium and novel), --concurrency n (default
// min(stories, 3)), --cast leads-present|leads-central|leads-absent and --seat <entry point id> (what the reader asks of the cast and
// where the story begins: a medium story or a novel is planned act by act only when its ask has settings of its own, so an ask for
// one defaults to --cast leads-central, "At the centre"; --cast leads-present measures the plain ask, planned whole), --seed n, --policy first,2,last,"words of a choice" (choices in order, then random), --wpm n or
// --reading-seconds s, --poll-seconds s, --stall-minutes m, --settle-seconds s, --max-retries n, --out file (each finished story is appended to the .stories.jsonl beside it as it finishes),
// --stub-act-plan-seconds s and --stub-holds 2,5 (dry run only: a slow act plan and held chapters).
import { lockToLocalDatabase } from "@/src/db/local-only";
import { appendFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { parseModel, requireCap } from "@/eval/runner/run";
import { realClock, VirtualClock } from "@/src/botrun/clock";
import { DEFAULT_WPM } from "@/src/botrun/pace";
import { renderReport } from "@/src/botrun/report";
import { runBots } from "@/src/botrun/run";
import { BotBudget, botScope, modelLabel, type ModelSpec } from "@/src/botrun/spend";
import { StubEngine } from "@/src/botrun/stub";
import type { BotDeps } from "@/src/botrun/bot";
import type { ReaderEngine, RunConfig, RunReport } from "@/src/botrun/types";
import { withBudget } from "@/src/llm/budget";
import { withKeyScope } from "@/src/llm/scope";
import { CAST_DEFAULTS, type CastDefault } from "@/src/story/cast-policy";
import { DEFAULT_GENRE, LENGTHS, type Length } from "@/src/story/terms";

const integer = (name: string, raw: string, min: number, max: number) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${name} is a whole number from ${min} to ${max}`);
  return n;
};
const positive = (name: string, raw: string) => {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} is a positive number`);
  return n;
};

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      world: { type: "string" },
      genre: { type: "string", default: DEFAULT_GENRE },
      length: { type: "string", default: "short" },
      stories: { type: "string", default: "1" },
      "reading-seconds": { type: "string" },
      wpm: { type: "string" },
      "max-usd": { type: "string" },
      "model-override": { type: "string" },
      start: { type: "string", default: "auto" },
      cast: { type: "string" },
      seat: { type: "string" },
      concurrency: { type: "string" },
      seed: { type: "string", default: "1" },
      policy: { type: "string" },
      "poll-seconds": { type: "string", default: "2.5" },
      "stall-minutes": { type: "string", default: "20" },
      "settle-seconds": { type: "string", default: "600" },
      "max-retries": { type: "string", default: "2" },
      out: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "stub-act-plan-seconds": { type: "string" },
      "stub-holds": { type: "string" },
    },
  });
  const dryRun = values["dry-run"];

  // Before anything is built, a key is read or the database is opened: no cap, no run.
  const capUsd = dryRun ? (values["max-usd"] === undefined ? null : requireCap(values["max-usd"])) : requireCap(values["max-usd"]);
  if (!LENGTHS.includes(values.length as Length)) throw new Error(`--length is ${LENGTHS.join(", ")}`);
  const length = values.length as Length;
  const stories = integer("stories", values.stories, 1, 100);
  const concurrency = values.concurrency ? integer("concurrency", values.concurrency, 1, 8) : Math.min(stories, 3);
  if (values["reading-seconds"] && values.wpm) throw new Error("--reading-seconds and --wpm are two ways to say how long a chapter takes to read: give one");
  const pace = values["reading-seconds"] ? { wpm: DEFAULT_WPM, fixedSeconds: positive("reading-seconds", values["reading-seconds"]) } : { wpm: values.wpm ? positive("wpm", values.wpm) : DEFAULT_WPM };
  if (!["shelf", "ask", "auto"].includes(values.start)) throw new Error("--start is shelf, ask or auto");
  const start = values.start === "auto" ? (length === "short" ? "shelf" : "ask") : (values.start as "shelf" | "ask");
  if (start === "shelf" && length !== "short") throw new Error("a shelf holds short stories only: a medium story or a novel is an ask (--start ask)");
  if (values.cast !== undefined && !CAST_DEFAULTS.includes(values.cast as CastDefault)) throw new Error(`--cast is ${CAST_DEFAULTS.join(", ")}`);
  const cast = (values.cast ?? (start === "ask" && length !== "short" ? "leads-central" : "leads-present")) as CastDefault;
  if (values.seat && start === "shelf") throw new Error("--seat is for an ask: a shelf title begins where it begins");
  const model: ModelSpec | null = values["model-override"] ? parseModel(values["model-override"]) : null;
  if (model?.effort) throw new Error("--model-override takes no :effort: each production call sets its own reasoning effort");
  if (!dryRun && !values.world) throw new Error("--world <slug> is required (the address word of a ready world)");

  const config: RunConfig = {
    world: values.world ?? "(stub)",
    genre: values.genre,
    length,
    cast,
    seat: values.seat ?? null,
    stories,
    concurrency,
    seed: integer("seed", values.seed, 0, 2 ** 31),
    pace,
    policy: values.policy ? values.policy.split(",").map((p) => p.trim()) : [],
    model: dryRun ? "stub" : modelLabel(model),
    dryRun,
    capUsd,
  };
  const runId = Date.now().toString(36);
  const out = values.out ?? (dryRun ? null : path.join("eval", "botruns", `${new Date().toISOString().slice(0, 10)}-${runId}.json`));
  // Each story is appended to this file as it finishes, so a run that is killed keeps the stories it finished.
  const ledger = out && `${out.replace(/\.json$/, "")}.stories.jsonl`;
  if (ledger) {
    await mkdir(path.dirname(ledger), { recursive: true });
    await writeFile(ledger, "");
  }
  const budget = capUsd === null ? null : new BotBudget(capUsd);
  const botSettings = (clock: BotDeps["clock"], engine: ReaderEngine): Omit<BotDeps, "halted"> => ({
    engine,
    clock,
    pace,
    pollMs: positive("poll-seconds", values["poll-seconds"]) * 1000,
    stallMs: positive("stall-minutes", values["stall-minutes"]) * 60_000,
    maxRetries: integer("max-retries", values["max-retries"], 0, 10),
    settleMs: positive("settle-seconds", values["settle-seconds"]) * 1000,
    policy: config.policy,
  });
  const onStory: Parameters<typeof runBots>[0]["onStory"] = (s) => {
    console.log(`bot ${s.index + 1}: ${s.status}${s.ending ? ` (${s.ending})` : ""}, ${s.chapters.length} chapters, ${(s.totalMs / 1000).toFixed(0)} s${s.error ? `, ${s.error.slice(0, 120)}` : ""}`);
    if (ledger) appendFileSync(ledger, `${JSON.stringify(s)}\n`);
  };

  let report: RunReport;
  if (dryRun) {
    const clock = new VirtualClock();
    const engine = new StubEngine({
      clock,
      budget,
      ...(values["stub-act-plan-seconds"] ? { actPlanMs: positive("stub-act-plan-seconds", values["stub-act-plan-seconds"]) * 1000 } : {}),
      ...(values["stub-holds"] ? { holds: values["stub-holds"].split(",").map((n) => integer("stub-holds", n, 1, 40)) } : {}),
    });
    report = await runBots({ config, runId, start, bot: botSettings(clock, engine), budget, onStory });
  } else {
    // The site's own limits (a day's budget, begins an hour, stories written at once) are for readers; a bot run keeps to its own cap.
    process.env.STORY_DAILY_USD ??= "1000000";
    process.env.STORY_BEGINS_PER_HOUR ??= "1000000";
    process.env.STORY_WRITING_AT_ONCE ??= String(Math.max(4, concurrency));
    const scope = botScope(model);
    const { createDb } = await import("@/src/db");
    const { startTelemetry } = await import("@/src/telemetry");
    const { worldBySlug } = await import("@/src/story/titles");
    const { createServiceEngine } = await import("@/src/botrun/service-engine");
    const stopTelemetry = startTelemetry("edition-of-one-botrun");
    const db = createDb();
    try {
      const world = await worldBySlug(db, values.world!);
      if (!world) throw new Error(`no ready world "${values.world}"`);
      const engine = await createServiceEngine({ db, world: { id: world.id, slug: values.world! }, clock: realClock });
      report = await withKeyScope(scope, () => withBudget(budget!, () => runBots({ config, runId, start, bot: botSettings(realClock, engine), budget, onStory })));
    } finally {
      await db.destroy();
      await stopTelemetry();
    }
  }

  console.log(`\n${renderReport(report)}`);
  if (out) {
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`saved ${out}; each story as it finished: ${ledger}`);
  } else console.log("dry run: no file written (--out <file> to keep the report)");
  // 1: a story failed. 2: the cap halted the run, so a chained stage does not start.
  if (report.totals.failed) process.exitCode = 1;
  else if (report.halted) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
