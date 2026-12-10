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
import { PROTAGONIST } from "@/src/story/pool";
import { loadStory } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

// The bot reads through the real service (ask, begin, read, choose, writeOn), over a test database. Nothing reaches a model:
// the planner, the chapter writer and every small call are answered here, as in story-ask.test.ts.
const planner = vi.hoisted(() => ({ result: null as unknown }));
vi.mock("@/src/story/planner", async (original) => ({ ...(await original<typeof import("@/src/story/planner")>()), planStory: vi.fn(async () => planner.result) }));
vi.mock("@/src/llm/call", () => ({ callStructured: vi.fn(async () => ({ ok: false, error: "stubbed", attemptIds: [] })) }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}) }));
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

const spec: BeginSpec = { index: 0, seed: 1, readerId: "botrun:test:0", length: "short", genre: "mystery", start: "ask" };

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
    await call(randomUUID(), "agent-showrunner", `${storyId}/showrunner/1/step`, { latency_ms: 4000 });
    await call(randomUUID(), "agent-showrunner", `${storyId}/showrunner/1/step`, { latency_ms: 6000 });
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
