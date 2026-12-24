import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { runBot } from "@/src/botrun/bot";
import { realClock } from "@/src/botrun/clock";
import { auditStory, createServiceEngine } from "@/src/botrun/service-engine";
import type { BeginSpec } from "@/src/botrun/types";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { planStory } from "@/src/story/planner";
import { PROTAGONIST } from "@/src/story/pool";
import { createStory, loadStory } from "@/src/story/store";
import { SETTINGS, startPlan } from "./story-acts-fixture";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

// The bot reads through the real service (ask, begin, read, choose, writeOn), over a test database. Nothing reaches a model:
// the planner, the chapter writer and every small call are answered here, as in story-ask.test.ts.
const planner = vi.hoisted(() => ({ result: null as unknown }));
vi.mock("@/src/story/planner", async (original) => ({ ...(await original<typeof import("@/src/story/planner")>()), planStory: vi.fn(async () => planner.result) }));
vi.mock("@/src/llm/call", () => ({ callStructured: vi.fn(async () => ({ ok: false, error: "stubbed", attemptIds: [] })) }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}), roleChoice: () => ({}) }));
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async (db: Db, k: { storyId: string; number: number; branch: string }) => {
    await db
      .updateTable("story_chapter")
      .set({ paragraphs: JSON.stringify(["The lamps went out on Brook Street at nine.", "Nobody on the stair spoke of it."]), complete: true })
      .where("story_id", "=", k.storyId)
      .where("number", "=", k.number)
      .where("branch", "=", k.branch)
      .execute();
  }),
}));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const ahead = () => {
  const plan = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  plan.title = "Asked For";
  plan.telling = { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" };
  return plan;
};

let db: Db;
let drop: () => Promise<void>;
let worldId: string;
let workId: string;

const world = async (name: string) => {
  const id = randomUUID();
  await db.insertInto("world").values({ id, name }).execute();
  await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], "author:test");
  await setRating(db, id, "teens", "author:test");
  await markReady(db, id, "author:test");
  return id;
};

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
  worldId = await world("Bot world");
  (globalThis as { storyDb?: Db }).storyDb = db;
});
afterAll(async () => {
  delete (globalThis as { storyDb?: Db }).storyDb;
  await drop();
});

const spec: BeginSpec = { index: 0, seed: 1, readerId: "botrun:test:0", length: "short", genre: "mystery", start: "ask", cast: "leads-present", seat: null };

