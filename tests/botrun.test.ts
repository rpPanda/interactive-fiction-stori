import { execFile } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runBot, type BotDeps } from "@/src/botrun/bot";
import { pick, seeded } from "@/src/botrun/choose";
import { realClock, VirtualClock } from "@/src/botrun/clock";
import { DEFAULT_WPM, readingMs } from "@/src/botrun/pace";
import { NEW_PEOPLE_SOFT_MAX, peopleByAct, percentile, renderReport, stat, summarize } from "@/src/botrun/report";
import { runBots } from "@/src/botrun/run";
import { BotBudget, botScope } from "@/src/botrun/spend";
import { StubEngine, type StubOptions } from "@/src/botrun/stub";
import { SITE_EFFORTS, siteModelFor } from "@/src/llm/providers";
import type { BeginSpec, Clock, RunConfig } from "@/src/botrun/types";
import { startPlan, wholePlan } from "./story-acts-fixture";

// No model, database or network anywhere: the stub engine stands in for the story service, on a virtual clock.
const run = promisify(execFile);

const config = (over: Partial<RunConfig> = {}): RunConfig => ({
  world: "stub",
  genre: "mystery",
  length: "short",
  cast: "leads-present",
  seat: null,
  stories: 1,
  concurrency: 1,
  seed: 7,
  pace: { wpm: DEFAULT_WPM },
  policy: [],
  model: "stub",
  dryRun: true,
  capUsd: null,
  ...over,
});

function setup(over: Partial<RunConfig> = {}, stub: Partial<StubOptions> = {}, cap: number | null = null) {
  const clock = new VirtualClock();
  const budget = cap === null ? null : new BotBudget(cap);
  // The report's arithmetic is checked at the chapters it was written for (3, 10, 20); the engine's own counts for new stories are terms.ts's.
  const engine = new StubEngine({ clock, budget, chapters: { short: 3, medium: 10, novel: 20 }, ...stub });
  const cfg = config({ capUsd: cap, ...over });
  const bot = { engine, clock, pace: cfg.pace, pollMs: 2_500, stallMs: 20 * 60_000, maxRetries: 2, settleMs: 1_000, policy: cfg.policy };
  const start = cfg.length === "short" ? ("shelf" as const) : ("ask" as const);
  return { clock, engine, budget, cfg, bot, start, go: () => runBots({ config: cfg, runId: "t", start, bot, budget }) };
}

