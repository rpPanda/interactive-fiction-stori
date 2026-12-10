import { randomUUID } from "node:crypto";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { checkGates, loadActTimings, loadGateRows, measure, Thresholds, type ActTiming, type GateRow } from "@/src/quality/gates";
import { streamProse } from "@/src/story/telling/stream";
import { createTestDb } from "./test-db";

// The gates for a story told in scenes, and for the acts planned at its breaks: a chapter in scenes is written by a call for each scene,
// and an act at a break is timed by its work item. No model or network: rows are built by hand, and one prose call is a mock.
const T0 = Date.UTC(2026, 11, 10, 9, 0, 0);
const row = (r: Partial<GateRow> & { unit: string; stage?: string }): GateRow => ({ stage: "story-chapter", attempt: 1, costUsd: 0.1, latencyMs: 20_000, createdAt: new Date(T0), error: null, firstTextMs: null, ...r });

describe("a chapter told in scenes", () => {
  const scenes = (story: string, n: number, branch = "start") => [
    // The first scene's first attempt was cut off: the one that came out whole is the one a reader waited for.
    row({ unit: `story/${story}/${n}/${branch}/scene-1`, error: "truncated", firstTextMs: 99_000, costUsd: 0.05, createdAt: new Date(T0 + 1_000) }),
    row({ unit: `story/${story}/${n}/${branch}/scene-1`, attempt: 2, firstTextMs: 6_000, createdAt: new Date(T0 + 2_000) }),
    row({ unit: `story/${story}/${n}/${branch}/scene-2`, firstTextMs: 15_000 }),
    row({ unit: `story/${story}/${n}/${branch}/scene-3`, firstTextMs: 16_000 }),
    row({ stage: "story-polish", unit: `story/${story}/${n}/${branch}/polish/1`, costUsd: 0.02, firstTextMs: null }),
    row({ stage: "story-polish", unit: `story/${story}/${n}/${branch}/polish`, costUsd: 0.02, firstTextMs: null }),
  ];

  it("takes the model's time to first text from the first scene's first text, once for the chapter, and counts every scene in its cost", () => {
    const m = measure([...scenes("abc", 1), ...scenes("abc", 2, "go"), row({ unit: "story/abc/3/start", firstTextMs: 5_000 })]);
    // Three chapters: two in scenes (their first scene, whole) and one written in one call. Scenes after the first are not what a reader waits for.
    expect(m.firstTextMs).toMatchObject({ n: 3, max: 6_000 });
    expect(m.firstTextMs.mean).toBeCloseTo((6_000 + 6_000 + 5_000) / 3, 6);
    // A chapter's cost is all its scenes, the one that was cut off, and its polish calls.
    expect(m.chapterCostUsd.n).toBe(3);
    expect(m.chapterCostUsd.max).toBeCloseTo(0.05 + 0.1 + 0.1 + 0.1 + 0.02 + 0.02, 6);
  });

  it("does not count a scene call that failed, or a first scene that never told when its text began", () => {
    const m = measure([row({ unit: "story/abc/1/start/scene-1", error: "stream error", firstTextMs: 4_000 }), row({ unit: "story/abc/2/start/scene-1", firstTextMs: null })]);
    expect(m.firstTextMs.n).toBe(0);
  });

  it("reads the first scene's time from what the prose call recorded", async () => {
    const { db, drop } = await createTestDb();
    try {
      const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } };
      const languageModel = new MockLanguageModelV4({
        doStream: async () => ({
          stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "The lamps went out." }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }] }),
        }),
      });
      const choice = { provider: "openai", model: "gpt-6-luna", reasoningEffort: null, transport: "openai-compatible" as const, keyOwner: null, languageModel };
      const done = await streamProse(db, choice, { id: "test.scene", version: 1, system: "Write.", prompt: "A scene." }, { stage: "story-chapter", unit: "story/abc/1/start/scene-1", maxOutputTokens: 1_000, noRetry: true });
      expect(done.error).toBeNull();
      const rows = await loadGateRows(db, new Date(Date.now() - 60_000));
      expect(rows).toHaveLength(1);
      expect(measure(rows).firstTextMs.n).toBe(1);
    } finally {
      await drop();
    }
  });
});

