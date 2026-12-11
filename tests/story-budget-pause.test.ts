// What a reader is told when the site's budget holds back the writing a story waits for (src/story/service.ts budgetBlock, read).
// A pause is reported only while the budget really refuses the next chapter, is never shown as a failed chapter, and a capped retry
// is refused and keeps its error. Nothing here reaches a model: the day's limit is spent in the database, and no writer runs.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { createStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

vi.hoisted(() => {
  delete process.env.STORY_MONTHLY_USD;
  process.env.STORY_DAILY_USD = "5";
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
  delete (globalThis as { storyDb?: Db }).storyDb;
  await drop();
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

describe("a story whose writing the day's budget holds back", () => {
  it("tells the reader the writing is paused, and does not show the chapter as failed", async () => {
    await spend(5);
    const view = await service.read(await newStory());
    expect(view?.blocked).toBe("the site's budget for new stories is spent for now");
    expect(view?.failed).toBe(false);
  });

  it("says nothing of a pause while the day has room for the next chapter", async () => {
    expect((await service.read(await newStory()))?.blocked).toBeUndefined();
  });

  it("refuses a retry of a failed chapter while the cap holds, and keeps its error until the day has room", async () => {
    const id = await newStory();
    await db.updateTable("story_chapter").set({ error: "the prose call failed" }).where("story_id", "=", id).execute();
    await spend(5);
    expect(await service.retryFailed(id)).toBe(false);
    expect((await db.selectFrom("story_chapter").select("error").where("story_id", "=", id).executeTakeFirst())?.error).toBe("the prose call failed");
    await db.deleteFrom("model_call").execute();
    expect(await service.retryFailed(id)).toBe(true);
  });
});
