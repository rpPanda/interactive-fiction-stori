import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Db } from "@/src/db";
import { BotBudget } from "@/src/botrun/spend";
import { withBudget } from "@/src/llm/budget";
import { keepWriting, makeChoice, startStory } from "@/src/story/play";
import { StoryPlan as StoryPlanSchema, type StoryPlan } from "@/src/story/plan";
import { Settings as SettingsSchema, type Settings } from "@/src/story/state";
import { storyView, type ReaderStory } from "@/src/story/view";

/** A plan ready for playback, or a refused plan kept with the reasons it could not be made. */
export interface BenchStoryFile {
  id: string;
  world: string;
  plan: StoryPlan | null;
  settings: Settings;
  route: string[];
  problems?: string[];
}

/** One flat record in run.json. Seconds are ordered by chapter and measure start/choice to completion. */
export interface BenchRunStory {
  storyId: string;
  chaptersFinished: number;
  words: number;
  costUsd: number;
  seconds: number[];
  failure: string | null;
}

export interface BenchRunOptions {
  maxUsd: number;
  outputDirectory: string;
  chapters?: number;
}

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
  if (typeof raw.id !== "string" || !/^[a-z0-9_-]+$/i.test(raw.id)) throw new Error("story id must contain only letters, numbers, _ or -");
  if (typeof raw.world !== "string" || !raw.world) throw new Error("story file needs a world id");
  const settings = SettingsSchema.safeParse(raw.settings);
  if (!settings.success) throw new Error(`invalid story settings: ${settings.error.issues.map((issue) => issue.message).join("; ")}`);
  const plan = raw.plan === null ? null : StoryPlanSchema.safeParse(raw.plan);
  if (plan !== null && !plan.success) throw new Error("story file has an invalid plan");
  if (!Array.isArray(raw.route) || !raw.route.every((action) => typeof action === "string")) throw new Error("story route must be a list of action ids");
  if (raw.problems !== undefined && (!Array.isArray(raw.problems) || !raw.problems.every((problem) => typeof problem === "string"))) {
    throw new Error("story plan problems must be a list of strings");
  }
  return {
    id: raw.id,
    world: raw.world,
    plan: plan === null ? null : plan.data,
    settings: settings.data,
    route: [...raw.route] as string[],
    ...(raw.problems ? { problems: raw.problems as string[] } : {}),
  };
}

async function failedChapterReason(db: Db, storyId: string): Promise<string | null> {
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "error"])
    .where("story_id", "=", storyId)
    .where("error", "is not", null)
    .orderBy("number")
    .orderBy("branch")
    .execute();
  if (!rows.length) return null;
  return rows.map((row) => `chapter ${row.number}${row.branch ? ` (${row.branch})` : ""}: ${row.error}`).join("; ");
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

function markdownFor(story: BenchStoryFile, view: ReaderStory | null): string {
  const lines = [`# ${story.plan?.title ?? story.id}`, ""];
  if (!view) return `${lines.join("\n")}No chapter was available.\n`;
  for (const chapter of view.chapters) {
    lines.push(`## ${chapter.number}. ${chapter.title}`, "");
    for (const paragraph of chapter.paragraphs) lines.push(paragraph.text, "");
    if (chapter.choices.length) {
      lines.push("Choices offered:", "");
      for (const choice of chapter.choices) {
        lines.push(`- ${choice.label}${chapter.chosen?.id === choice.id ? " **(taken)**" : ""}`);
      }
      lines.push("");
    }
  }
  if (view.ending) {
    lines.push(`## Ending: ${view.ending.tone}`, "", view.ending.line, "");
    for (const paragraph of view.ending.epilogue) lines.push(paragraph.text, "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

async function playStory(
  db: Db,
  sourcePath: string,
  story: BenchStoryFile,
  options: BenchRunOptions,
): Promise<{ storyId: string | null; view: ReaderStory | null; seconds: number[]; failure: string | null }> {
  if (!story.plan) {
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
    let chapterStarted = performance.now();
    storyId = await startStory(db, story.world, story.plan, story.settings);
    let routeIndex = 0;
    for (;;) {
      let writingError: unknown;
      try {
        await keepWriting(db, storyId);
      } catch (error) {
        writingError = error;
      }

      try {
        view = await storyView(db, storyId);
      } catch (error) {
        failure = `could not read the story: ${messageOf(error)}`;
        break;
      }
      if (!view) {
        failure = "the started story could not be read";
        break;
      }

      const chapter = view.chapters.at(-1);
      if (chapter?.complete) seconds.push(Number(((performance.now() - chapterStarted) / 1000).toFixed(3)));
      if (writingError || view.failed) {
        failure = (await failedChapterReason(db, storyId).catch(() => null)) ?? messageOf(writingError ?? "a chapter could not be written");
        break;
      }
      if (!chapter) {
        failure = "no chapter was available after writing";
        break;
      }
      if (!chapter.complete) {
        failure = (await failedChapterReason(db, storyId).catch(() => null)) ?? `chapter ${chapter.number} did not complete`;
        break;
      }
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
      const choiceStarted = performance.now();
      try {
        await makeChoice(db, storyId, choice.id);
      } catch (error) {
        failure = (await failedChapterReason(db, storyId).catch(() => null)) ?? messageOf(error);
        break;
      }
      if (savedAction === undefined) {
        story.route.push(choice.id);
        try {
          await writeFile(sourcePath, `${JSON.stringify(story, null, 2)}\n`);
        } catch (error) {
          failure = `could not save the story route: ${messageOf(error)}`;
          break;
        }
      }
      routeIndex += 1;
      chapterStarted = choiceStarted;
    }
  } catch (error) {
    failure = messageOf(error);
  }
  return { storyId, view, seconds, failure };
}

function fileId(filePath: string): string {
  return path.parse(filePath).name || "unknown-story";
}

/**
 * Runs each bench story in order. The budget spans every story and every nested production model call; run.json is replaced
 * after each story so completed work survives a later failure or a cap halt.
 */
export async function runBenchStories(db: Db, storyFiles: string[], options: BenchRunOptions): Promise<BenchRunStory[]> {
  const budget = new BotBudget(options.maxUsd);
  const runPath = path.join(options.outputDirectory, "run.json");
  await mkdir(options.outputDirectory, { recursive: true });
  await writeFile(runPath, "[]\n", { flag: "wx" });

  const records: BenchRunStory[] = [];
  await withBudget(budget, async () => {
    for (const sourcePath of storyFiles) {
      let story: BenchStoryFile | null = null;
      let failure: string | null = null;
      try {
        story = parseStoryFile(JSON.parse(await readFile(sourcePath, "utf8")));
      } catch (error) {
        failure = messageOf(error);
      }

      const id = story?.id ?? fileId(sourcePath);
      let view: ReaderStory | null = null;
      let seconds: number[] = [];
      let runtimeStoryId: string | null = null;
      if (story && !failure) {
        const result = await playStory(db, sourcePath, story, options);
        ({ storyId: runtimeStoryId, view, seconds, failure } = result);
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
          await writeFile(path.join(options.outputDirectory, `${story.id}.md`), markdownFor(story, view), { flag: "wx" });
        } catch (error) {
          failure ??= `could not write the story file: ${messageOf(error)}`;
        }
      }

      records.push({
        storyId: id,
        chaptersFinished: view?.chapters.filter((chapter) => chapter.complete).length ?? 0,
        words: wordsIn(view),
        costUsd,
        seconds,
        failure,
      });
      await writeFile(runPath, `${JSON.stringify(records, null, 2)}\n`);
      if (budget.stopped) break;
    }
  });
  return records;
}