describe("a bot run on the stub engine", () => {
  it("reads a short story from its first paragraph to its ending, choosing at each chapter", async () => {
    const { go } = setup();
    const report = await go();
    const [story] = report.stories;
    expect(story).toMatchObject({ status: "ended", error: null, start: "shelf", planMs: null });
    expect(story.chapters.map((c) => c.number)).toEqual([1, 2, 3]);
    expect(story.route).toHaveLength(2);
    expect(["hopeful", "bittersweet", "dark"]).toContain(story.ending);
    expect(report.totals).toMatchObject({ stories: 1, ended: 1, failed: 0, chaptersRead: 3 });
    // Three chapters at the stub's $0.03.
    expect(story.audit?.costUsd).toBeCloseTo(0.09, 6);
    expect(report.totals.endings[story.ending!]).toBe(1);
  });

  it("stops before the cap would be passed: nothing more is begun, the stories in flight stop where they are, and what was spent stays under it", async () => {
    const { go, budget } = setup({ length: "medium", stories: 6, concurrency: 3 }, {}, 0.5);
    const report = await go();
    expect(report.halted).toMatchObject({ reason: "cap" });
    expect(report.spentUsd).toBeLessThanOrEqual(0.5);
    expect(budget!.spentUsd).toBeLessThanOrEqual(0.5);
    expect(report.totals.failed).toBe(0);
    expect(report.totals.halted).toBeGreaterThan(0);
    // The bots that were in flight stopped at a chapter they had come to; later stories were not begun.
    expect(report.stories.length).toBeLessThanOrEqual(3);
    expect(report.stories.every((s) => s.status === "halted" && s.chapters.length < 10)).toBe(true);
  });

  it("begins no story once one has failed: the stories in flight finish, and the report says so", async () => {
    const { engine, cfg, bot, start, budget } = setup({ stories: 5, concurrency: 2 });
    const begin = engine.begin.bind(engine);
    engine.begin = async (spec) => {
      if (spec.index === 0) throw new Error("no title on the shelf");
      return begin(spec);
    };
    const report = await runBots({ config: cfg, runId: "t", start, bot, budget });
    expect(report.stories.map((s) => [s.index, s.status])).toEqual([
      [0, "failed"],
      [1, "ended"],
    ]);
    expect(report.halted).toMatchObject({ reason: "stopped", message: "stopped after a failed story" });
    expect(renderReport(report)).toMatch(/STOPPED: stopped after a failed story \(stopped\); stories in flight finished/);
  });

  it("computes the report: cost per chapter and per act break, waits, holds, retries, endings and the failures behind them", async () => {
    // A slow act plan makes an interlude at each of a medium story's two act breaks; chapter 3 is held once.
    const { go } = setup({ length: "medium", cast: "leads-central", stories: 2, concurrency: 2 }, { actPlanMs: 900_000, holds: [3] });
    const report = await go();
    const t = report.totals;
    expect(t).toMatchObject({ stories: 2, ended: 2, chaptersRead: 20, holds: 2, readerRetries: 2 });
    // Each story: an ask's plan, ten chapters, a held chapter written again, two act plans.
    const perStory = 0.05 + 11 * 0.03 + 2 * 0.06;
    expect(t.costUsd).toBeCloseTo(2 * perStory, 6);
    expect(t.costPerStoryUsd).toBeCloseTo(perStory, 4);
    expect(t.costPerChapterUsd).toBeCloseTo((2 * perStory) / 20, 4);
    expect(t.costPerActBreakUsd).toBeCloseTo(0.06, 6);
    // The plan the story started with is its own cost, not an act break's.
    expect(t.costPerInitialPlanUsd).toBeCloseTo(0.05, 6);
    expect(t.costPerActUsd).toBeCloseTo(perStory / 3, 4);
    // At the end of chapters 3 and 6, the last of an act, the choices wait for the act's plan.
    expect(t.interludes.count).toBe(4);
    expect(report.stories[0].chapters.filter((c) => c.endInterludeMs !== null).map((c) => c.number)).toEqual([3, 6]);
    expect(t.interludes.totalMs).toBeGreaterThan(4 * 600_000);
    expect(t.actPlanMs).toMatchObject({ n: 4, p50: 900_000, p95: 900_000 });
    expect(t.actBreakWaitMs.n).toBe(4);
    expect(t.actBreakWaitMs.p95!).toBeGreaterThan(600_000);
    expect(t.planMs.p50).toBe(90_000);
    expect(t.runMs.n).toBe(2);
    const kinds = report.failures.map((f) => f.kind);
    expect(kinds.filter((k) => k === "interlude")).toHaveLength(4);
    expect(kinds).toContain("hold");
    // Chapters that open an act are the two the plan is waited on for.
    expect(report.stories[0].chapters.filter((c) => c.opensPart).map((c) => c.number)).toEqual([4, 7]);
    expect(renderReport(report)).toMatch(/DRY RUN.*\n[\s\S]*interlude waits: 4/);
  });

  it("has no interlude when the act plan is ready before the reader needs it", async () => {
    const { go } = setup({ length: "medium", cast: "leads-central", stories: 2, concurrency: 2 }, { actPlanMs: 20_000 });
    const report = await go();
    expect(report.totals.interludes.count).toBe(0);
    expect(report.failures).toEqual([]);
  });

  it("says whether the act path ran for each story, and by whom each act was planned", async () => {
    // Settings of the reader's own (a cast, a seat): planned act by act, the showrunner for the first act and each break, the part planner standing in for act 3.
    const own = await setup({ length: "medium", cast: "leads-central", stories: 2, concurrency: 2 }, { fallbackActs: [3] }).go();
    expect(own.totals.actPath).toEqual({ storiesByAct: 2, storiesWhole: 0, agentActs: 4, fallbackActs: 2 });
    expect(own.stories[0].actPath).toMatchObject({ byAct: true, agent: 2, fallback: 1 });
    expect(own.stories[0].actPath!.acts.map((a) => [a.act, a.by])).toEqual([[1, "showrunner"], [2, "showrunner"], [3, "planner"]]);
    expect(renderReport(own)).toMatch(/2 stories planned act by act \(4 acts by the showrunner, 2 by the part planner\), 0 planned whole/);
    expect(renderReport(own)).not.toMatch(/WARNING/);
    const seat = await setup({ length: "medium", cast: "leads-present", seat: "arrival", stories: 1 }).go();
    expect(seat.totals.actPath.storiesByAct).toBe(1);
    // The plain ask is planned whole: no act waits on a plan, the report says so, and warns that no act break was measured.
    const plain = await setup({ length: "medium", cast: "leads-present", stories: 2, concurrency: 2 }, { actPlanMs: 900_000 }).go();
    expect(plain.totals.actPath).toEqual({ storiesByAct: 0, storiesWhole: 2, agentActs: 0, fallbackActs: 0 });
    expect(plain.totals.interludes.count).toBe(0);
    expect(plain.totals.costPerActBreakUsd).toBeNull();
    expect(renderReport(plain)).toMatch(/WARNING: the act path did not run for 2 stories/);
  });

  it("is repeatable from its seed and follows a policy list before choosing at random", async () => {
    const routes = async (seed: number, policy: string[] = []) => (await setup({ length: "medium", seed, policy, stories: 2, concurrency: 2 }).go()).stories.map((s) => s.route);
    expect(await routes(5)).toEqual(await routes(5));
    expect(await routes(5)).not.toEqual(await routes(6));
    const [first] = (await routes(5, ["first", "last", "2", "ask for"]))[0];
    expect(first).toBe("1-a");
    expect((await routes(5, ["first", "last", "2", "ask for"]))[0].slice(0, 4)).toEqual(["1-a", "2-b", "3-b", "4-b"]);
    const random = seeded(1);
    const choices = [{ id: "x", label: "One" }, { id: "y", label: "Two" }];
    expect(pick(choices, "no such words", random)).toBeDefined();
    expect(pick(choices, "last", random).id).toBe("y");
  });

  it("reads each chapter for the time its words take at the reading speed, or the fixed time given", async () => {
    const wpm = (await setup({}, { words: 1_190 }).go()).stories[0];
    for (const c of wpm.chapters) expect(c.readMs).toBe(readingMs(c.words, { wpm: DEFAULT_WPM }));
    expect(wpm.chapters[0].readMs).toBeGreaterThan(250_000);
    const fixed = (await setup({ pace: { wpm: DEFAULT_WPM, fixedSeconds: 45 } }).go()).stories[0];
    expect(fixed.chapters.map((c) => c.readMs)).toEqual([45_000, 45_000, 45_000]);
    expect(fixed.totalMs).toBeGreaterThanOrEqual(3 * 45_000);
  });
});

