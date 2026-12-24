// A story reads the reader's world as it stood when the story began, and writes its chronicle to the reader's world as it is now.
// Updating the reader's world to a new edition, or starting it fresh, moves where the stories still being told write; it does not
// change what their chapters are written from, or their continuity would change in the middle of the book.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { chronicleStory } from "@/src/story/chronicler/chronicle";
import { briefFor } from "@/src/story/director";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { PUBLISHED } from "@/lib/published-looks";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { appendReaderOperations, ensureReaderWorld, getReaderWorld, loadReaderOperations, readerOpsNow, readerSnapshot, rebaseReaderWorld, startFresh, stableId, type NewReaderOperation } from "@/src/world/reader-world";
import { A, answering, B, chapters, chronicle, facts, HERO, playStory, plan } from "./reader-world-fixture";
import { shelvePlan } from "./shelf-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

const models = vi.hoisted(() => ({ primary: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
// The writer's polish and checks have no answer here; the chronicler's call is the real one, over a scripted model.
vi.mock("@/src/llm/call", async (original) => {
  const real = await original<typeof import("@/src/llm/call")>();
  return { ...real, callStructured: vi.fn((ctx: never, prompt: { id: string }, input: never) => (prompt.id === "agent.agent-chronicler" ? real.callStructured(ctx, prompt as never, input) : Promise.resolve({ ok: false, error: "none scripted", callId: "c", attemptIds: [] }))) };
});

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const CHAPTER = "Nell came up the slip with the lamp lit.\n\nAgnes went down the stair to meet her.";
const writer = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          ...CHAPTER.split(/(?<=\n\n)/).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
        chunkDelayInMs: null,
      }),
    }),
  });

