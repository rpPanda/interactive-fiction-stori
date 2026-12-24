import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";
import { renderPage, type ShownStory } from "@/eval/story-quality/format";
import type { Db } from "@/src/db";
import { BotBudget } from "@/src/botrun/spend";
import { withBudget } from "@/src/llm/budget";
import { keepWriting, makeChoice, prepare } from "@/src/story/play";
import { StoryPlan as StoryPlanSchema, type StoryPlan } from "@/src/story/plan";
import { Settings as SettingsSchema, type Settings } from "@/src/story/state";
import { createStory } from "@/src/story/store";
import { storyView, type ReaderStory } from "@/src/story/view";

/** A plan ready for playback, or a refused plan kept with the reasons it could not be made. */
export interface BenchStoryFile {
  id: string;
  world: string;
  plan: StoryPlan | null;
  settings: Settings | null;
  route: string[];
  planningCostUsd?: number;
  problems?: string[];
}

/** One flat record in run.json. Seconds are ordered by chapter and measure start/choice to first visibility. */
export interface BenchRunStory {
  storyId: string;
  dbStoryId: string | null;
  world: string | null;
  chaptersFinished: number;
  words: number;
  costUsd: number;
  seconds: number[];
  failure: string | null;
}

export interface BenchRunOutput {
  stories: BenchRunStory[];
  spentUsd: number;
}

export interface BenchRunOptions {
  maxUsd: number;
  outputDirectory: string;
  chapters?: number;
  parallel?: number;
}

const STORY_ID = /^[a-z0-9_-]+$/i;

function messageOf(error: unknown): string {
  if (error instanceof AggregateError) {
    const details = error.errors.map(messageOf).filter(Boolean);
    return details.length ? details.join("; ") : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

function parseStoryFile(value: unknown): BenchStoryFile {
  if (!value || typeof value !== "object") throw new Error("story file must contain an object");
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || !STORY_ID.test(raw.id)) throw new Error("story id must contain only letters, numbers, _ or -");
  if (typeof raw.world !== "string" || !raw.world) throw new Error("story file needs a world id");
  const plan = raw.plan === null ? null : StoryPlanSchema.safeParse(raw.plan);
  if (plan !== null && !plan.success) throw new Error("story file has an invalid plan");
  const settings = raw.settings === null ? null : SettingsSchema.safeParse(raw.settings);
  if (settings !== null && !settings.success) throw new Error(`invalid story settings: ${settings.error.issues.map((issue) => issue.message).join("; ")}`);
  if (raw.problems !== undefined && (!Array.isArray(raw.problems) || !raw.problems.every((problem) => typeof problem === "string"))) {
    throw new Error("story plan problems must be a list of strings");
  }
  if (raw.planningCostUsd !== undefined && (typeof raw.planningCostUsd !== "number" || !Number.isFinite(raw.planningCostUsd) || raw.planningCostUsd < 0)) {
    throw new Error("story planning cost must be a non-negative number");
  }
  if (plan !== null && settings === null && !(Array.isArray(raw.problems) && raw.problems.length > 0)) throw new Error("a planned story needs settings");
  if (!Array.isArray(raw.route) || !raw.route.every((action) => typeof action === "string")) throw new Error("story route must be a list of action ids");
  return {
    id: raw.id,
    world: raw.world,
    plan: plan === null ? null : plan.data,
    settings: settings === null ? null : settings.data,
    route: [...raw.route] as string[],
    ...(raw.planningCostUsd !== undefined ? { planningCostUsd: raw.planningCostUsd as number } : {}),
    ...(raw.problems ? { problems: raw.problems as string[] } : {}),
  };
}

async function failedChapterReason(db: Db, storyId: string, route: string[]): Promise<string | null> {
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "error"])
    .where("story_id", "=", storyId)
    .where("error", "is not", null)
    .orderBy("number")
    .orderBy("branch")
    .execute();
  const branchAt = (number: number) => (number === 1 ? "" : route[number - 2]);
  const onRoute = rows.filter((row) => branchAt(row.number) === row.branch);
  if (!onRoute.length) return null;
  return onRoute.map((row) => `chapter ${row.number}${row.branch ? ` (${row.branch})` : ""}: ${row.error}`).join("; ");
}

