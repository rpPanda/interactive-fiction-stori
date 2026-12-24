import { randomUUID } from "node:crypto";
import { lstat, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { requireCap } from "@/eval/runner/run";
import { runBenchStories, type BenchStoryFile } from "@/eval/story-quality/bench/run";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { BotBudget } from "@/src/botrun/spend";
import { withBudget } from "@/src/llm/budget";
import { getPack } from "@/src/packs";
import { SHELF_ADULT_ABOUT } from "@/src/story/age";
import { askForTitle, failRequest } from "@/src/story/ask";
import { withLeadAbout } from "@/src/story/casting";
import { genreHasAdultOnlyRoles } from "@/src/story/genres";
import { allRoutes, describePlan, validatePlan } from "@/src/story/headless";
import { moodFor } from "@/src/story/mood";
import { narrationToBegin, StoryPlan as StoryPlanSchema } from "@/src/story/plan";
import { authorsAllowed, lengthToBegin, narrationFor, personalise, planAsked, protagonistOf } from "@/src/story/pool";
import { Settings, type Settings as StorySettings } from "@/src/story/state";
import { DEFAULT_GENRE, DEFAULT_TONE, LENGTHS, canonToBegin, type Length } from "@/src/story/terms";
import { controlsAt } from "@/src/world/controls-read";
import { allowedCanons, defaultCanon } from "@/src/world/controls";
import { publishedPin } from "@/src/world/snapshot";
import { startTelemetry } from "@/src/telemetry";

const qualityRoot = path.join(os.homedir(), ".opencode", "plan", "story-quality");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function wholeNumber(name: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} is a positive whole number`);
  return value;
}

function messageOf(error: unknown): string {
  if (error instanceof AggregateError) return error.errors.map(messageOf).filter(Boolean).join("; ") || error.message;
  return error instanceof Error ? error.message : String(error);
}

async function refuseExistingTarget(target: string): Promise<void> {
  try {
    await lstat(target);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`refusing to overwrite existing story file: ${target}`);
}

async function worldByIdOrName(db: Awaited<ReturnType<typeof createDb>>, input: string) {
  if (UUID.test(input)) {
    const byId = await db.selectFrom("world").select(["id", "name"]).where("id", "=", input).where("archived_at", "is", null).executeTakeFirst();
    if (byId) return byId;
  }
  return db.selectFrom("world").select(["id", "name"]).where("name", "=", input).where("archived_at", "is", null).executeTakeFirst();
}

async function plan(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      world: { type: "string" },
      genre: { type: "string", default: DEFAULT_GENRE },
      length: { type: "string", default: "short" },
      "max-usd": { type: "string" },
      id: { type: "string" },
      out: { type: "string" },
    },
  });
  const maxUsd = requireCap(values["max-usd"]);
  if (!values.world) throw new Error("plan requires --world");
  if (!LENGTHS.includes(values.length as Length)) throw new Error(`--length is ${LENGTHS.join(", ")}`);
  if (!getPack("genre", values.genre)) throw new Error(`--genre is not an installed genre: ${values.genre}`);
  const id = values.id ?? randomUUID();
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error("--id may contain only letters, numbers, _ or -");
  const length = values.length as Length;
  const outputPath = values.out ?? path.join(qualityRoot, "stories", `${id}.json`);
  await refuseExistingTarget(outputPath);
  const budget = new BotBudget(maxUsd);
  const stopTelemetry = startTelemetry("edition-of-one-quality-bench-plan");
  const db = createDb();
  try {
    const world = await worldByIdOrName(db, values.world);
    if (!world) throw new Error(`No world named or identified by "${values.world}"`);

    let planData: BenchStoryFile["plan"] = null;
    let settings: StorySettings | null = null;
    let problems: string[] = [];
    // A genre only an adult may lead asks the reader for the lead's age; the bench gives the one the shelf gives.
    const lead = genreHasAdultOnlyRoles(values.genre) ? { protagonistAbout: SHELF_ADULT_ABOUT } : {};
    const askKey = randomUUID();
    const ask = await askForTitle(db, world.id, askKey, Infinity, undefined, undefined, { length, genre: values.genre, ...lead });
    if (!ask.ok) {
      problems = [`the ask was refused: ${ask.reason}`];
    } else {
      const request = await db
        .selectFrom("story_plan_pool")
        .select("id")
        .where("begin_key", "=", `ask/${askKey}`)
        .executeTakeFirst();
      if (!request) {
        problems = ["the ask row could not be read after it was created"];
      } else {
        let result: Awaited<ReturnType<typeof planAsked>> | null = null;
        try {
          result = await withBudget(budget, () => planAsked(db, request.id, world.id, undefined, length, lead, values.genre));
        } catch (error) {
          problems = [messageOf(error)];
          await failRequest(db, request.id, problems);
        }
        if (result && !result.ok) {
          problems = result.problems;
          await failRequest(db, request.id, problems);
        }
        if (result?.ok) {
          try {
            const requestRow = await db
              .selectFrom("story_plan_pool")
              .select(["plan", "world_seq"])
              .where("id", "=", request.id)
              .executeTakeFirst();
            const stored = StoryPlanSchema.safeParse(requestRow?.plan);
            if (!requestRow || !stored.success) {
              problems = ["the planned story could not be read from its request row"];
            } else {
              planData = stored.data;
              const viewpoint = protagonistOf(stored.data);
              const personalised = viewpoint ? personalise(stored.data, viewpoint.name) : null;
              if (!viewpoint || !personalised) {
                problems = ["the planned story has no usable protagonist viewpoint"];
              } else {
                const controls = await controlsAt(db, world.id, requestRow.world_seq);
                const canon = canonToBegin(stored.data.canon, defaultCanon(controls));
                const storyLength = lengthToBegin(stored.data.length, length);
                const told = narrationToBegin(stored.data, narrationFor(stored.data, stored.data.narrationAsked, authorsAllowed(controls.authors)));
                if (!canon || !allowedCanons(controls).includes(canon) || !storyLength || !told) {
                  problems = ["the planned story cannot begin on the world's default terms"];
                } else {
                  const storyPlan = withLeadAbout(personalised, viewpoint.about);
                  planData = storyPlan;
                  const tone = controls.tone ?? DEFAULT_TONE;
                  const pin = (await publishedPin(db, world.id)) ?? requestRow.world_seq;
                  const mood = await moodFor(db, world.id, pin, { tone, genre: stored.data.genre.id });
                  const candidateSettings: StorySettings = {
                    protagonist: { name: viewpoint.name, about: viewpoint.about },
                    tone,
                    ...(mood ? { mood } : {}),
                    person: told.person,
                    ...(told.narration ? { narration: told.narration } : {}),
                    canon,
                    length: storyLength,
                    ...(storyPlan.castPolicy ? { cast: storyPlan.castPolicy } : {}),
                    ...(storyPlan.seat ? { seat: storyPlan.seat } : {}),
                    outputCheck: true,
                  };
                  const startProblems = validatePlan(storyPlan, candidateSettings);
                  if (startProblems.length) {
                    problems = startProblems;
                  } else {
                    settings = Settings.parse(candidateSettings);
                  }
                }
              }
            }
          } catch (error) {
            problems = [messageOf(error)];
          }
        }
      }
    }

    const benchStory: BenchStoryFile = {
      id,
      world: world.id,
      plan: planData,
      settings: problems.length ? null : settings,
      route: [],
      planningCostUsd: budget.spentUsd,
      ...(problems.length ? { problems } : {}),
    };
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(benchStory, null, 2)}\n`, { flag: "wx" });
    if (benchStory.plan && benchStory.settings && !problems.length) {
      if (benchStory.plan.acts.length > 4) console.log(describePlan(benchStory.plan, benchStory.settings!));
      else for (const route of allRoutes(benchStory.plan, benchStory.settings!).routes) console.log(`  ${route.actions.join(" → ").padEnd(50)} ${route.ending}`);
      console.log(`saved ${outputPath}`);
    } else {
      console.error(`plan refused: ${problems.join("; ")}`);
      console.error(`saved the refusal and problems to ${outputPath}`);
      process.exitCode = 1;
    }
  } finally {
    console.log(`planning spent $${budget.spentUsd.toFixed(3)} of $${budget.capUsd.toFixed(2)}`);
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
      parallel: { type: "string", default: "3" },
      story: { type: "string" },
      out: { type: "string" },
    },
  });
  const maxUsd = requireCap(values["max-usd"]);
  if (values.story && positionals.length) throw new Error("give story files as positionals or use --story <file>, not both");
  const storyFiles = values.story ? [values.story] : positionals;
  if (!storyFiles.length) throw new Error("run needs a story file path (or paths)");
  const chapters = values.chapters ? wholeNumber("chapters", values.chapters) : undefined;
  const parallel = wholeNumber("parallel", values.parallel);
  const resolvedPaths = storyFiles.map((filePath) => path.resolve(filePath));
  if (new Set(resolvedPaths).size !== resolvedPaths.length) throw new Error("run contains duplicate resolved story paths");
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
  const outputDirectory = values.out ?? path.join(qualityRoot, "runs", runId);
  const stopTelemetry = startTelemetry("edition-of-one-quality-bench-run");
  const db = createDb();
  try {
    const { stories, spentUsd } = await runBenchStories(db, resolvedPaths, { maxUsd, outputDirectory, parallel, ...(chapters ? { chapters } : {}) });
    for (const record of stories) {
      console.log(`${record.storyId}: ${record.chaptersFinished} chapters, ${record.words} words, $${record.costUsd.toFixed(3)}${record.failure ? `, failed: ${record.failure}` : ""}`);
    }
    console.log(`total spent $${spentUsd.toFixed(3)}`);
    console.log(`saved ${path.join(outputDirectory, "run.json")}`);
    if (stories.some((record) => record.failure)) process.exitCode = 1;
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
  const url = lockToLocalDatabase();
  const [command, ...args] = process.argv.slice(2);
  if (command === "plan" || command === "run") requireQualityDatabase(url);
  if (command === "plan") return plan(args);
  if (command === "run") return run(args);
  throw new Error("usage: npx tsx scripts/quality-bench.ts plan|run [options]");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
