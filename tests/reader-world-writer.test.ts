// The chapter writer reads the reader's world the story was begun in, at the story's pin, as its plan and casting did: what the
// reader's earlier stories left true of the people on stage reaches the prompt, as lines of data. A story with no reader's world, or
// whose reader's world holds nothing from an earlier story, is written from exactly the prompt it always had.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { loadWorldMaterial } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { appendReaderOperations, ensureReaderWorld, readerOpsNow, readerWorldAtPin, stableId, type NewReaderOperation } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { A, B, plan } from "./reader-world-fixture";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";
import { buildWorld } from "./world-fixture";

const models = vi.hoisted(() => ({ primary: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn(async () => ({ ok: false, error: "none scripted", callId: "c", attemptIds: [] })) }));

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

describe("the chapter writer in a reader's world", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  let end: string;
  const NELL = "Nell Ward";
  // The people of the story written: two of the book's, and the hero an earlier story of this reader left in the world.
  const second = { ...plan, cast: plan.cast.map((c, i) => (i === 2 ? { ...c, name: NELL, worldName: NELL } : c)) };
  const reader = `anon_${"e".repeat(32)}`;
  let earlier: string;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    end = `the-lantern-keepers/3`;
    earlier = await createStory(db, w.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "reader");
  });
  afterAll(async () => drop());

  /** A story of the second plan with its first chapter planned, on stage the book's two and the earlier hero. */
  async function story(readerWorldId: string | null) {
    const id = await createStory(db, w.worldId, { kind: "story.start", plan: second, settings: SETTINGS }, "reader");
    if (readerWorldId) await db.updateTable("story").set({ reader_world_id: readerWorldId, read_world_id: readerWorldId, read_world_ops: await readerOpsNow(db, readerWorldId), reader_id: reader }).where("id", "=", id).execute();
    const brief = { ...shortBrief(briefFor(await loadStory(db, id))), present: [A.name, B.name, NELL] };
    await db.insertInto("story_chapter").values({ story_id: id, number: 1, branch: "", brief: JSON.stringify(brief), title: "One" }).execute();
    return id;
  }
  /** The prompt the writer sent for the story's first chapter. */
  async function prompt(storyId: string) {
    const model = writer();
    models.primary = { provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel: model } satisfies ModelChoice;
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect(model.doStreamCalls).toHaveLength(1);
    return JSON.stringify(model.doStreamCalls[0].prompt);
  }

  const layer = async (readerWorldId: string, by: string): Promise<void> => {
    const hero = stableId(readerWorldId, "hero", NELL);
    const op = (body: NewReaderOperation["body"], actor: NewReaderOperation["actor"] = "chronicler"): NewReaderOperation => ({ body, actor, storyId: by, chapter: 2 });
    const result = await appendReaderOperations(db, readerWorldId, [
      op({ kind: "entity.add", entityId: hero, entityKind: "character", name: NELL, description: "The hero of “The Lamp Before Dawn”.", aliases: [], sourceDivisions: [] }, "legacy"),
      op({ kind: "event.add", eventId: randomUUID(), at: end, summary: "Nell Ward and Agnes Pell stood together on the quay", participants: [hero, w.id.agnes], placeId: null, told: "now", after: null, placed: false, passages: [], quote: "Nell and Agnes stood on the quay" }),
      op({ kind: "fact.state", factId: randomUUID(), subjectId: w.id.agnes, link: "knows", objectId: hero, at: end, until: null, says: w.id.harrow, certainty: "stated", status: "accepted", note: "Agnes has known her since the quay", passages: [], quote: "" }),
      op({ kind: "fact.state", factId: randomUUID(), subjectId: w.id.harrow, link: "knows", objectId: hero, at: end, until: null, says: w.id.agnes, certainty: "implied", status: "accepted", note: "Agnes thinks the captain knows more than he says", passages: [], quote: "" }, "reflection"),
      op({ kind: "sheet.set", entityId: hero, field: "status", text: "has left the Blue Lantern", passages: [] }),
    ]);
    expect(result.rejected).toEqual([]);
  };

  it("tells the writer what the reader's earlier stories left true of the people on stage, and nothing of the story's own changes", async () => {
    const rw = await ensureReaderWorld(db, reader, w.worldId);
    await layer(rw.id, earlier);
    // The story's own part-boundary chronicle is the story, not what came before it.
    const bound = await story(rw.id);
    await appendReaderOperations(db, rw.id, [{ body: { kind: "event.add", eventId: randomUUID(), at: end, summary: "An event of this very story", participants: [w.id.agnes], placeId: null, told: "now", after: null, placed: false, passages: [], quote: "" }, actor: "chronicler", storyId: bound, chapter: 1 }]);

    const sent = await prompt(bound);
    expect(sent).toContain("From this reader's earlier stories in this world");
    // The legacy hero, a chronicled event, a claim as a claim, a reflected belief as a belief, a status.
    expect(sent).toContain("The hero of “The Lamp Before Dawn”.");
    expect(sent).toContain("Nell Ward and Agnes Pell stood together on the quay");
    expect(sent).toContain("Captain Harrow says Agnes Pell knows Nell Ward");
    expect(sent).toContain("Agnes Pell believes: Agnes thinks the captain knows more than he says");
    expect(sent).toContain("has left the Blue Lantern");
    expect(sent).not.toContain("An event of this very story");
    // It stands in the sheet of the person it is about, as data in their tag.
    expect(sent).toMatch(/<character name=\\"Nell Ward\\">[^]*The hero of/);
  });

  it("writes a story with no reader's world, or one that no earlier story changed, from the prompt it always had", async () => {
    const plain = await prompt(await story(null));
    expect(plain).not.toContain("earlier stories");
    const fresh = await ensureReaderWorld(db, `anon_${"f".repeat(32)}`, w.worldId);
    expect(await prompt(await story(fresh.id))).toBe(plain);
    // And the material the writer reads is the world's own, with nothing added.
    const pin = await pinFor(db, w.worldId);
    const material = await loadWorldMaterial(db, w.worldId, pin);
    expect(Object.keys(material)).not.toContain("earlier");
    expect(await loadWorldMaterial(db, w.worldId, pin, { readerWorldId: fresh.id, forStory: earlier })).toEqual(material);
  });

  it("reads the reader's world only at the edition the story's pin holds, and only for the world it was begun in", async () => {
    const rw = await ensureReaderWorld(db, reader, w.worldId);
    const pinned = await pinFor(db, w.worldId);
    expect(await readerWorldAtPin(db, rw.id, w.worldId, pinned)).toBe(rw.id);
    expect(await readerWorldAtPin(db, null, w.worldId, pinned)).toBeNull();
    expect(await readerWorldAtPin(db, rw.id, w.worldId, null)).toBeNull();
    expect(await readerWorldAtPin(db, rw.id, randomUUID(), pinned)).toBeNull();
    // A later edition with other content: a story pinned to it is not written from a layer built on the earlier one.
    await applyEdits(db, w.worldId, [{ kind: "world.profile.set", field: "summary", text: "A harbour town, rebuilt.", passages: [] }], w.actor);
    const later = await pinFor(db, w.worldId);
    expect(later).toBeGreaterThan(pinned);
    expect(await readerWorldAtPin(db, rw.id, w.worldId, later)).toBeNull();
    const newer = await story(rw.id);
    expect(await prompt(newer)).not.toContain("earlier stories");
  });
});
