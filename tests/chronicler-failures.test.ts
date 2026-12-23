// A chronicle that cannot be made is counted and given up, not tried for ever; one whose reader's world is replaced while the model works
// writes nothing and does not move the story's mark; and every model call of the reader's world has a deadline. Models are scripted.
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { chronicleStory, TRIES_MAX } from "@/src/story/chronicler/chronicle";
import { worldWorkDue } from "@/src/story/chronicler";
import { suggestNextRead } from "@/src/story/chronicler/next-read";
import { reflectOnBegin } from "@/src/story/chronicler/reflect";
import { createStory } from "@/src/story/store";
import { SETTINGS } from "@/fixtures/stories/settlement";
import { applyEdits } from "@/src/world/edits";
import { ensureReaderWorld, getReaderWorld, loadReaderOperations, rebaseReaderWorld, startFresh } from "@/src/world/reader-world";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";
import { answering, answeringAfter, chapters, choiceOf, chronicle, facts, HERO, playStory, plan } from "./reader-world-fixture";

// No fallback provider: a failing model is the only model there is.
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), siteFallback: () => null, siteProseFallback: () => null }));

const empty = { reasoning: "", facts: [], events: [], bonds: [], knowledge: [], statuses: [] };
/** A provider that never answers, and gives up when it is told to stop, as one reached over the network does. */
const hung = () => new MockLanguageModelV4({ doGenerate: (options) => new Promise((_, reject) => options.abortSignal?.addEventListener("abort", () => reject(new Error("The operation was aborted.")))) });