describe("reading-time pacing under fake timers", () => {
  afterEach(() => vi.useRealTimers());

  it("does not choose before the reading time has passed", async () => {
    vi.useFakeTimers();
    const clock: Clock = realClock;
    const engine = new StubEngine({ clock });
    const deps: Omit<BotDeps, "halted"> = { engine, clock, pace: { wpm: DEFAULT_WPM, fixedSeconds: 30 }, pollMs: 1_000, stallMs: 600_000, maxRetries: 1, settleMs: 0, policy: [] };
    const spec: BeginSpec = { index: 0, seed: 3, readerId: "botrun:t:0", length: "short", genre: "mystery", start: "shelf", cast: "leads-present", seat: null };
    const started = Date.now();
    const done = runBot(spec, { ...deps, halted: () => null });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(engine.choices).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(engine.choices).toHaveLength(1);
    expect(engine.choices[0].at - started).toBeGreaterThanOrEqual(30_000);
    await vi.advanceTimersByTimeAsync(400_000);
    const report = await done;
    expect(report.status).toBe("ended");
    expect(engine.choices[1].at - engine.choices[0].at).toBeGreaterThanOrEqual(30_000);
  });
});

describe("report statistics", () => {
  it("takes nearest-rank percentiles", () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    expect(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95)).toBe(19);
    expect(stat([3, 1, 2])).toEqual({ n: 3, p50: 2, p95: 3, max: 3 });
  });
});

