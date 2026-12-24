import { execFile } from "node:child_process";
import { watch as watchFs } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import type { ReaderStory } from "@/src/story/view";
import { createTestDb } from "./test-db";

vi.mock("@/src/story/play", () => ({
  prepare: vi.fn(),
  keepWriting: vi.fn(),
  makeChoice: vi.fn(),
}));
vi.mock("@/src/story/store", () => ({
  createStory: vi.fn(),
}));
vi.mock("@/src/story/view", () => ({
  storyView: vi.fn(),
}));

import { keepWriting, makeChoice, prepare } from "@/src/story/play";
import { createStory } from "@/src/story/store";
import { storyView } from "@/src/story/view";
import { readRun as readStatsRun } from "@/eval/story-quality/stats";
import { readCountInputs, readRun as readMeasuredRun } from "@/scripts/quality-measure";
import { runBenchStories } from "@/eval/story-quality/bench/run";

const runCommand = promisify(execFile);
let privateRoot: string;
const tempDirs: string[] = [];

let db: Db;
let drop: () => Promise<void>;
let worldId: string;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Quality bench test world" }).execute();
  privateRoot = await mkdtemp(path.join(os.tmpdir(), "quality-bench-test-"));
});

afterAll(async () => {
  await drop();
  await rm(privateRoot, { recursive: true, force: true });
});

