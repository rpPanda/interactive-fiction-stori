import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { streamProse } from "@/src/story/telling/stream";
import { siteSpend, STORY_AGENT_STAGES, STORY_STAGES } from "@/src/llm/spend";
import { checkGates, loadGateRows, measure, p95, Thresholds } from "@/src/quality/gates";
import { createTestDb } from "./test-db";

const run = promisify(execFile);
let db: Db;
let url: string;
let drop: () => Promise<void>;
beforeAll(async () => {
  ({ db, url, drop } = await createTestDb());
});
afterAll(async () => drop());
beforeEach(async () => {
  await db.deleteFrom("model_call").execute();
});

interface Row {
  stage: string;
  unit?: string | null;
  usd?: number | null;
  attempt?: number;
  latency?: number;
  at?: Date;
  error?: string | null;
  firstTextMs?: number;
}
const insert = (r: Row) =>
  db
    .insertInto("model_call")
    .values({
      id: randomUUID(),
      stage: r.stage,
      unit: r.unit ?? null,
      prompt_id: "p",
      prompt_version: 1,
      provider: "openai",
      model: "m",
      settings: JSON.stringify(r.firstTextMs === undefined ? {} : { firstTextMs: r.firstTextMs }),
      request_sha256: "x",
      request: "{}",
      latency_ms: r.latency ?? 1000,
      attempt: r.attempt ?? 1,
      fallback_used: false,
      error: r.error ?? null,
      cost_usd: r.usd === null || r.usd === undefined ? null : r.usd.toFixed(6),
      created_at: r.at ?? new Date(),
    })
    .execute();

const T0 = Date.now() - 60 * 60 * 1000;
const at = (ms: number) => new Date(T0 + ms);
const SINCE = new Date(T0 - 1000);

/** Six chapters of one story, the sixth dear; three act plans with research and review under them. */
async function seed() {
  const s = "story/abc";
  for (let n = 1; n <= 6; n++) {
    const write = n === 6 ? 0.8 : 0.1;
    // Chapter 3's first write failed and was written again: the second is the one a reader waited for.
    if (n === 3) await insert({ stage: "story-chapter", unit: `${s}/${n}/start`, usd: 0.05, error: "truncated", firstTextMs: 99_000, at: at(n * 1000) });
    await insert({ stage: "story-chapter", unit: `${s}/${n}/start`, usd: write, firstTextMs: n === 6 ? 20_000 : 5_000, attempt: n === 3 ? 2 : 1, at: at(n * 1000 + 1) });
    await insert({ stage: "story-polish", unit: `${s}/${n}/start/polish`, usd: 0.02 });
    await insert({ stage: "story-memory", unit: `${s}/memory/${n}`, usd: 0.03, attempt: n === 2 ? 2 : 1 });
    await insert({ stage: "story-choices", unit: `${s}/choices/${n}`, usd: 0.01 });
  }
  // Not a chapter's cost: the title and a grade of another story's chapter are kept apart.
  await insert({ stage: "story-plan", unit: `${s}/title/1`, usd: 0.5 });
  // The plan the story started with, in its ask: its own cost and time, apart from the three act breaks below.
  await insert({ stage: "story-plan", unit: "ask/xyz", usd: 0.2, latency: 30_000, at: at(500_000) });
  await insert({ stage: "agent-showrunner", unit: "ask/xyz/showrunner/1", usd: 0.3, latency: 90_000, at: at(540_000) });
  for (let a = 1; a <= 3; a++) {
    const unit = `story/abc/act/${a}/showrunner/${a}`;
    const start = a * 1_000_000;
    // The act's first call began at `start` and ran 60 s; its last, a sub-agent's, ended `a` x 50 s after that.
    await insert({ stage: "agent-showrunner", unit, usd: 0.1, latency: 60_000, at: at(start + 60_000) });
    await insert({ stage: "agent-research", unit: `${unit}/research/1`, usd: 0.02, latency: 20_000, at: at(start + 60_000 + a * 50_000) });
  }
}