describe("a story keeps reading the reader's world it began in", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  const NELL = "Nell Ward";
  const second = { ...plan, cast: plan.cast.map((c, i) => (i === 2 ? { ...c, name: NELL, worldName: NELL } : c)) };
  const reader = `anon_${"7".repeat(32)}`;
  let earlier: string;
  let layer1: string;
  let end: string;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    // A world ready for stories, so a title in it can be begun.
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    end = "the-lantern-keepers/3";
    earlier = await createStory(db, w.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "reader");
  });
  afterAll(async () => drop());

  const op = (body: NewReaderOperation["body"], by: string, actor: NewReaderOperation["actor"] = "chronicler"): NewReaderOperation => ({ body, actor, storyId: by, chapter: 2 });
  const event = (summary: string, participants: string[]): NewReaderOperation["body"] => ({ kind: "event.add", eventId: randomUUID(), at: end, summary, participants, placeId: null, told: "now", after: null, placed: false, passages: [], quote: "" });

  /** A story of the second plan, begun now in the layer: it reads it as it stands, and writes to it. */
  async function begun(readerWorldId: string) {
    const id = await createStory(db, w.worldId, { kind: "story.start", plan: second, settings: SETTINGS }, "reader");
    await db.updateTable("story").set({ reader_world_id: readerWorldId, read_world_id: readerWorldId, read_world_ops: await readerOpsNow(db, readerWorldId), reader_id: reader }).where("id", "=", id).execute();
    const brief = { ...briefFor(await loadStory(db, id)), present: [A.name, B.name, NELL] };
    await db.insertInto("story_chapter").values({ story_id: id, number: 1, branch: "", brief: JSON.stringify(brief), title: "One" }).execute();
    return id;
  }
  async function prompt(storyId: string) {
    const model = writer();
    models.primary = { provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel: model };
    await writeChapter(db, { storyId, number: 1, branch: "" });
    return JSON.stringify(model.doStreamCalls[0].prompt);
  }
  const story = (id: string) => db.selectFrom("story").select(["reader_world_id", "read_world_id", "read_world_ops", "chronicle_done"]).where("id", "=", id).executeTakeFirstOrThrow();

  it("is written from the same context after the reader's world is updated to a new edition, and from nothing that was added to it after the story began", async () => {
    layer1 = (await ensureReaderWorld(db, reader, w.worldId)).id;
    const hero = stableId(layer1, "hero", NELL);
    const early = await appendReaderOperations(db, layer1, [
      op({ kind: "entity.add", entityId: hero, entityKind: "character", name: NELL, description: "The hero of “The Lamp Before Dawn”.", aliases: [], sourceDivisions: [] }, earlier, "legacy"),
      op(event("Nell Ward and Agnes Pell stood together on the quay", [hero, w.id.agnes]), earlier),
    ]);
    expect(early.rejected).toEqual([]);

    const before = await begun(layer1);
    expect(await story(before)).toMatchObject({ reader_world_id: layer1, read_world_id: layer1, read_world_ops: 2 });
    const first = await prompt(before);
    expect(first).toContain("Nell Ward and Agnes Pell stood together on the quay");

    // Another story of theirs adds to the world while this one is being told: this one does not read it.
    const same = await begun(layer1);
    await appendReaderOperations(db, layer1, [op(event("A late turn on the quay that no one in this story knows", [hero, w.id.agnes]), earlier)]);
    expect(await readerOpsNow(db, layer1)).toBe(3);
    expect(Object.values((await readerSnapshot(db, layer1, 2)).state.events).map((e) => e.summary)).not.toContain("A late turn on the quay that no one in this story knows");
    expect(Object.values((await readerSnapshot(db, layer1)).state.events).map((e) => e.summary)).toContain("A late turn on the quay that no one in this story knows");

    // The author publishes another edition and the reader updates to it.
    await applyEdits(db, w.worldId, [{ kind: "world.profile.set", field: "summary", text: "A harbour town, rebuilt after the fire.", passages: [] }], w.actor);
    const moved = (await rebaseReaderWorld(db, layer1))!;
    expect(moved.kept).toBe(3);
    // Where its chronicle will go moves to the new world; what it reads does not.
    expect(await story(same)).toMatchObject({ reader_world_id: moved.id, read_world_id: layer1, read_world_ops: 2 });
    const after = await prompt(same);
    expect(after).toBe(first);
    expect(after).not.toContain("A late turn on the quay");

    // A story begun now reads the world as it now stands, the late turn in it.
    const fresh = await begun(moved.id);
    expect(await story(fresh)).toMatchObject({ read_world_id: moved.id, read_world_ops: 3 });
    expect(await prompt(fresh)).toContain("A late turn on the quay that no one in this story knows");
    expect((await getReaderWorld(db, layer1))!.endedAt).not.toBeNull();
  });

  it("pins what a begun story reads: the world it began in and how many of its operations it holds", async () => {
    const own = await ensureReaderWorld(db, `anon_${"8".repeat(32)}`, w.worldId);
    await appendReaderOperations(db, own.id, [op(event("An earlier turn", [w.id.agnes, w.id.harrow]), earlier)]);
    const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
    const id = await shelvePlan(db, w.worldId, { ...placeholdered, title: "Pinned at the Begin", telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" } });
    const began = await startFromTitle(db, id, { tone: "tense" }, randomUUID(), Infinity, { readerId: `anon_${"8".repeat(32)}`, keyOwner: null });
    if (!("storyId" in began)) throw new Error(`begin failed: ${JSON.stringify(began)}`);
    expect(await story(began.storyId)).toMatchObject({ reader_world_id: own.id, read_world_id: own.id, read_world_ops: 1, chronicle_done: false });
  });

  it("writes the chronicle of a story still being told to the reader's new world, and leaves a story already chronicled to its end where it wrote", async () => {
    const readerId = `anon_${"9".repeat(32)}`;
    const old = (await ensureReaderWorld(db, readerId, w.worldId)).id;
    const done = await playStory(db, w.worldId, { readerId, readerWorldId: old }, chapters, facts);
    const going = await playStory(db, w.worldId, { readerId, readerWorldId: old }, chapters, facts);
    expect(await chronicleStory(db, done.storyId, { choice: answering(chronicle).choice })).toMatchObject({ status: "done", ended: true });
    expect(await story(done.storyId)).toMatchObject({ chronicle_done: true });
    const written = (await loadReaderOperations(db, old)).length;

    await applyEdits(db, w.worldId, [{ kind: "world.profile.set", field: "summary", text: "A harbour town, rebuilt again.", passages: [] }], w.actor);
    const next = (await rebaseReaderWorld(db, old))!;
    expect(await story(done.storyId)).toMatchObject({ reader_world_id: old, read_world_id: old });
    expect(await story(going.storyId)).toMatchObject({ reader_world_id: next.id, read_world_id: old, chronicle_done: false });

    // Its next chronicle goes to the world that is now the reader's, hero and all, and the old world takes nothing more.
    expect(await chronicleStory(db, going.storyId, { choice: answering(chronicle).choice })).toMatchObject({ status: "done", ended: true });
    expect((await loadReaderOperations(db, next.id)).filter((o) => o.storyId === going.storyId).length).toBeGreaterThan(1);
    expect((await loadReaderOperations(db, next.id)).flatMap((o) => (o.body.kind === "entity.add" && o.storyId === going.storyId ? [o.body.name] : []))).toContain(HERO);
    expect((await loadReaderOperations(db, old)).length).toBe(written);
    expect(await story(going.storyId)).toMatchObject({ read_world_id: old, read_world_ops: 0, chronicle_done: true });
  });

  it("moves the destination of an unfinished story the same way when the reader starts fresh", async () => {
    const readerId = `anon_${"6".repeat(32)}`;
    const old = (await ensureReaderWorld(db, readerId, w.worldId)).id;
    const going = await playStory(db, w.worldId, { readerId, readerWorldId: old }, chapters, facts);
    const fresh = await startFresh(db, readerId, w.worldId);
    expect(await story(going.storyId)).toMatchObject({ reader_world_id: fresh.id, read_world_id: old });
    expect(await chronicleStory(db, going.storyId, { choice: answering(chronicle).choice })).toMatchObject({ status: "done" });
    expect((await loadReaderOperations(db, old)).length).toBe(0);
    expect((await loadReaderOperations(db, fresh.id)).length).toBeGreaterThan(1);
  });
});