afterEach(async () => {
  vi.clearAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function setupStory(route: string[]) {
  const directory = await mkdtemp(path.join(privateRoot, "bench-test-"));
  tempDirs.push(directory);
  const storyId = randomUUID();
  const sourcePath = path.join(directory, `${storyId}.json`);
  await db.insertInto("story").values({ id: storyId, world_id: worldId }).execute();
  await writeFile(
    sourcePath,
    `${JSON.stringify({ id: storyId, world: worldId, plan: PLAN, settings: SETTINGS, route, planningCostUsd: 0.125, metadata: { note: "preserve this" } }, null, 2)}\n`,
  );
  vi.mocked(createStory).mockResolvedValue(storyId);
  vi.mocked(prepare).mockResolvedValue(undefined as never);
  const made: string[] = [];
  vi.mocked(keepWriting).mockImplementation(async (_db, id) => {
    const number = made.length + 1;
    const branch = number === 1 ? "" : made[number - 2];
    await db
      .insertInto("story_chapter")
      .values({
        story_id: id,
        number,
        branch: branch!,
        brief: "{}",
        title: `Chapter ${number}`,
        paragraphs: "[]",
        complete: true,
        first_visible_at: sql<Date>`clock_timestamp()`,
      })
      .execute();
  });
  vi.mocked(makeChoice).mockImplementation(async (_db, _id, action) => {
    made.push(action);
    return undefined as never;
  });
  vi.mocked(storyView).mockImplementation(async () => {
    const current = made.length + 1;
    const chapters = Array.from({ length: current }, (_, index) => {
      const number = index + 1;
      const choices = number === 1
        ? [{ id: "search-room", label: "Search the room" }, { id: "follow-ned", label: "Follow Ned" }]
        : number === 2
          ? [{ id: "accuse-hurd", label: "Name Hurd" }, { id: "accuse-lisle", label: "Name Lisle" }]
          : [];
      const selected = made[number - 1];
      return {
        number,
        title: `Chapter ${number}`,
        complete: true,
        paragraphs: [{ id: `${number}.1`, text: `Chapter ${number} words.` }],
        choices,
        chosen: selected ? { id: selected, told: selected } : null,
      };
    });
    return {
      chapters,
      ending: current === 3 ? { tone: "hopeful", line: "The truth comes out.", epilogue: [] } : null,
      failed: false,
    } as ReaderStory;
  });
  return { directory, sourcePath, storyId, made };
}

async function recordStoryCost(storyId: string, costUsd: string) {
  await db
    .insertInto("model_call")
    .values({
      id: randomUUID(),
      stage: "story-chapter",
      unit: `story/${storyId}/1/start`,
      prompt_id: "quality-bench-test",
      prompt_version: 1,
      provider: "openai",
      model: "test-model",
      settings: "{}",
      request_sha256: randomUUID(),
      request: "{}",
      latency_ms: 1,
      attempt: 1,
      fallback_used: false,
      cost_usd: costUsd,
    })
    .execute();
}

describe("quality bench story runner", () => {
  it("writes a run folder that the count and the stats read", async () => {
    const { directory, sourcePath, storyId } = await setupStory(["follow-ned", "accuse-hurd"]);
    const outputDirectory = path.join(directory, "run");
    await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    const counted = await readCountInputs(await readMeasuredRun(outputDirectory));
    expect(counted).toMatchObject([{ dbStoryId: storyId, chaptersFinished: 3, text: expect.stringContaining("Chapter 2 words.") }]);
    const [stats] = await readStatsRun(outputDirectory);
    expect(stats.page?.chapters.map((chapter) => chapter.paragraphs)).toEqual([["Chapter 1 words."], ["Chapter 2 words."], ["Chapter 3 words."]]);
  });

  it("replays every stored route choice", async () => {
    const { directory, sourcePath, made } = await setupStory(["follow-ned", "accuse-hurd"]);
    const outputDirectory = path.join(directory, "run");

    const { stories, spentUsd } = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(made).toEqual(["follow-ned", "accuse-hurd"]);
    expect(stories[0]).toMatchObject({ storyId: path.basename(sourcePath, ".json"), dbStoryId: path.basename(sourcePath, ".json"), world: worldId, chaptersFinished: 3, failure: null });
    expect(vi.mocked(createStory).mock.calls[0][2]).toMatchObject({ kind: "story.start", plan: PLAN, settings: SETTINGS });
    expect(prepare).toHaveBeenCalledWith(db, path.basename(sourcePath, ".json"));
    expect(spentUsd).toBe(0);
    expect(JSON.parse(await readFile(path.join(outputDirectory, "run.json"), "utf8"))).toEqual(stories);
    const page = await readFile(path.join(outputDirectory, `${path.basename(sourcePath, ".json")}.md`), "utf8");
    expect(page).toContain("# Story A");
    expect(page).toContain("## Chapter 1");
    expect(page).toContain("## Ending");
  });

  it("measures first visibility from the database start and choice clocks, clamps negatives, and gives prewritten chapters zero", async () => {
    const { directory, sourcePath, made } = await setupStory([]);
    const outputDirectory = path.join(directory, "run");
    const storyId = path.basename(sourcePath, ".json");
    await db
      .insertInto("story_chapter")
      .values({
        story_id: storyId,
        number: 1,
        branch: "",
        brief: "{}",
        title: "Prewritten chapter",
        paragraphs: "[]",
        complete: true,
        first_visible_at: new Date("2020-01-01T00:00:00.000Z"),
      })
      .execute();
    vi.mocked(keepWriting).mockImplementation(async (_db, id) => {
      const number = made.length + 1;
      if (number === 1) return;
      const branch = made[number - 2];
      const firstVisible = number === 2
        ? sql<Date>`clock_timestamp() + interval '2 seconds'`
        : sql<Date>`clock_timestamp() - interval '10 seconds'`;
      await db
        .insertInto("story_chapter")
        .values({
          story_id: id,
          number,
          branch: branch!,
          brief: "{}",
          title: `Chapter ${number}`,
          paragraphs: "[]",
          complete: true,
          first_visible_at: firstVisible,
        })
        .execute();
    });

    const { stories } = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });
    const [prewritten, afterChoice, pastVisibility] = stories[0].seconds;

    expect(prewritten).toBe(0);
    expect(afterChoice).toBeGreaterThan(1.5);
    expect(afterChoice).toBeLessThan(5);
    expect(pastVisibility).toBe(0);
  });

  it("ignores a failed sibling branch when the chosen chapter is complete and the view is healthy", async () => {
    const { directory, sourcePath, storyId } = await setupStory(["follow-ned", "accuse-hurd"]);
    const outputDirectory = path.join(directory, "run");
    vi.mocked(keepWriting).mockImplementationOnce(async (_db, id) => {
      await db
        .insertInto("story_chapter")
        .values({
          story_id: id,
          number: 1,
          branch: "",
          brief: "{}",
          title: "Chapter 1",
          paragraphs: "[]",
          complete: true,
          first_visible_at: sql<Date>`clock_timestamp()`,
        })
        .execute();
      await db
        .insertInto("story_chapter")
        .values({
          story_id: id,
          number: 2,
          branch: "search-room",
          brief: "{}",
          title: "Failed sibling",
          paragraphs: "[]",
          complete: false,
          error: "failed sibling branch",
        })
        .execute();
      throw new Error("one unchosen branch failed");
    });

    const { stories } = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(stories[0]).toMatchObject({ dbStoryId: storyId, chaptersFinished: 3, failure: null });
  });

  it("writes a later finished record while an earlier input is still running", async () => {
    const first = await setupStory([]);
    const second = await setupStory([]);
    const firstValue = JSON.parse(await readFile(first.sourcePath, "utf8"));
    const secondValue = JSON.parse(await readFile(second.sourcePath, "utf8"));
    firstValue.settings.protagonist.name = "first-in-input-order";
    secondValue.settings.protagonist.name = "second-in-input-order";
    await writeFile(first.sourcePath, `${JSON.stringify(firstValue)}\n`);
    await writeFile(second.sourcePath, `${JSON.stringify(secondValue)}\n`);

    let firstStartedResolve!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      firstStartedResolve = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    vi.mocked(createStory).mockImplementation(async (_db, _worldId, start) =>
      start.settings.protagonist.name === "first-in-input-order" ? first.storyId : second.storyId,
    );
    vi.mocked(keepWriting).mockImplementation(async (_db, id) => {
      if (id === first.storyId) {
        firstStartedResolve();
        await firstGate;
      }
      await db
        .insertInto("story_chapter")
        .values({
          story_id: id,
          number: 1,
          branch: "",
          brief: "{}",
          title: "Chapter 1",
          paragraphs: "[]",
          complete: true,
          first_visible_at: sql<Date>`clock_timestamp()`,
        })
        .execute();
    });
    vi.mocked(storyView).mockImplementation(async () => ({
      chapters: [{ number: 1, title: "Chapter 1", complete: true, paragraphs: [{ id: "1.1", text: "One finished chapter." }], choices: [], chosen: null }],
      ending: { tone: "hopeful", line: "Done.", epilogue: [] },
      failed: false,
    }) as unknown as ReaderStory);

    const outputDirectory = path.join(first.directory, "parallel-run");
    await mkdir(outputDirectory);
    const runPath = path.join(outputDirectory, "run.json");
    let recordWrittenResolve!: () => void;
    const recordWritten = new Promise<void>((resolve) => {
      recordWrittenResolve = resolve;
    });
    const watcher = watchFs(outputDirectory, () => {
      void readFile(runPath, "utf8")
        .then((contents) => {
          const records = JSON.parse(contents) as { storyId: string }[];
          if (records.some((record) => record.storyId === second.storyId)) recordWrittenResolve();
        })
        .catch(() => undefined);
    });
    let runFinished = false;
    const running = runBenchStories(db, [first.sourcePath, second.sourcePath], { maxUsd: 1, outputDirectory, parallel: 2 }).then((result) => {
      runFinished = true;
      return result;
    });

    try {
      await firstStarted;
      await recordWritten;
      const partial = JSON.parse(await readFile(runPath, "utf8")) as { storyId: string }[];
      expect(partial.map((record) => record.storyId)).toEqual([second.storyId]);
      expect(runFinished).toBe(false);
    } finally {
      releaseFirst();
      watcher.close();
      await running;
    }

    const { stories } = await running;
    expect(stories.map((record) => record.storyId)).toEqual([first.storyId, second.storyId]);
  });

  it("refuses duplicate paths and ids before creating a story", async () => {
    const { directory, sourcePath } = await setupStory([]);
    const duplicatePath = path.join(directory, "duplicate-id.json");
    await writeFile(duplicatePath, await readFile(sourcePath, "utf8"));

    await expect(
      runBenchStories(db, [sourcePath, path.relative(process.cwd(), sourcePath)], { maxUsd: 1, outputDirectory: path.join(directory, "duplicate-paths") }),
    ).rejects.toThrow(/duplicate resolved story paths/);
    await expect(
      runBenchStories(db, [sourcePath, duplicatePath], { maxUsd: 1, outputDirectory: path.join(directory, "duplicate-ids") }),
    ).rejects.toThrow(/duplicate story id/);
    expect(createStory).not.toHaveBeenCalled();
  });

  it("keeps the created story id and sums only its costs when initial preparation fails", async () => {
    const { directory, sourcePath, storyId } = await setupStory([]);
    const otherStoryId = randomUUID();
    await recordStoryCost(storyId, "0.125000");
    await recordStoryCost(storyId, "0.250000");
    await recordStoryCost(otherStoryId, "0.900000");
    vi.mocked(prepare).mockRejectedValue(new Error("first chapter title failed"));
    const outputDirectory = path.join(directory, "run");

    const { stories } = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(stories[0]).toMatchObject({ dbStoryId: storyId, failure: "first chapter title failed" });
    expect(stories[0].costUsd).toBeCloseTo(0.375);
  });

  it("takes first choices and saves the route back to an initially empty story file", async () => {
    const { directory, sourcePath, made } = await setupStory([]);
    const outputDirectory = path.join(directory, "run");

    await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(made).toEqual(["search-room", "accuse-hurd"]);
    expect(JSON.parse(await readFile(sourcePath, "utf8"))).toMatchObject({
      route: ["search-room", "accuse-hurd"],
      planningCostUsd: 0.125,
      metadata: { note: "preserve this" },
    });
  });

  it("requires spend caps and refuses an existing plan target before planning", async () => {
    const env = {
      ...process.env,
      DATABASE_URL: "postgres://eoo:eoo@localhost:54391/eoo_quality",
      CLOUD_DATABASE_URL: "",
      PGHOST: "",
      PGHOSTADDR: "",
      PGSERVICE: "",
      PGSERVICEFILE: "",
      OPENAI_API_KEY: "",
      ANTHROPIC_API_KEY: "",
    };
    const refused = await runCommand("npx", ["tsx", "scripts/quality-bench.ts", "run", "--story", "unused.json"], { cwd: process.cwd(), env }).then(
      () => null,
      (error: { stderr: string }) => error,
    );

    expect(refused?.stderr).toMatch(/--max-usd is required/);
    const refusedPlan = await runCommand("npx", ["tsx", "scripts/quality-bench.ts", "plan", "--world", worldId], { cwd: process.cwd(), env }).then(
      () => null,
      (error: { stderr: string }) => error,
    );
    expect(refusedPlan?.stderr).toMatch(/--max-usd is required/);

    const existingTarget = path.join(privateRoot, "already-planned.json");
    await writeFile(existingTarget, "keep this");
    const refusedExisting = await runCommand(
      "npx",
      ["tsx", "scripts/quality-bench.ts", "plan", "--world", worldId, "--max-usd", "1", "--out", existingTarget],
      { cwd: process.cwd(), env },
    ).then(
      () => null,
      (error: { stderr: string }) => error,
    );
    expect(refusedExisting?.stderr).toMatch(/refusing to overwrite existing story file/);
    expect(await readFile(existingTarget, "utf8")).toBe("keep this");
  });

  it("reports the failed chapter's stored reason", async () => {
    const { directory, sourcePath, storyId } = await setupStory([]);
    const outputDirectory = path.join(directory, "run");
    await db
      .insertInto("story_chapter")
      .values({
        story_id: storyId,
        number: 1,
        branch: "",
        brief: "{}",
        title: "Chapter one",
        paragraphs: "[]",
        complete: false,
        error: "chapter editor rejected the prose",
      })
      .execute();
    vi.mocked(keepWriting).mockRejectedValue(new Error("chapter write failed"));
    vi.mocked(storyView).mockResolvedValue({ chapters: [], ending: null, failed: true } as unknown as ReaderStory);

    const { stories } = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(stories[0].failure).toContain("chapter 1");
    expect(stories[0].failure).toContain("chapter editor rejected the prose");
    expect(JSON.parse(await readFile(path.join(outputDirectory, "run.json"), "utf8"))[0].failure).toContain("chapter editor rejected the prose");
  });
});