describe("a chronicle that fails, or whose reader's world is replaced", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  let n = 0;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
  });
  afterAll(async () => drop());

  /** A reader's finished story in a world of their own, whose characters have already reflected on its beginning (so only the chronicle is left to do). */
  async function finished() {
    const readerId = `anon_${String(++n).repeat(32)}`.slice(0, 37);
    const rw = await ensureReaderWorld(db, readerId, w.worldId);
    const { storyId } = await playStory(db, w.worldId, { readerId, readerWorldId: rw.id }, chapters, facts);
    await reflectOnBegin(db, storyId, { choice: answering(empty).choice });
    return { readerId, rw, storyId };
  }
  const mark = async (storyId: string) => db.selectFrom("story").select(["chronicled_through", "chronicle_failures", "reader_world_id"]).where("id", "=", storyId).executeTakeFirstOrThrow();
  const joined = async (rwId: string) => (await loadReaderOperations(db, rwId)).flatMap((o) => (o.body.kind === "entity.add" ? [o.body.name] : []));

  it("passes a request over its input cap over at once, recorded on the story, and never tries it again", async () => {
    const { rw, storyId } = await finished();
    const model = answering(chronicle);
    expect(await worldWorkDue(db, storyId)).toBe(true);
    // The request is refused before any model call is made, so no model call is left behind to count.
    expect(await chronicleStory(db, storyId, { choice: model.choice, limits: { maxInputTokens: 50 } })).toMatchObject({ status: "passed-over" });
    expect(model.model.doGenerateCalls).toHaveLength(0);
    expect(await db.selectFrom("model_call").select("id").where("unit", "like", `chronicle/${storyId}/%`).execute()).toEqual([]);
    expect(await mark(storyId)).toMatchObject({ chronicled_through: 3, chronicle_failures: 0 });
    // The hero still joins; polling finds nothing to do, and a second run calls nothing.
    expect(await joined(rw.id)).toEqual([HERO]);
    expect(await worldWorkDue(db, storyId)).toBe(false);
    expect(await chronicleStory(db, storyId, { choice: model.choice })).toMatchObject({ status: "nothing-new" });
    expect(model.model.doGenerateCalls).toHaveLength(0);
  });

  it("counts any other failed call on the story and passes the range over after the third", async () => {
    const { rw, storyId } = await finished();
    const down = new MockLanguageModelV4({ doGenerate: async () => Promise.reject(new Error("provider down")) });
    const statuses: string[] = [];
    const counts: number[] = [];
    for (let i = 0; i < TRIES_MAX; i++) {
      statuses.push((await chronicleStory(db, storyId, { choice: choiceOf(down) })).status);
      counts.push((await mark(storyId)).chronicle_failures);
      if (i < TRIES_MAX - 1) expect(await worldWorkDue(db, storyId)).toBe(true);
    }
    expect(statuses).toEqual(["failed", "failed", "passed-over"]);
    expect(counts).toEqual([1, 2, 0]);
    expect(await mark(storyId)).toMatchObject({ chronicled_through: 3 });
    expect(await joined(rw.id)).toEqual([HERO]);
    expect(await worldWorkDue(db, storyId)).toBe(false);
  });

  it("writes nothing and keeps the story's mark where it was when the reader starts fresh while the model works, then writes to the fresh world", async () => {
    const { readerId, rw, storyId } = await finished();
    let fresh = "";
    const model = answeringAfter(async () => void (fresh = (await startFresh(db, readerId, w.worldId)).id), chronicle);
    expect(await chronicleStory(db, storyId, { choice: model.choice })).toMatchObject({ status: "world-moved" });
    expect(await mark(storyId)).toMatchObject({ chronicled_through: 0, reader_world_id: fresh });
    expect(await loadReaderOperations(db, rw.id)).toEqual([]);
    expect((await getReaderWorld(db, rw.id))!.endedAt).not.toBeNull();
    // A story still being told is waited on in the world that is now the reader's.
    expect(await worldWorkDue(db, storyId)).toBe(true);
    expect(await chronicleStory(db, storyId, { choice: answering(chronicle).choice })).toMatchObject({ status: "done" });
    expect(await joined(fresh)).toContain(HERO);
    expect(await loadReaderOperations(db, rw.id)).toEqual([]);
    // A story left pointing at a world that is ended (one chronicled to its end, say) is not waited on.
    await db.updateTable("story").set({ reader_world_id: rw.id }).where("id", "=", storyId).execute();
    expect(await worldWorkDue(db, storyId)).toBe(false);
    expect(await chronicleStory(db, storyId, { choice: model.choice })).toMatchObject({ status: "world-ended" });
  });

  it("writes nothing and keeps the mark when the world is updated to a new edition while the model works, then chronicles into the world that is now the story's", async () => {
    const { rw, storyId } = await finished();
    await applyEdits(db, w.worldId, [{ kind: "world.profile.set", field: "summary", text: "A harbour town, rebuilt after the fire.", passages: [] }], w.actor);
    let moved = "";
    const model = answeringAfter(async () => void (moved = (await rebaseReaderWorld(db, rw.id))!.id), chronicle);
    expect(await chronicleStory(db, storyId, { choice: model.choice })).toMatchObject({ status: "world-moved" });
    expect(await mark(storyId)).toMatchObject({ chronicled_through: 0, reader_world_id: moved });
    expect(await loadReaderOperations(db, rw.id)).toEqual([]);
    expect(await worldWorkDue(db, storyId)).toBe(true);

    // The next run reads the world that is now theirs and puts it all there, the mark moving with it.
    const again = await chronicleStory(db, storyId, { choice: answering(chronicle).choice });
    expect(again).toMatchObject({ status: "done", ended: true });
    expect(again.applied).toBeGreaterThan(1);
    expect(await mark(storyId)).toMatchObject({ chronicled_through: 3 });
    expect(await joined(moved)).toContain(HERO);
    expect(await joined(rw.id)).toEqual([]);
  });

  it("cuts off a call that hangs, in the chronicle, the reflection and the next read alike, each a failure and none a wait", async () => {
    const { rw, storyId } = await finished();
    const slow = { choice: choiceOf(hung()), timeoutMs: 40 };
    const started = Date.now();
    expect(await chronicleStory(db, storyId, { choice: slow.choice, limits: { timeoutMs: 40 } })).toMatchObject({ status: "failed" });
    expect(await mark(storyId)).toMatchObject({ chronicle_failures: 1, chronicled_through: 0 });
    expect((await db.selectFrom("model_call").select("error").where("unit", "like", `chronicle/${storyId}/%`).execute()).every((r) => r.error !== null)).toBe(true);

    // A chronicle that works, so there are events to reflect on and a story's end to look past.
    expect(await chronicleStory(db, storyId, { choice: answering(chronicle).choice })).toMatchObject({ status: "done" });
    const second = await createStory(db, w.worldId, { kind: "story.start", plan, settings: SETTINGS }, "reader");
    await db.updateTable("story").set({ reader_world_id: rw.id }).where("id", "=", second).execute();
    expect(await reflectOnBegin(db, second, slow)).toMatchObject({ status: "failed" });
    expect((await db.selectFrom("story").select("reflected_at").where("id", "=", second).executeTakeFirstOrThrow()).reflected_at).not.toBeNull();
    expect(await suggestNextRead(db, storyId, slow)).toMatchObject({ status: "failed" });
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
