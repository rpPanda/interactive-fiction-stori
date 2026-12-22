import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyPrivacyRetention, RETENTION_DAYS } from "@/src/privacy/retention";
import { createTestDb } from "./test-db";

let testDb: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  testDb = await createTestDb();
});

afterAll(async () => {
  await testDb?.drop();
});

describe("privacy retention", () => {
  it("scrubs only calls and prunes only milestones strictly older than 90 days", async () => {
    const now = new Date("2026-12-22T12:00:00.000Z");
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const worldId = randomUUID();
    const storyId = randomUUID();
    await testDb.db.insertInto("world").values({ id: worldId, name: "Retention test world" }).execute();
    await testDb.db.insertInto("story").values({ id: storyId, world_id: worldId, reader_id: "retention-reader" }).execute();

    const calls = [
      { id: randomUUID(), created_at: new Date(cutoff.getTime() - 1), cost_usd: "0.010001" },
      { id: randomUUID(), created_at: cutoff, cost_usd: "0.020002" },
      { id: randomUUID(), created_at: new Date(cutoff.getTime() + 1), cost_usd: "0.030003" },
    ];
    await testDb.db.insertInto("model_call").values(calls.map((call) => ({
      ...call,
      stage: "retention-test",
      prompt_id: "retention.test",
      prompt_version: 1,
      provider: "stub",
      model: "stub-model",
      settings: JSON.stringify({}),
      request_sha256: `hash-${call.id}`,
      request: JSON.stringify({ prompt: "private request" }),
      raw_output: "private output",
      parsed: JSON.stringify({ text: "private parsed" }),
      latency_ms: 1,
      attempt: 0,
      fallback_used: false,
    }))).execute();
    await testDb.db.insertInto("reading_milestone").values([
      { story_id: storyId, kind: "page_seen", chapter: 1, created_at: new Date(cutoff.getTime() - 1), elapsed_ms: null, answer: null },
      { story_id: storyId, kind: "page_seen", chapter: 2, created_at: cutoff, elapsed_ms: null, answer: null },
      { story_id: storyId, kind: "page_seen", chapter: 3, created_at: new Date(cutoff.getTime() + 1), elapsed_ms: null, answer: null },
    ]).execute();

    expect(await applyPrivacyRetention(testDb.db, now)).toEqual({ milestonesPruned: 1, modelCallsScrubbed: 1 });
    const scrubbed = await testDb.db.selectFrom("model_call").selectAll().where("id", "=", calls[0].id).executeTakeFirstOrThrow();
    expect(scrubbed).toMatchObject({ request: {}, raw_output: null, parsed: null, cost_usd: "0.010001" });
    const atCutoff = await testDb.db.selectFrom("model_call").select(["request", "raw_output", "parsed"]).where("id", "=", calls[1].id).executeTakeFirstOrThrow();
    expect(atCutoff.request).toEqual({ prompt: "private request" });
    expect(atCutoff.raw_output).toBe("private output");
    const afterCutoff = await testDb.db.selectFrom("model_call").select("request").where("id", "=", calls[2].id).executeTakeFirstOrThrow();
    expect(afterCutoff.request).toEqual({ prompt: "private request" });

    const milestones = await testDb.db.selectFrom("reading_milestone").select(["chapter", "created_at"]).where("story_id", "=", storyId).orderBy("chapter").execute();
    expect(milestones.map((row) => row.chapter)).toEqual([2, 3]);
    expect(milestones[0].created_at).toEqual(cutoff);
    expect(await applyPrivacyRetention(testDb.db, now)).toEqual({ milestonesPruned: 0, modelCallsScrubbed: 0 });
  });
});