async function databaseClock(db: Db): Promise<Date> {
  const result = await sql<{ now: Date }>`select clock_timestamp() as now`.execute(db);
  return result.rows[0].now;
}

async function firstVisibleAt(db: Db, storyId: string, number: number, branch: string): Promise<Date | null> {
  const row = await db
    .selectFrom("story_chapter")
    .select("first_visible_at")
    .where("story_id", "=", storyId)
    .where("number", "=", number)
    .where("branch", "=", branch)
    .executeTakeFirst();
  return row?.first_visible_at ?? null;
}

async function chapterWasComplete(db: Db, storyId: string, number: number, branch: string): Promise<boolean> {
  const row = await db
    .selectFrom("story_chapter")
    .select("complete")
    .where("story_id", "=", storyId)
    .where("number", "=", number)
    .where("branch", "=", branch)
    .executeTakeFirst();
  return row?.complete ?? false;
}

async function storyCost(db: Db, storyId: string): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select((eb) => eb.fn.sum<string>("cost_usd").as("usd"))
    .where("unit", "like", `story/${storyId}/%`)
    .executeTakeFirst();
  return Number(row?.usd ?? 0);
}

const wordCount = (text: string) => text.split(/\s+/u).filter(Boolean).length;

function wordsIn(view: ReaderStory | null): number {
  if (!view) return 0;
  const prose = [
    ...view.chapters.filter((chapter) => chapter.complete).flatMap((chapter) => chapter.paragraphs.map((paragraph) => paragraph.text)),
    ...(view.ending?.epilogue.map((paragraph) => paragraph.text) ?? []),
  ];
  return prose.reduce((total, paragraph) => total + wordCount(paragraph), 0);
}

function shownStory(view: ReaderStory | null): ShownStory {
  return {
    chapters: (view?.chapters ?? []).map((chapter) => ({
      paragraphs: chapter.paragraphs.map(({ text, kind }) => ({ text, ...(kind ? { kind } : {}) })),
      choices: chapter.choices.map((choice) => ({ label: choice.label, taken: chapter.chosen?.id === choice.id })),
    })),
    ending: view?.ending ? view.ending.epilogue.map(({ text, kind }) => ({ text, ...(kind ? { kind } : {}) })) : null,
  };
}

