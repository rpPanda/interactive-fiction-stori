import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  startStory: vi.fn(),
  keepWriting: vi.fn(),
  makeChoice: vi.fn(),
}));
vi.mock("@/src/story/view", () => ({
  storyView: vi.fn(),
}));

import { keepWriting, makeChoice, startStory } from "@/src/story/play";
import { storyView } from "@/src/story/view";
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
    `${JSON.stringify({ id: storyId, world: worldId, plan: PLAN, settings: SETTINGS, route }, null, 2)}\n`,
  );
  vi.mocked(startStory).mockResolvedValue(storyId);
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

describe("quality bench story runner", () => {
  it("replays every stored route choice", async () => {
    const { directory, sourcePath, made } = await setupStory(["follow-ned", "accuse-hurd"]);
    const outputDirectory = path.join(directory, "run");

    const { stories, spentUsd } = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(made).toEqual(["follow-ned", "accuse-hurd"]);
    expect(stories[0]).toMatchObject({ storyId: path.basename(sourcePath, ".json"), dbStoryId: path.basename(sourcePath, ".json"), world: worldId, chaptersFinished: 3, failure: null });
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
    const [prewritten, afterChoice, futureTimestamp] = stories[0].seconds;

    expect(prewritten).toBe(0);
    expect(afterChoice).toBeGreaterThan(1.5);
    expect(afterChoice).toBeLessThan(5);
    expect(futureTimestamp).toBe(0);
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

  it("takes first choices and saves the route back to an initially empty story file", async () => {
    const { directory, sourcePath, made } = await setupStory([]);
    const outputDirectory = path.join(directory, "run");

    await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(made).toEqual(["search-room", "accuse-hurd"]);
    expect(JSON.parse(await readFile(sourcePath, "utf8")).route).toEqual(["search-room", "accuse-hurd"]);
  });

  it("refuses a command-line run without a spend cap", async () => {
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