describe("a bot reading through the real service", () => {
  it("asks for a title, begins it, reads each chapter as the page shows it, chooses, and reaches the ending", async () => {
    const service = await import("@/src/story/service");
    Object.assign(service.LIMITS, { dailyUsd: 1_000_000, beginsPerHour: 1_000_000, writing: 8 });
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    const engine = await createServiceEngine({ db, world: { id: worldId, slug: "bot-world" }, clock: realClock });
    const report = await runBot(spec, { engine, clock: realClock, pace: { wpm: 238, fixedSeconds: 0.01 }, pollMs: 30, stallMs: 60_000, maxRetries: 1, settleMs: 5_000, policy: [], halted: () => null });

    expect(report).toMatchObject({ status: "ended", error: null, start: "ask", title: "Asked For" });
    expect(report.planMs).not.toBeNull();
    expect(report.chapters.length).toBe(PLAN.acts.length);
    expect(report.route).toHaveLength(PLAN.acts.length - 1);
    const state = await loadStory(db, report.storyId!);
    expect(state.ending).not.toBeNull();
    expect(state.chosen.map((c) => c.action)).toEqual(report.route);
    // The story is the bot's own reader's, and the stubbed calls recorded nothing under its spend owner.
    const row = await db.selectFrom("story").select("reader_id").where("id", "=", report.storyId!).executeTakeFirstOrThrow();
    expect(row.reader_id).toBe(spec.readerId);
    expect(report.audit).toMatchObject({ costUsd: 0, calls: 0 });
  });

  it("begins a short story from a title on the shelf, and says plainly when the shelf has none", async () => {
    const service = await import("@/src/story/service");
    Object.assign(service.LIMITS, { dailyUsd: 1_000_000, beginsPerHour: 1_000_000, writing: 8 });
    const shelfWorld = await world("Shelf world");
    const engine = await createServiceEngine({ db, world: { id: shelfWorld, slug: "shelf-world" }, clock: realClock });
    const deps = { engine, clock: realClock, pace: { wpm: 238, fixedSeconds: 0.01 }, pollMs: 30, stallMs: 60_000, maxRetries: 1, settleMs: 5_000, policy: [], halted: () => null };
    const empty = await runBot({ ...spec, start: "shelf" }, deps);
    expect(empty).toMatchObject({ status: "failed" });
    expect(empty.error).toMatch(/no short mystery title on the shelf/);

    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await service.refillPool(shelfWorld, 1, [{ genre: "mystery", length: "short" }]);
    const report = await runBot({ ...spec, start: "shelf" }, deps);
    expect(report).toMatchObject({ status: "ended", start: "shelf", planMs: null, title: "Asked For" });
  });

  it("asks for a medium story as a reader with settings of their own does, so it is planned act by act; the plain ask is planned whole", async () => {
    const service = await import("@/src/story/service");
    Object.assign(service.LIMITS, { dailyUsd: 1_000_000, beginsPerHour: 1_000_000, writing: 8 });
    const longWorld = await world("Long world");
    const engine = await createServiceEngine({ db, world: { id: longWorld, slug: "long-world" }, clock: realClock });
    const medium: BeginSpec = { ...spec, length: "medium" };
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await engine.begin({ ...medium, index: 1, cast: "leads-central" });
    // The planner is told to plan act by act, with the showrunner for the first act.
    expect(vi.mocked(planStory).mock.calls.at(-1)?.[3]).toMatchObject({ acts: true, showrunner: expect.objectContaining({ seq: expect.any(Number) }) });
    const settings = await db.selectFrom("story_plan_pool").select("plan").where("begin_key", "like", "ask/%").where("world_id", "=", longWorld).execute();
    expect(JSON.stringify(settings)).toContain("leads-central");
    const plain = await createServiceEngine({ db, world: { id: await world("Plain world"), slug: "plain-world" }, clock: realClock });
    await plain.begin({ ...medium, index: 2, cast: "leads-present" });
    expect(vi.mocked(planStory).mock.calls.at(-1)?.[3]).toBeUndefined();
  });

  it("reads from the story whether it was planned act by act, and by whom each act was planned and how long it took", async () => {
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: startPlan(), settings: SETTINGS }, "reader");
    await db.updateTable("story").set({ reader_id: "botrun:acts:0" }).where("id", "=", storyId).execute();
    // Act 2 was planned at the break by the part planner alone, 140 s after the trigger; the reader chose 150 s after it and saw the opening 6 s later.
    await db
      .insertInto("story_act_plan")
      .values({ story_id: storyId, act: 2, status: "done", by: "planner", outcome: "planner (agent: timeout)", cost_usd: null, queued_at: new Date("2026-12-10T10:00:00Z"), planned_at: new Date("2026-12-10T10:02:20Z"), chosen_at: new Date("2026-12-10T10:02:30Z"), opened_at: new Date("2026-12-10T10:02:36Z") })
      .execute();
    const opening = startPlan().spine!.acts[1].from;
    const call = (unit: string, stage: string, usd: number, over: Record<string, unknown> = {}) =>
      db.insertInto("model_call").values({ id: randomUUID(), stage, unit, prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1000, attempt: 1, fallback_used: false, cost_usd: usd.toFixed(6), key_owner: "botrun", reader_id: "botrun:acts:0", ...over }).execute();
    // The work item records no cost for a planner's act, so its cost is what its calls cost: the part planner, its repair (a second attempt), the spoiler check and the opening chapters written ahead behind the break.
    await call(`story/${storyId}/act/2`, "story-plan", 0.05);
    await call(`story/${storyId}/act/2`, "story-plan", 0.03, { attempt: 2 });
    await call(`story/${storyId}/act/2/leaks`, "story-plan", 0.01);
    await call(`story/${storyId}/${opening}/start`, "story-chapter", 0.2);
    await call(`story/${storyId}/${opening}/other/polish`, "story-polish", 0.02);
    // Not the act's: the memory step and choices of that chapter, another story's act, and an act the story has no calls for.
    await call(`story/${storyId}/memory/${opening}`, "story-memory", 0.04);
    await call(`story/other/act/2`, "story-plan", 0.9, { reader_id: "botrun:acts:1" });
    // The plan the story started with, made at its ask: its own cost, not an act break's.
    await call("ask/6f1f1b1e-0000-4000-8000-000000000001", "story-plan", 0.1);
    await call("ask/6f1f1b1e-0000-4000-8000-000000000001/showrunner/1", "agent-showrunner", 0.3);
    const audit = await auditStory(db, storyId, "botrun:acts:0");
    expect(audit.actPath).toMatchObject({ byAct: true, agent: 0, fallback: 1 });
    expect(audit.actPath!.acts).toEqual([{ act: 1, by: "planner", outcome: null, costUsd: null, secondsToPlan: null, secondsToOpen: null }]);
    const [run] = audit.actPlans;
    expect(audit.actPlans).toHaveLength(1);
    expect(run.costUsd).toBeCloseTo(0.05 + 0.03 + 0.01 + 0.2 + 0.02, 6);
    expect(run.costUsd).toBeGreaterThan(0);
    expect(run.openingUsd).toBeCloseTo(0.22, 6);
    expect(run.ms).toBe(140_000);
    expect(run.callIds).toHaveLength(3);
    // The first act brings on stage the four people the fixture's chapters 1 to 3 hold (it invents them all): the report's count of new people, read from the plan.
    expect(audit.newPeople).toEqual([4]);
  });

  it("audits what a story cost and what its checks did from the calls recorded under the bot's reader id", async () => {
    const storyId = randomUUID();
    await db.insertInto("story").values({ id: storyId, world_id: worldId, reader_id: "botrun:audit:0" }).execute();
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 2, branch: "go", brief: "{}", title: "Two", error: "This chapter was held back because it went beyond this world's rating.", retries: 1 }).execute();
    const call = (id: string, stage: string, unit: string, over: Record<string, unknown> = {}) =>
      db.insertInto("model_call").values({ id, stage, unit, prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1000, attempt: 1, fallback_used: false, cost_usd: "0.010000", key_owner: "botrun", reader_id: "botrun:audit:0", ...over }).execute();
    const u = `story/${storyId}/2/go`;
    await call(randomUUID(), "story-chapter", u);
    await call("11111111-1111-4111-8111-111111111111", "story-review", `${u}/check`);
    await call("22222222-2222-4222-8222-222222222222", "story-review", `${u}/repair`, { attempt: 2, error: "truncated" });
    await call("33333333-3333-4333-8333-333333333333", "story-memory", `${u}/live/repair`);
    await call(randomUUID(), "agent-showrunner", `story/${storyId}/act/2/showrunner/2/step`, { latency_ms: 4000 });
    await call(randomUUID(), "agent-showrunner", `story/${storyId}/act/2/showrunner/2/step`, { latency_ms: 6000 });
    // Another bot's calls, and a site call with no owner, are not this story's.
    await call(randomUUID(), "story-chapter", `story/other/1/start`, { reader_id: "botrun:audit:1" });
    await call(randomUUID(), "story-chapter", `story/${storyId}/1/start`, { key_owner: null });

    const audit = await auditStory(db, storyId, "botrun:audit:0");
    expect(audit).toMatchObject({ calls: 6, retries: 1, failedCalls: 1, holds: 2, outputRepairs: 1, contradictionRepairs: 1 });
    expect(audit.costUsd).toBeCloseTo(0.06, 6);
    expect(audit.actPlans).toHaveLength(1);
    expect(audit.actPlans[0]).toMatchObject({ ms: 10_000 });
    expect(audit.actPlans[0].costUsd).toBeCloseTo(0.02, 6);
    const held = audit.failures.find((f) => f.kind === "hold");
    expect(held).toMatchObject({ chapter: 2 });
    expect(held!.callIds).toEqual(expect.arrayContaining(["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]));
    expect(audit.failures.find((f) => f.kind === "repair" && f.detail.includes("contradiction"))?.callIds).toContain("33333333-3333-4333-8333-333333333333");
    expect(audit.failures.some((f) => f.kind === "call-failed" && f.callIds.includes("22222222-2222-4222-8222-222222222222"))).toBe(true);
  });
});