async function playStory(
  db: Db,
  sourcePath: string,
  story: BenchStoryFile,
  sourceValue: Record<string, unknown>,
  options: BenchRunOptions,
  budgetStopped: () => { reason: "cap" | "stopped"; message: string } | null,
): Promise<{ storyId: string | null; view: ReaderStory | null; seconds: number[]; failure: string | null }> {
  if (story.problems?.length || !story.plan || !story.settings) {
    return {
      storyId: null,
      view: null,
      seconds: [],
      failure: story.problems?.join("; ") || "the plan was refused",
    };
  }

  let storyId: string | null = null;
  let view: ReaderStory | null = null;
  const seconds: number[] = [];
  let failure: string | null = null;
  try {
    const stoppedBeforeStart = budgetStopped();
    if (stoppedBeforeStart) {
      return { storyId, view, seconds, failure: stoppedBeforeStart.message };
    }
    let chapterStarted = await databaseClock(db);
    storyId = await createStory(db, story.world, { kind: "story.start", plan: story.plan, settings: story.settings }, "reader");
    await prepare(db, storyId);
    let routeIndex = 0;
    for (;;) {
      const haltBeforeWrite = budgetStopped();
      if (haltBeforeWrite) {
        failure = haltBeforeWrite.message;
        break;
      }
      const expectedNumber = routeIndex + 1;
      const expectedBranch = routeIndex === 0 ? "" : story.route[routeIndex - 1];
      if (expectedBranch === undefined) {
        failure = `the route has no choice for chapter ${expectedNumber}`;
        break;
      }
      const wasComplete = await chapterWasComplete(db, storyId, expectedNumber, expectedBranch);
      const haltAfterLookup = budgetStopped();
      if (haltAfterLookup) {
        failure = haltAfterLookup.message;
        break;
      }
      let writingError: unknown;
      try {
        await keepWriting(db, storyId);
      } catch (error) {
        writingError = error;
        // The passive route view below distinguishes a failed chosen chapter from speculative sibling failures.
      }

      try {
        view = await storyView(db, storyId, { passive: true });
      } catch (error) {
        failure = budgetStopped()?.message ?? `could not read the story: ${messageOf(error)}`;
        break;
      }
      if (!view) {
        failure = budgetStopped()?.message ?? "the started story could not be read";
        break;
      }

      const chapter = view.chapters.at(-1);
      const halt = budgetStopped();
      if (halt) {
        failure = halt.message;
        break;
      }
      if (!chapter) {
        failure = (await failedChapterReason(db, storyId, story.route).catch(() => null)) ?? "no chapter was available after writing";
        break;
      }
      if (chapter.complete) {
        if (wasComplete) {
          seconds.push(0);
        } else {
          const branch = chapter.number === 1 ? "" : story.route[chapter.number - 2];
          if (branch === undefined) {
            failure = `the route has no choice for chapter ${chapter.number}`;
            break;
          }
          const visibleAt = await firstVisibleAt(db, storyId, chapter.number, branch);
          if (!visibleAt) {
            failure = `chapter ${chapter.number} has no first_visible_at timestamp`;
            break;
          }
          seconds.push(Math.max(0, Number(((visibleAt.getTime() - chapterStarted.getTime()) / 1000).toFixed(3))));
        }
      }
      const haltAfterVisibility = budgetStopped();
      if (haltAfterVisibility) {
        failure = haltAfterVisibility.message;
        break;
      }
      if (view.failed || !chapter.complete) {
        failure =
          (await failedChapterReason(db, storyId, story.route).catch(() => null)) ??
          (writingError ? messageOf(writingError) : `chapter ${chapter.number} did not complete`);
        break;
      }
      // keepWriting can reject because an unchosen branch failed. The chapter the reader is on is complete and usable,
      // so only a failure on the route or a cap halt stops this run.
      if (view.ending) break;
      if (options.chapters !== undefined && view.chapters.filter((item) => item.complete).length >= options.chapters) break;
      if (!chapter.choices.length) {
        failure = `chapter ${chapter.number} completed without an ending or offered choices`;
        break;
      }

      const savedAction = story.route[routeIndex];
      const choice = savedAction === undefined ? chapter.choices[0] : chapter.choices.find((item) => item.id === savedAction);
      if (!choice) {
        failure = `stored route action "${savedAction}" was not offered after chapter ${chapter.number}`;
        break;
      }
      const choiceStarted = await databaseClock(db);
      try {
        await makeChoice(db, storyId, choice.id);
      } catch (error) {
        failure = (await failedChapterReason(db, storyId, story.route).catch(() => null)) ?? messageOf(error);
        break;
      }
      if (savedAction === undefined) {
        story.route.push(choice.id);
        sourceValue.route = story.route;
        try {
          await saveStoryFile(sourcePath, sourceValue);
        } catch (error) {
          failure = `could not save the story route: ${messageOf(error)}`;
          break;
        }
      }
      routeIndex += 1;
      chapterStarted = choiceStarted;
    }
  } catch (error) {
    failure = budgetStopped()?.message ?? messageOf(error);
  }
  return { storyId, view, seconds, failure };
}

function fileId(filePath: string): string {
  return path.parse(filePath).name || "unknown-story";
}