describe("the gates, from model_call rows", () => {
  it("measures cost per chapter and per act break, time to the first paragraph and to an act plan, and retries by stage", async () => {
    await seed();
    const m = measure(await loadGateRows(db, SINCE));
    // A chapter is its write, polish, memory and choices; the title is no chapter's.
    expect(m.chapterCostUsd).toMatchObject({ n: 6 });
    expect(m.chapterCostUsd.max).toBeCloseTo(0.8 + 0.02 + 0.03 + 0.01, 6);
    expect(m.chapterCostUsd.p95).toBeCloseTo(0.86, 6);
    // An act break is the calls under one act's unit, which is not the ask's plan: that is its own distribution.
    expect(m.actBreakCostUsd).toMatchObject({ n: 3, max: expect.closeTo(0.12, 6) });
    expect(m.askCostUsd).toMatchObject({ n: 1, max: expect.closeTo(0.5, 6) });
    expect(m.askPlanMs).toMatchObject({ n: 1, max: 90_000 });
    // The model's first text of the write that came out whole (what the writer costs in latency; what a reader waits is measured from the chapter's own stamp).
    expect(m.firstTextMs).toMatchObject({ n: 6, p95: 20_000, max: 20_000 });
    expect(m.firstParagraphMs.n).toBe(0);
    // From the first call sent to the last one ended: act 3 starts at 3,000 s, ends 60 s + 150 s later.
    expect(m.actPlanMs).toMatchObject({ n: 3, max: 210_000 });
    expect(m.retryRate["story-memory"]).toMatchObject({ calls: 6, retries: 1 });
    expect(m.retryRate["story-memory"].rate).toBeCloseTo(1 / 6, 6);
    expect(m.retryRate["story-chapter"]).toMatchObject({ calls: 7, retries: 1 });
    expect(m.retryRate["agent-showrunner"].retries).toBe(0);
  });

  it("is judged against the limits: over fails, under passes, too few samples is no data and not a pass", async () => {
    await seed();
    // Six chapters the reader chose into, each with its first paragraph readable some seconds after the choice.
    const waits = [5_000, 5_000, 5_000, 5_000, 5_000, 20_000].map((ms, i) => ({ storyId: "abc", number: i + 2, chosenAt: at(0), visibleAt: at(ms) }));
    const m = measure(await loadGateRows(db, SINCE), [], waits);
    const limits = Thresholds.parse({
      windowDays: 7,
      minSamples: 4,
      chapterCostUsd: { p95: 0.5 },
      actBreakCostUsd: { p95: 0.4 },
      firstParagraphMs: { p95: 30_000 },
      actPlanMs: { p95: 300_000 },
      retryRate: { default: 0.2, "story-memory": 0.1 },
    });
    const by = Object.fromEntries(checkGates(m, limits).map((r) => [r.id, r]));
    expect(by.chapterCostUsd).toMatchObject({ status: "fail", value: expect.closeTo(0.86, 6), limit: 0.5, n: 6 });
    expect(by.firstParagraphMs.status).toBe("pass");
    // Three acts are fewer than the four samples asked for.
    expect(by.actBreakCostUsd.status).toBe("no-data");
    expect(by.actPlanMs.status).toBe("no-data");
    // A stage has its own limit, or the default.
    expect(by["retryRate.story-memory"]).toMatchObject({ status: "fail", limit: 0.1 });
    expect(by["retryRate.story-polish"]).toMatchObject({ status: "pass", limit: 0.2 });
    expect(p95([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])).toBe(19);
    expect(p95([])).toBe(0);
  });

  it("is a script that exits non-zero over a limit, against the limits file given", async () => {
    await seed();
    const dir = mkdtempSync(path.join(tmpdir(), "gates-"));
    const limits = (chapter: number) => {
      const file = path.join(dir, `limits-${chapter}.json`);
      writeFileSync(file, JSON.stringify({ windowDays: 7, minSamples: 3, chapterCostUsd: { p95: chapter }, actBreakCostUsd: { p95: 1 }, firstParagraphMs: { p95: 30_000 }, actPlanMs: { p95: 300_000 }, retryRate: { default: 0.5 } }));
      return file;
    };
    const exec = (file: string) => run("npx", ["tsx", "scripts/gates.ts", "--thresholds", file, "--days", "7"], { env: { ...process.env, DATABASE_URL: url } });
    await expect(exec(limits(0.5))).rejects.toMatchObject({ code: 1, stdout: expect.stringContaining("FAIL    cost per chapter") });
    const ok = await exec(limits(2));
    expect(ok.stdout).toContain("PASS    cost per chapter");
  }, 60_000);

  it("reads the model's time to its first text from what the prose call recorded", async () => {
    const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } };
    const languageModel = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: "Once upon a time." },
            { type: "text-end", id: "t" },
            { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
          ],
        }),
      }),
    });
    const choice = { provider: "openai", model: "gpt-6-luna", reasoningEffort: null, transport: "openai-compatible" as const, keyOwner: null, languageModel };
    const done = await streamProse(db, choice, { id: "test.prose", version: 1, system: "Write.", prompt: "A page." }, { stage: "story-chapter", unit: "story/abc/1/start", maxOutputTokens: 1_000, noRetry: true });
    expect(done).toMatchObject({ error: null, text: "Once upon a time." });
    const [row] = await loadGateRows(db, SINCE);
    expect(row).toMatchObject({ stage: "story-chapter", firstTextMs: expect.any(Number) });
    expect(measure([row]).firstTextMs.n).toBe(1);
  });

  it("keeps the limits the repository ships well-formed", () => {
    const shipped = Thresholds.parse(JSON.parse(readFileSync("gates.json", "utf8")));
    expect(shipped.retryRate.default).toBeGreaterThan(0);
    expect(shipped.actPlanMs.p95).toBeLessThanOrEqual(480_000);
  });
});