describe("new people per act", () => {
  it("names the invented people each act brings on stage that no earlier act did, and those who return", () => {
    // The medium fixture invents everyone: four people open act 1, and each later act brings on one more (Roylott, Hurd, Farrant) while earlier ones return.
    const acts = peopleByAct(wholePlan());
    expect(acts.map((a) => a.fresh)).toEqual([["holmes", "watson", "ned", "lisle"], ["roylott"], ["hurd"], ["farrant"]]);
    expect(acts[2].returning).toEqual(["ned"]);
    expect(acts[3].returning).toEqual(expect.arrayContaining(["hurd", "lisle"]));
    // Only the acts planned in detail count: a story at its start has its first act.
    expect(peopleByAct(startPlan()).map((a) => a.fresh.length)).toEqual([4]);
    // The world's own people are no one's invention.
    const plan = wholePlan();
    expect(peopleByAct({ ...plan, cast: plan.cast.map((c) => ({ ...c, worldName: c.key === "roylott" ? "Dr. Grimesby Roylott" : c.worldName })) }).map((a) => a.fresh.length)).toEqual([4, 0, 1, 1]);
    // A plan of no parts is one act.
    expect(peopleByAct({ ...plan, parts: undefined }).map((a) => a.fresh.length)).toEqual([7]);
  });

  it("reports them per story and over the run, and the share of acts after the first that bring on more than the genre's skill says", async () => {
    const run = await setup({ length: "medium", cast: "leads-central", stories: 2, concurrency: 2 }).go();
    // The stub has no plan to read.
    expect(run.stories.every((s) => s.audit!.newPeople === null)).toBe(true);
    expect(run.totals.newPeople).toEqual({ stories: 0, firstAct: null, laterActs: 0, perLaterAct: null, overSoft: 0, shareOverSoft: null });
    expect(renderReport(run)).toMatch(/new people: not known/);
    // A mystery that brings on 3, 2, 3 and a romance that brings on 2, 1, 2: the mystery's second act is at its soft number of two, its third over it; the romance's first later act is at its one, the second over it.
    const [mystery, romance] = run.stories.map((s, i) => ({ ...s, genre: i ? "romance" : "mystery", audit: { ...s.audit!, newPeople: i ? [2, 1, 2] : [3, 2, 3] } }));
    expect(NEW_PEOPLE_SOFT_MAX).toEqual({ mystery: 2, romance: 1 });
    const report = summarize(run.config, [mystery, romance], run.spentUsd, null);
    expect(report.totals.newPeople).toEqual({ stories: 2, firstAct: 2.5, laterActs: 4, perLaterAct: 2, overSoft: 2, shareOverSoft: 0.5 });
    expect(renderReport(report)).toMatch(/new people: 2\.5 in the first act on average; 2 an act after the first; 2 of 4 acts \(50%\) brought on more than the genre's skill says/);
    expect(renderReport(report)).toMatch(/3\/2\/3\s/);
    // A short story has one act: no act after the first.
    const short = summarize(run.config, [{ ...mystery, audit: { ...mystery.audit, newPeople: [4] } }], 0, null);
    expect(short.totals.newPeople).toMatchObject({ stories: 1, firstAct: 4, laterActs: 0, perLaterAct: null, shareOverSoft: null });
  });
});

describe("the command lines", () => {
  const env = { ...process.env, OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" };

  it("refuse a paid run without --max-usd, before a key is read or the database is opened, and walk a dry run without one", async () => {
    const refused = await run("npx", ["tsx", "scripts/botrun.ts", "--world", "any", "--length", "short"], { env, cwd: process.cwd() }).then(
      () => null,
      (e: { stderr: string; code: number }) => e,
    );
    expect(refused?.stderr).toMatch(/--max-usd is required/);
    const dry = await run("npx", ["tsx", "scripts/botrun.ts", "--dry-run", "--stories", "2"], { env, cwd: process.cwd() });
    expect(dry.stdout).toMatch(/DRY RUN/);
    expect(dry.stdout).toMatch(/2 ended/);
    expect(dry.stdout).toMatch(/no file written/);
  }, 90_000);

  it("exits 2 when the cap halts the run, so a chained stage stops", async () => {
    const halted = await run("npx", ["tsx", "scripts/botrun.ts", "--dry-run", "--stories", "1", "--max-usd", "0.01"], { env, cwd: process.cwd() }).then(
      () => null,
      (e: { stdout: string; code: number }) => e,
    );
    expect(halted).toMatchObject({ code: 2 });
    expect(halted?.stdout).toMatch(/STOPPED: the cap of \$0\.01 would be passed \(cap\)/);
  }, 90_000);

  it("writes each finished story to a JSONL file beside the report, and the final output names it", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "botrun-"));
    const { stdout } = await run("npx", ["tsx", "scripts/botrun.ts", "--dry-run", "--stories", "2", "--out", path.join(dir, "run.json")], { env, cwd: process.cwd() });
    const lines = (await readFile(path.join(dir, "run.stories.jsonl"), "utf8")).trim().split("\n");
    expect(lines.map((line) => JSON.parse(line).index).sort()).toEqual([0, 1]);
    expect(stdout).toMatch(/each story as it finished: \S*run\.stories\.jsonl/);
  }, 90_000);
});

