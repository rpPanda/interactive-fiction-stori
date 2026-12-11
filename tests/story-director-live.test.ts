// A chapter written ahead in a version 2 story is held until it has been checked and, if flagged, repaired once; a chapter
// the reader is waiting on is also stored only once it is whole, and is left to the memory step (src/story/telling/write.ts, src/story/memory/repair.ts).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { briefFor } from "@/src/story/director";
import { takeAction, type Finding } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";

const seen = vi.hoisted(() => ({ stored: [] as string[][], repair: null as unknown, found: [] as unknown, structured: 0, checked: 0 }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async () => {
    seen.structured++;
    return seen.repair;
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}), namedChoice: () => ({}), siteFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/record", () => ({
  findContradictions: vi.fn(async () => {
    seen.checked++;
    return seen.found;
  }),
}));

const DRAFT = ["Hester kept the letter in her pocket.", "Mr. Hurd handed her the letter at the door.", "She walked home."];
vi.mock("@/src/story/telling/stream", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/stream")>()),
  streamProse: vi.fn(async (db: Db, _model: unknown, _prompt: unknown, meta: { unit: string }) => {
    // The draft arrives in pieces, as a stream does. What a reader could see after each piece is whatever is stored for the chapter then:
    // nothing, since a chapter is stored only once it is whole and checked (write.ts), whatever the stream has produced.
    const [, storyId, number, branch] = meta.unit.split("/");
    const visible = async () =>
      (await db.selectFrom("story_chapter").select("paragraphs").where("story_id", "=", storyId).where("number", "=", Number(number)).where("branch", "=", branch).executeTakeFirstOrThrow()).paragraphs as string[];
    for (let piece = 0; piece < DRAFT.length; piece++) seen.stored.push(await visible());
    return { text: DRAFT.join("\n\n"), callIds: [], attempts: 1, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0, latencyMs: 0 };
  }),
}));

const finding: Finding = { kind: "contradiction", factId: "f1", quote: "Mr. Hurd handed her the letter", explanation: "Hurd never had it." };
const repaired = { ok: true, output: { reasoning: "x", paragraphs: [{ index: 1, text: "Hester handed Mr. Hurd the letter at the door." }] }, attemptIds: [] };

describe("writing a chapter ahead under the version 2 director", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());
  beforeEach(() => {
    seen.stored = [];
    seen.structured = 0;
    seen.checked = 0;
    seen.found = [finding];
    seen.repair = repaired;
  });

  /** A story with chapter 1 written and remembered, and chapter 2 planned behind two choices; `chosen` makes the reader take one. */
  async function story(chosen: boolean) {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Live world" }).execute();
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    expect((await loadStory(db, storyId)).settings?.director).toBe(2);
    const fact = { id: "f1", subject: "letter", text: "Hester kept the letter", kind: "event" as const, holder: null, cites: [], knownToProtagonist: true, importance: 2 as const, quote: "Hester kept the letter in her pocket" };
    await appendStoryOperations(
      db,
      storyId,
      [
        { kind: "fact.record", chapter: 1, facts: [fact] },
        { kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map((action) => ({ action, label: `Do ${action}`, told: "Told.", title: "Next" })) },
        ...(chosen ? [{ kind: "choice.make" as const, after: 1, action: "search-room" }] : []),
      ],
      "test",
    );
    const state = await loadStory(db, storyId);
    const rows = [{ number: 1, branch: "", brief: briefFor({ ...state, chapter: 1, chosen: [] }) }, ...["search-room", "follow-ned"].map((branch) => ({ number: 2, branch, brief: briefFor(takeAction({ ...state, chapter: 1, chosen: [] }, branch)) }))];
    for (const r of rows) await db.insertInto("story_chapter").values({ story_id: storyId, ...r, brief: JSON.stringify(r.brief), title: "T", complete: r.number === 1 }).execute();
    return storyId;
  }
  const stored = async (storyId: string) => (await db.selectFrom("story_chapter").select(["paragraphs", "complete"]).where("story_id", "=", storyId).where("number", "=", 2).where("branch", "=", "search-room").executeTakeFirstOrThrow());

  it("stores nothing while it checks, repairs the flagged paragraph once, and releases the repaired chapter", async () => {
    const storyId = await story(false);
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.stored).toEqual(DRAFT.map(() => []));
    expect(seen.checked).toBe(1);
    expect(seen.structured).toBe(1);
    const row = await stored(storyId);
    expect(row.complete).toBe(true);
    expect(row.paragraphs).toEqual([DRAFT[0], "Hester handed Mr. Hurd the letter at the door.", DRAFT[2]]);
  });

  it("keeps the original when the repair fails, and does not try again", async () => {
    const storyId = await story(false);
    seen.repair = { ok: false, error: "stubbed", attemptIds: [] };
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.structured).toBe(1);
    expect((await stored(storyId)).paragraphs).toEqual(DRAFT);
  });

  it("stores a chapter the reader is already waiting on only once it is whole, at once, and leaves it to the memory step", async () => {
    const storyId = await story(true);
    await writeChapter(db, { storyId, number: 2, branch: "search-room" });
    expect(seen.stored).toEqual(DRAFT.map(() => []));
    expect(seen.checked).toBe(0);
    expect((await stored(storyId)).paragraphs).toEqual(DRAFT);
  });
});