describe("the acts planned at a break, as their work items committed them", () => {
  const act = (over: Partial<ActTiming> = {}): ActTiming => ({ storyId: "abc", act: 2, openingChapter: null, queuedAt: new Date(T0), plannedAt: new Date(T0 + 90_000), chosenAt: new Date(T0 + 240_000), openedAt: new Date(T0 + 248_000), ...over });
  /** The agent's calls for act 2 of story abc, which began at T0 and ended 200 s later, and for a plan made at the ask of another story. */
  const calls = [
    row({ stage: "agent-showrunner", unit: "story/abc/act/2/showrunner/2", latencyMs: 100_000, createdAt: new Date(T0 + 100_000), costUsd: 0.2 }),
    row({ stage: "agent-research", unit: "story/abc/act/2/showrunner/2/research/1", latencyMs: 50_000, createdAt: new Date(T0 + 200_000), costUsd: 0.05 }),
    row({ stage: "agent-showrunner", unit: "ask/xyz/showrunner/1", latencyMs: 60_000, createdAt: new Date(T0 + 60_000) }),
  ];

  it("times a plan from its trigger to its landing, and a break from the reader's choice to the opening's first paragraph, where the story has them", () => {
    const m = measure(calls, [act(), act({ act: 3, queuedAt: new Date(T0 + 1_000_000), plannedAt: new Date(T0 + 1_150_000), chosenAt: new Date(T0 + 1_200_000), openedAt: new Date(T0 + 1_260_000) })]);
    // The story's two acts by their rows (90 s, 150 s) in place of its calls' 200 s; the plan another story started with is not an act break's.
    expect(m.actPlanMs).toMatchObject({ n: 2, max: 150_000 });
    expect(m.actPlanMs.mean).toBeCloseTo((90_000 + 150_000) / 2, 6);
    expect(m.askPlanMs).toMatchObject({ n: 1, max: 60_000 });
    expect(m.actOpenMs).toMatchObject({ n: 2, max: 60_000 });
    expect(m.actOpenMs.mean).toBeCloseTo((8_000 + 60_000) / 2, 6);
    // What the calls under the act cost is still the break's cost.
    expect(m.actBreakCostUsd.n).toBe(1);
    expect(m.actBreakCostUsd.max).toBeCloseTo(0.25, 6);
  });

  it("leaves an act that has not landed or opened out of those times, and falls back to the calls where no row is committed", () => {
    const m = measure(calls, [act({ plannedAt: null, chosenAt: null, openedAt: null })]);
    expect(m.actPlanMs.n).toBe(0);
    expect(m.actOpenMs.n).toBe(0);
    expect(measure(calls).actPlanMs).toMatchObject({ n: 1, max: 200_000 });
  });

  it("is a gate only where the limits ask for it, and an older limits file still reads", () => {
    const limits = { windowDays: 7, minSamples: 1, chapterCostUsd: { p95: 1 }, actBreakCostUsd: { p95: 1 }, firstParagraphMs: { p95: 30_000 }, actPlanMs: { p95: 300_000 }, retryRate: { default: 0.5 } };
    const m = measure(calls, [act()]);
    expect(checkGates(m, Thresholds.parse(limits)).map((r) => r.id)).not.toContain("actOpenMs");
    const gated = checkGates(m, Thresholds.parse({ ...limits, actOpenMs: { p95: 5_000 } }));
    expect(gated.find((r) => r.id === "actOpenMs")).toMatchObject({ status: "fail", value: 8_000, limit: 5_000, n: 1 });
    expect(checkGates(m, Thresholds.parse({ ...limits, actOpenMs: { p95: 10_000 } })).find((r) => r.id === "actOpenMs")?.status).toBe("pass");
  });

  describe("from story_act_plan", () => {
    let db: Db;
    let drop: () => Promise<void>;
    beforeAll(async () => {
      ({ db, drop } = await createTestDb());
    });
    afterAll(async () => drop());

    it("loads the times the work items committed, for a window or for one story", async () => {
      const worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Gates world" }).execute();
      const [a, b] = [randomUUID(), randomUUID()];
      for (const id of [a, b]) await db.insertInto("story").values({ id, world_id: worldId }).execute();
      await db.insertInto("story_act_plan").values({ story_id: a, act: 2, status: "done", queued_at: new Date(T0), planned_at: new Date(T0 + 70_000), chosen_at: new Date(T0 + 100_000), opened_at: new Date(T0 + 109_000) }).execute();
      await db.insertInto("story_act_plan").values({ story_id: b, act: 2, status: "queued", queued_at: new Date(T0 - 10 * 86_400_000) }).execute();
      const recent = await loadActTimings(db, new Date(T0 - 86_400_000));
      expect(recent).toEqual([{ storyId: a, act: 2, openingChapter: null, queuedAt: new Date(T0), plannedAt: new Date(T0 + 70_000), chosenAt: new Date(T0 + 100_000), openedAt: new Date(T0 + 109_000) }]);
      expect(await loadActTimings(db, new Date(T0 - 20 * 86_400_000), b)).toHaveLength(1);
      const m = measure([], recent);
      expect(m.actPlanMs).toMatchObject({ n: 1, max: 70_000 });
      expect(m.actOpenMs).toMatchObject({ n: 1, max: 9_000 });
    });
  });
});
