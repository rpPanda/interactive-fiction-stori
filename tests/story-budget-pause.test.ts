// What a reader is told when the site's budget holds back the writing a story waits for (src/story/service.ts pausedBy). The
// pause is priced at what the waiting work reserves: the chapter the reader is on, or the act due at a break (ACT_USD). It is
// reported only while the budget really refuses that reservation, is never shown as a failed chapter, and a retry is held to the
// chapter's own reservation. Nothing here reaches a model: the day's limit is spent in the database, and no writer runs.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { reserveSiteSpend } from "@/src/llm/spend";
import { OFFER_MAX } from "@/src/story/state";
import { createStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

// The service reads its limits once, at import, so the env is set before it loads and put back when this file ends.
const env = vi.hoisted(() => {
  const before = { daily: process.env.STORY_DAILY_USD, monthly: process.env.STORY_MONTHLY_USD };
  delete process.env.STORY_MONTHLY_USD;
  process.env.STORY_DAILY_USD = "5";
  return before;
});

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
  try {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  } finally {
    for (const [name, value] of [["STORY_DAILY_USD", env.daily], ["STORY_MONTHLY_USD", env.monthly]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
beforeEach(async () => {
  await db.deleteFrom("spend_reservation").execute();
  await db.deleteFrom("model_call").execute();
});

/** What the site's keys have spent today, as a call's record (the story stages count toward the day's limit). */
async function spend(usd: number) {
  await db
    .insertInto("model_call")
    .values({ id: randomUUID(), stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: usd.toFixed(6), created_at: new Date() })
    .execute();
}

/** A new story in scenes, as a reader's begins, with its first chapter planned and not written. */
async function newStory() {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: `Paused world ${worldId}` }).execute();
  const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, scenes: 1 } }, "test");
  await db.insertInto("story_chapter").values({ story_id: id, number: 1, branch: "", brief: "{}", title: "One", paragraphs: "[]" }).execute();
  return id;
}

/** The view a reader is shown at a break whose act is due: the story's own view, with its act break at planning. */
async function atPlanning(id: string) {
  return { ...(await service.read(id))!, actBreak: { stage: "planning" as const, since: new Date().toISOString() } };
}

/** Well inside the rounding of a money column, so a spend that is one step below or above a limit is not lost to it. */
const EDGE = 0.00001;

describe("a story whose writing the day's budget holds back", () => {
  it("tells the reader the writing is paused, and does not show the chapter as failed", async () => {
    await spend(5);
    const id = await newStory();
    const view = await service.read(id);
    expect(view?.failed).toBe(false);
    expect(await service.pausedBy(id, view!)).toBe("writing on the site's keys is paused for now");
  });

  it("says nothing of a pause while the day has room for the next chapter", async () => {
    const id = await newStory();
    expect(await service.pausedBy(id, (await service.read(id))!)).toBeNull();
  });

  it("prices a due act at its own reservation: paused exactly when the act would not fit, though the chapter would", async () => {
    const act = service.ACT_USD;
    // The premise: the act reserves more than the chapter, so the act alone can be refused while the chapter is admitted.
    expect(act).toBeGreaterThan(service.COST.writeScenes);
    const id = await newStory();
    const view = await service.read(id);

    // The act's reservation ends one step inside the limit: it fits, so nothing is paused.
    await spend(Number((5 - act - EDGE).toFixed(6)));
    expect(await service.pausedBy(id, (await atPlanning(id)))).toBeNull();

    // One step past it: the act is refused, so the reader is told, while the chapter the reader is on would still fit. Priced as a chapter alone, the
    // pause was missed and the act stalled without a word.
    await db.deleteFrom("model_call").execute();
    await spend(Number((5 - act + EDGE).toFixed(6)));
    expect(await service.pausedBy(id, view!)).toBeNull();
    expect(await service.pausedBy(id, await atPlanning(id))).toBe("writing on the site's keys is paused for now");
  });

  it("holds a retry to the chapter's own reservation: a due act that does not fit does not refuse a retry the chapter can make", async () => {
    const act = service.ACT_USD;
    const id = await newStory();
    await db.updateTable("story_chapter").set({ error: "the prose call failed" }).where("story_id", "=", id).execute();

    await spend(Number((5 - act + EDGE).toFixed(6)));
    expect(await service.retryFailed(id)).toBe(true);

    await db.updateTable("story_chapter").set({ error: "the prose call failed" }).where("story_id", "=", id).execute();
    await db.deleteFrom("model_call").execute();
    await spend(Number((5 - service.COST.writeScenes + EDGE).toFixed(6)));
    expect(await service.retryFailed(id)).toBe(false);
    expect((await db.selectFrom("story_chapter").select("error").where("story_id", "=", id).executeTakeFirst())?.error).toBe("the prose call failed");
  });
});

describe("three stories writing at once on a month of $20, with $5.5 of it spent", () => {
  it("admits all three: each run holds its current chapter, every chapter it may write ahead, and the act due at a break", async () => {
    await spend(5.5);
    const { COST, ACT_USD } = service;
    const run = COST.writeScenes + OFFER_MAX * COST.aheadScenes + ACT_USD;
    const admitted = await Promise.all(["a", "b", "c"].map((reader) => reserveSiteSpend(db, run, { dailyUsd: null, monthlyUsd: 20 }, reader)));
    expect(admitted.every((release) => release !== null)).toBe(true);
    await Promise.all(admitted.map((release) => release?.()));
  });
});
