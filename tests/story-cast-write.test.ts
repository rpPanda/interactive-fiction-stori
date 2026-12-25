// The chapter writer reads the world as a story that begins at a seat may: the plan's asOf cuts the voice passages and the
// cadence anchor it is given, so the prose cannot take its voice from, or be told, what the book tells after the seat.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { createStory, loadStory } from "@/src/story/store";
import { cadenceText } from "@/src/story/telling/cadence";
import { writeChapter } from "@/src/story/telling/write";
import { passageTexts } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";
import { buildWorld, para, part } from "./world-fixture";

const models = vi.hoisted(() => ({ primary: null as unknown }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const writing = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          { type: "text-delta" as const, id: "t", delta: "The cab stopped at the corner of Holt Lane in the grey light.\n\nHester paid the driver and went in." },
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
        chunkDelayInMs: null,
      }),
    }),
  });

describe("a chapter written for a story that begins at a seat", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const w = await buildWorld(db);
    worldId = w.worldId;
    const edited = await applyEdits(
      db,
      worldId,
      [
        // One voice line cited early, one cited late, and an anchor that cites an early and a late passage: with a seat, only the first is read.
        { kind: "world.voice.set", aspect: "rhythm", text: "Short, then a long one.", passages: [para(1, 1)] },
        { kind: "world.voice.set", aspect: "diction", text: "A late turn of phrase.", passages: [para(3, 1)] },
        { kind: "world.voice.set", aspect: "anchor", text: cadenceText({ dialogue: 40, sentenceMean: 18, noDialogueCap: 500 }), passages: [para(1, 1), para(3, 1)] },
      ],
      w.actor,
    );
    expect(edited.rejected).toEqual([]);
  });
  afterAll(async () => drop());

  const promptFor = async (asOf?: string) => {
    const model = writing();
    models.primary = { provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel: model } satisfies ModelChoice;
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: { ...PLAN, ...(asOf ? { asOf } : {}) }, settings: SETTINGS }, "test");
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(shortBrief(briefFor(await loadStory(db, storyId)))), title: "One" }).execute();
    await writeChapter(db, { storyId, number: 1, branch: "" });
    expect((await db.selectFrom("story_chapter").select("complete").where("story_id", "=", storyId).executeTakeFirstOrThrow()).complete).toBe(true);
    return JSON.stringify(model.doStreamCalls[0].prompt);
  };

  it("is given the book's voice up to the seat's part, and the whole book's when there is no seat", async () => {
    const previousSpeech = process.env.STORY_SPEECH;
    delete process.env.STORY_SPEECH;
    try {
      const [early, later] = await passageTexts(db, [para(1, 1), para(3, 1)]);
      expect(early.length).toBeGreaterThan(10);
      expect(later.length).toBeGreaterThan(10);
      const whole = await promptFor();
      expect(whole).toContain(JSON.stringify(early).slice(1, -1));
      expect(whole).toContain(JSON.stringify(later).slice(1, -1));
      expect(whole).not.toContain("Speech samples (register and rhythm only");
      const cut = await promptFor(part(1));
      expect(cut).toContain(JSON.stringify(early).slice(1, -1));
      expect(cut).not.toContain(JSON.stringify(later).slice(1, -1));
    } finally {
      if (previousSpeech === undefined) delete process.env.STORY_SPEECH;
      else process.env.STORY_SPEECH = previousSpeech;
    }
  });

  it("records every checked-speech load failure and releases the chapter lease", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "story-speech-write-"));
    const previousSpeech = process.env.STORY_SPEECH;
    const file = path.join(directory, `${worldId}.json`);
    const cases: { name: string; setting: string; fileText?: string }[] = [
      { name: "empty directory setting", setting: "" },
      { name: "missing folder", setting: path.join(directory, "missing-folder") },
      { name: "missing file", setting: directory },
      { name: "empty file", setting: directory, fileText: "" },
      { name: "malformed file", setting: directory, fileText: "{" },
      { name: "missing paragraph", setting: directory, fileText: JSON.stringify({ "Agnes Pell": [{ address: para(4, 1), text: "The absent paragraph." }] }) },
      { name: "mismatched excerpt", setting: directory, fileText: JSON.stringify({ "Agnes Pell": [{ address: para(1, 1), text: "This is not in the source paragraph." }] }) },
    ];

    try {
      for (const failure of cases) {
        await rm(file, { force: true });
        if (failure.fileText !== undefined) await writeFile(file, failure.fileText);
        process.env.STORY_SPEECH = failure.setting;

        const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
        const brief = JSON.stringify(shortBrief(briefFor(await loadStory(db, storyId))));
        await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief, title: "One" }).execute();
        await expect(writeChapter(db, { storyId, number: 1, branch: "" }), failure.name).rejects.toThrow(
          new RegExp(`${worldId.replaceAll("-", "\\-")}.*${failure.setting ? path.join(failure.setting, `${worldId}.json`).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&") : `${worldId}.json`}`),
        );
        const chapter = await db
          .selectFrom("story_chapter")
          .select(["error", "lease_until"])
          .where("story_id", "=", storyId)
          .where("number", "=", 1)
          .where("branch", "=", "")
          .executeTakeFirstOrThrow();
        expect(chapter.error, failure.name).toContain(worldId);
        expect(chapter.error, failure.name).toContain(`${worldId}.json`);
        expect(chapter.lease_until, failure.name).toBeNull();
      }
    } finally {
      if (previousSpeech === undefined) delete process.env.STORY_SPEECH;
      else process.env.STORY_SPEECH = previousSpeech;
      await rm(directory, { recursive: true, force: true });
    }
  });
});