async function saveStoryFile(filePath: string, sourceValue: Record<string, unknown>): Promise<void> {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(sourceValue, null, 2)}\n`, { flag: "wx" });
    await rename(temporaryPath, filePath);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

/**
 * Runs every bench story concurrently under one shared budget. Each completed record is serialized in input-file order
 * after a single queued write, so a failure or cap halt leaves all finished and halted stories in run.json.
 */
export async function runBenchStories(db: Db, storyFiles: string[], options: BenchRunOptions): Promise<BenchRunOutput> {
  const parallel = options.parallel ?? 3;
  if (!Number.isInteger(parallel) || parallel < 1) throw new Error("--parallel is a positive whole number");
  const resolvedPaths = storyFiles.map((filePath) => path.resolve(filePath));
  if (new Set(resolvedPaths).size !== resolvedPaths.length) throw new Error("run contains duplicate resolved story paths");

  const inputs = await Promise.all(
    resolvedPaths.map(async (sourcePath) => {
      let sourceValue: Record<string, unknown> | null = null;
      let id = fileId(sourcePath);
      let declaredId: string | null = null;
      let world: string | null = null;
      try {
        const value: unknown = JSON.parse(await readFile(sourcePath, "utf8"));
        if (value && typeof value === "object" && !Array.isArray(value)) {
          sourceValue = value as Record<string, unknown>;
          if (typeof sourceValue.id === "string" && STORY_ID.test(sourceValue.id)) {
            id = sourceValue.id;
            declaredId = sourceValue.id;
          }
          if (typeof sourceValue.world === "string") world = sourceValue.world;
        }
        const story = parseStoryFile(value);
        return { sourcePath, sourceValue, story, id: story.id, declaredId: story.id, world: story.world, failure: null };
      } catch (error) {
        return { sourcePath, sourceValue, story: null, id, declaredId, world, failure: messageOf(error) };
      }
    }),
  );
  const idPaths = new Map<string, string>();
  for (const input of inputs) {
    if (!input.declaredId) continue;
    const previousPath = idPaths.get(input.declaredId);
    if (previousPath) throw new Error(`run contains duplicate story id "${input.declaredId}" in ${previousPath} and ${input.sourcePath}`);
    idPaths.set(input.declaredId, input.sourcePath);
  }

  const budget = new BotBudget(options.maxUsd);
  const runPath = path.join(options.outputDirectory, "run.json");
  await mkdir(options.outputDirectory, { recursive: true });
  await writeFile(runPath, "[]\n", { flag: "wx" });

  const records: (BenchRunStory | undefined)[] = Array.from({ length: storyFiles.length });
  let writes = Promise.resolve();
  const persist = (index: number, record: BenchRunStory) => {
    records[index] = record;
    const output = `${JSON.stringify(records.filter((item): item is BenchRunStory => item !== undefined), null, 2)}\n`;
    const next = writes.then(
      () => writeFile(runPath, output),
      () => writeFile(runPath, output),
    );
    writes = next;
    return next;
  };

  const processInput = async (input: (typeof inputs)[number], index: number) => {
    const { story, world } = input;
    let { failure } = input;
    const { sourcePath, sourceValue, id } = input;
    let view: ReaderStory | null = null;
    let seconds: number[] = [];
    let runtimeStoryId: string | null = null;
    if (story && !failure) {
      try {
        if (!sourceValue) throw new Error("story file does not contain an object");
        const result = await playStory(db, sourcePath, story, sourceValue, options, () => budget.stopped);
        ({ storyId: runtimeStoryId, view, seconds, failure } = result);
      } catch (error) {
        failure = messageOf(error);
      }
    }

    let costUsd = 0;
    if (runtimeStoryId) {
      try {
        costUsd = await storyCost(db, runtimeStoryId);
      } catch (error) {
        failure ??= `could not read story cost: ${messageOf(error)}`;
      }
    }
    if (story) {
      try {
        await writeFile(path.join(options.outputDirectory, `${story.id}.md`), renderPage("A", shownStory(view)), { flag: "wx" });
      } catch (error) {
        failure ??= `could not write the story file: ${messageOf(error)}`;
      }
    }

    await persist(index, {
      storyId: id,
      dbStoryId: runtimeStoryId,
      world,
      chaptersFinished: view?.chapters.filter((chapter) => chapter.complete).length ?? 0,
      words: wordsIn(view),
      costUsd,
      seconds,
      failure,
    });
  };

  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < inputs.length) {
      const index = nextIndex++;
      await processInput(inputs[index], index);
    }
  };
  await withBudget(budget, async () => {
    const workers = Array.from({ length: Math.min(parallel, inputs.length) }, () => worker());
    await Promise.all(workers);
  });
  await writes;
  return {
    stories: records.filter((item): item is BenchRunStory => item !== undefined),
    spentUsd: budget.spentUsd,
  };
}