describe("the daily spend filter", () => {
  /** Every stage the code names for a story or an agent, found in the source: a stage added without a place in the list is spend nobody counts. */
  function stagesInSource(): string[] {
    const found = new Set<string>();
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, e.name);
        // The bot run names what went wrong with a story ("story-failed", a kind of failure); it makes no model call, so it records no stage.
        if (e.isDirectory()) {
          if (e.name !== "botrun") walk(file);
        } else if (e.name.endsWith(".ts") && !file.endsWith(path.join("src", "llm", "spend.ts")) && !file.endsWith("generated.ts") && !file.endsWith(path.join("src", "db", "types.ts"))) {
          for (const m of readFileSync(file, "utf8").matchAll(/(?:\bstage\s*:\s*|\b(?:const|let|var)\s+\w*STAGE\s*=\s*)"((?:story|agent)-[a-z]+(?:-[a-z]+)*)"/g)) found.add(m[1]);
        }
      }
    };
    for (const root of ["src", "scripts", "eval"]) walk(path.join(process.cwd(), root));
    return [...found];
  }

  it("counts every story stage and every agent stage the code records", () => {
    const named = stagesInSource();
    expect(named).toEqual(expect.arrayContaining(["story-grade", "story-review", "agent-showrunner", "agent-casting", "agent-chronicler"]));
    expect(STORY_STAGES.filter((s) => !named.includes(s) && !STORY_AGENT_STAGES.includes(s))).toEqual([]);
    expect(named.filter((s) => !STORY_STAGES.includes(s))).toEqual([]);
  });

  it("sums a row of every one of those stages in the site's day, and nothing a developer's tool spent", async () => {
    for (const stage of STORY_STAGES) await insert({ stage, usd: 1 });
    for (const stage of ["eval-judge", "prose-quality-judge", "quality-villain", "stress-chapter", "relationships"]) await insert({ stage, usd: 1 });
    expect(await siteSpend(db, "day")).toBe(STORY_STAGES.length);
  });
});
