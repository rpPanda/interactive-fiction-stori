import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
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
const privateRoot = path.join(os.homedir(), ".opencode", "plan", "story-quality");
const tempDirs: string[] = [];

let db: Db;
let drop: () => Promise<void>;
let worldId: string;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Quality bench test world" }).execute();
  await mkdir(privateRoot, { recursive: true });
});

afterAll(async () => drop());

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
  vi.mocked(keepWriting).mockResolvedValue(undefined);
  const made: string[] = [];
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

    const records = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(made).toEqual(["follow-ned", "accuse-hurd"]);
    expect(records[0]).toMatchObject({ chaptersFinished: 3, failure: null });
    expect(JSON.parse(await readFile(path.join(outputDirectory, "run.json"), "utf8"))).toEqual(records);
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

    const records = await runBenchStories(db, [sourcePath], { maxUsd: 1, outputDirectory });

    expect(records[0].failure).toContain("chapter 1");
    expect(records[0].failure).toContain("chapter editor rejected the prose");
    expect(JSON.parse(await readFile(path.join(outputDirectory, "run.json"), "utf8"))[0].failure).toContain("chapter editor rejected the prose");
  });
});
