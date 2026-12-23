// What a writer run of a story in scenes reserves (src/story/service.ts): the chapter the reader is on is admitted first, on a reservation of its own,
// and each chapter written ahead of the reader (who may choose another) is admitted by itself, a refusal leaving only that branch unwritten. With the
// site's fallback provider configured and the default limit of $5 a day, the run as a whole was over the limit at zero spend; a story is never held up by the
// sum of its speculative branches. Nothing here reaches a model: the writing loop is a stand-in that asks to be admitted for each branch.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { OFFER_MAX } from "@/src/story/state";
import { createStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

// The site's Anthropic prose model has a distinct OpenAI Luna fallback; no limit is set, so the day's limit is the default.
vi.hoisted(() => {
  process.env.ANTHROPIC_API_KEY = "test-fallback-key";
  process.env.OPENAI_API_KEY = "test-fallback-key";
  delete process.env.STORY_DAILY_USD;
  delete process.env.STORY_MONTHLY_USD;
});

const run = vi.hoisted(() => ({ started: 0, admitted: [] as string[], refused: [] as string[], held: 0 as number | null, atStart: 0 as number | null }));
vi.mock("@/src/story/play", async (original) => ({
  ...(await original<typeof import("@/src/story/play")>()),
  keepWriting: vi.fn(async (db: Db, _storyId: string, opts?: { admit?: (work: () => Promise<void>) => Promise<boolean> }) => {
    run.started++;
    run.atStart = Number((await db.selectFrom("spend_reservation").select((eb) => eb.fn.sum<string>("usd").as("usd")).executeTakeFirst())?.usd ?? 0);
    const branches = Array.from({ length: OFFER_MAX }, (_, i) => `branch-${i + 1}`);
    // The branches are asked for together, as keepWriting writes them, and an admitted one is being written (its reservation held) until every branch has been decided.
    let decided = 0;
    let everyone!: () => void;
    const settled = new Promise<void>((resolve) => (everyone = resolve));
    const decide = () => ++decided === OFFER_MAX && everyone();
    const outcomes = await Promise.all(
      branches.map((b) =>
        opts!
          .admit!(async () => {
            run.admitted.push(b);
            decide();
            await settled;
          })
          .then((ran) => {
            if (!ran) decide();
            return [b, ran] as const;
          }),
      ),
    );
    run.refused = outcomes.filter(([, ran]) => !ran).map(([b]) => b);
    run.held = Number((await db.selectFrom("spend_reservation").select((eb) => eb.fn.sum<string>("usd").as("usd")).executeTakeFirst())?.usd ?? 0);
  }),
}));

type Service = typeof import("@/src/story/service");
let service: Service;
let db: Db;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  (globalThis as { storyDb?: Db }).storyDb = db;
  service = await import("@/src/story/service");
});
afterAll(async () => {
  delete (globalThis as { storyDb?: Db }).storyDb;
  await drop();
});
beforeEach(async () => {
  Object.assign(run, { started: 0, admitted: [], refused: [], held: 0, atStart: 0 });
  await db.deleteFrom("spend_reservation").execute();
  await db.deleteFrom("model_call").execute();
});

/** A new story in scenes, as a reader's begins, with its first chapter planned and not written. */
async function newStory() {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: `Scenic world ${worldId}` }).execute();
  const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, scenes: 1 } }, "test");
  await db.insertInto("story_chapter").values({ story_id: id, number: 1, branch: "", brief: "{}", title: "One", paragraphs: "[]" }).execute();
  return id;
}

describe("a writer run of a new story in scenes, with the site's fallback provider and the default limit of $5 a day", () => {
  it("is under the limit chapter by chapter, though the run as a whole is over it", () => {
    expect(service.LIMITS.dailyUsd).toBe(5);
    expect(service.RESERVE_PARTS.writerFallback).toBeGreaterThan(0);
    const { COST } = service;
    expect(COST.writeScenes).toBeLessThan(5);
    expect(COST.aheadScenes).toBeLessThan(5);
    expect(COST.first).toBeLessThan(5);
    // What it reserved when the whole run was reserved at once: the case that stalled every new story.
    expect(COST.writeScenes + (OFFER_MAX - 1) * COST.aheadScenes + COST.aheadScenes).toBeGreaterThan(5);
  });

  it("admits the chapter the reader is on first, and skips the branches the budget cannot hold, which are written when the reader reaches them", async () => {
    await service.writeOn(await newStory());
    // The current chapter was admitted on its own reservation, and only that was held when it began.
    expect(run.started).toBe(1);
    expect(run.atStart).toBeCloseTo(service.COST.writeScenes, 6);
    // The branches asked for one by one: as many as the day's limit holds beside the chapter, the rest refused.
    const room = Math.floor((5 - service.COST.writeScenes) / service.COST.aheadScenes);
    expect(run.admitted).toHaveLength(Math.min(room, OFFER_MAX));
    expect(run.refused).toHaveLength(OFFER_MAX - run.admitted.length);
    expect(run.refused.length).toBeGreaterThan(0);
    // Nothing stays reserved after the run: a refused branch reserved nothing.
    expect(await db.selectFrom("spend_reservation").select("id").execute()).toEqual([]);
  });

  it("skips a branch when its own reservation is refused, whatever the rest do, and the current chapter is still written", async () => {
    // A day's spend that leaves room for the chapter and no branch.
    await db
      .insertInto("model_call")
      .values({ id: randomUUID(), stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: (5 - service.COST.writeScenes - service.COST.aheadScenes / 2).toFixed(6), created_at: new Date() })
      .execute();
    await service.writeOn(await newStory());
    expect(run.started).toBe(1);
    expect(run.admitted).toEqual([]);
    expect(run.refused).toHaveLength(OFFER_MAX);
  });
});