describe("the spend scope", () => {
  it("sends the efforts the site's keys send for each role, so cost and latency are what readers get, wherever the model is the site's own", () => {
    const env = { OPENAI_API_KEY: "sk-test-0123456789abcdef" };
    const site = botScope(null, env);
    expect(site.models).toEqual({ strong: siteModelFor("strong"), prose: siteModelFor("prose"), small: siteModelFor("small") });
    expect(site.efforts).toEqual({ strong: SITE_EFFORTS.strong, prose: SITE_EFFORTS.prose, small: SITE_EFFORTS.small });
    expect(SITE_EFFORTS).toEqual({ strong: "high", prose: "xhigh", small: "xhigh" });
    // One model for every role: only the roles it is the site's model for take the site's effort for them.
    const luna = botScope({ provider: "openai", model: siteModelFor("small"), effort: null }, env);
    expect(luna.efforts).toEqual({ prose: "xhigh", small: "xhigh" });
    expect(botScope({ provider: "openai", model: "gpt-6.2-sol", effort: null }, env).efforts).toBeUndefined();
  });

  it("is owned by 'botrun', uses one model for every role when overridden, and needs a key", () => {
    expect(() => botScope(null, {})).toThrow(/no key for openai/);
    const scope = botScope({ provider: "anthropic", model: "claude-haiku-5-5", effort: null }, { ANTHROPIC_API_KEY: "sk-ant-test-0123456789" });
    expect(scope).toMatchObject({ owner: "botrun", provider: "anthropic", models: { strong: "claude-haiku-5-5", prose: "claude-haiku-5-5", small: "claude-haiku-5-5" } });
    // Another provider's model keeps the effort each call site asks for.
    expect(scope.efforts).toBeUndefined();
  });
});
