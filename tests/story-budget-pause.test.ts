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

// The service reads its limits and its providers once, at import, so the env is set before it loads and put back when this file ends.
// The fallback provider's key is a placeholder, never called: a chapter's reservation prices the fallback, as the site's own keys do.
const env = vi.hoisted(() => {
  const before = { daily: process.env.STORY_DAILY_USD, monthly: process.env.STORY_MONTHLY_USD, anthropic: process.env.ANTHROPIC_API_KEY };
  delete process.env.STORY_MONTHLY_USD;
  process.env.STORY_DAILY_USD = "5";
  process.env.ANTHROPIC_API_KEY = "placeholder-not-a-key";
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
    for (const [name, value] of [["STORY_DAILY_USD", env.daily], ["STORY_MONTHLY_USD", env.monthly], ["ANTHROPIC_API_KEY", env.anthropic]] as const) {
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

  it("prices a due act at its own reservation rather than the chapter's", async () => {
    const act = service.ACT_USD;
    const chapter = service.COST.writeScenes;
    // This pack's worst-case chapter reservation is larger than planning one act.
    expect(act).toBeLessThan(chapter);
    const id = await newStory();
    const view = await service.read(id);
    const planning = await atPlanning(id);

    // There is enough for the act, but not the chapter.
    await spend(Number((5 - chapter + EDGE).toFixed(6)));
    expect(await service.pausedBy(id, view!)).toBe("writing on the site's keys is paused for now");
    expect(await service.pausedBy(id, planning)).toBeNull();

    await db.deleteFrom("model_call").execute();
    await spend(Number((5 - act - EDGE).toFixed(6)));
    expect(await service.pausedBy(id, planning)).toBeNull();

    // One step past the act's reservation: it no longer fits, so the reader is told about the pause.
    await db.deleteFrom("model_call").execute();
    await spend(Number((5 - act + EDGE).toFixed(6)));
    expect(await service.pausedBy(id, planning)).toBe("writing on the site's keys is paused for now");
  });

  it("admits a retry only when the chapter's own reservation fits", async () => {
    const chapter = service.COST.writeScenes;
    const id = await newStory();
    await db.updateTable("story_chapter").set({ error: "the prose call failed" }).where("story_id", "=", id).execute();

    await spend(Number((5 - chapter + EDGE).toFixed(6)));
    expect(await service.retryFailed(id)).toBe(false);
    expect((await db.selectFrom("story_chapter").select("error").where("story_id", "=", id).executeTakeFirst())?.error).toBe("the prose call failed");

    await db.deleteFrom("model_call").execute();
    await spend(Number((5 - chapter - EDGE).toFixed(6)));
    expect(await service.retryFailed(id)).toBe(true);
    expect((await db.selectFrom("story_chapter").select("error").where("story_id", "=", id).executeTakeFirst())?.error).toBeNull();
  });
});

describe("three stories writing at once after $5.5 has been spent", () => {
  it("admits all three when the monthly limit covers each worst-case run", async () => {
    await spend(5.5);
    const { COST, ACT_USD } = service;
    const run = COST.writeScenes + OFFER_MAX * COST.aheadScenes + ACT_USD;
    const monthlyUsd = Number((5.5 + 3 * run + EDGE).toFixed(6));
    const admitted = await Promise.all(["a", "b", "c"].map((reader) => reserveSiteSpend(db, run, { dailyUsd: null, monthlyUsd }, reader)));
    expect(admitted.every((release) => release !== null)).toBe(true);
    await Promise.all(admitted.map((release) => release?.()));
  });
});
