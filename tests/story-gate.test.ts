// The consistency gate of the chapter writer (telling/write.ts, telling/gate.ts): a chapter after the first, with nothing stored, is checked
// against the story's earlier chapters and fixed facts before any paragraph is stored, a finding is repaired once, and a finding
// whose quote is not in the text is dropped. A reader's first chapter is not checked: it streams live. The model's stream and every structured
// answer are scripted.
import { randomUUID } from "node:crypto";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { briefFor } from "@/src/story/director";
import { repairBeforeRelease } from "@/src/story/memory/repair";
import { editChapter } from "@/src/story/telling/edit";
import { consistencyCheck, type Route } from "@/src/story/telling/gate";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";

const models = vi.hoisted(() => ({ primary: null as unknown }));
const ledger = vi.hoisted(() => ({ result: [] as [] | null }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/repair", async (original) => ({ ...(await original<typeof import("@/src/story/memory/repair")>()), checksBeforeRelease: vi.fn(() => true) }));
vi.mock("@/src/story/memory/record", async (original) => ({
  ...(await original<typeof import("@/src/story/memory/record")>()),
  findContradictions: vi.fn(async () => ledger.result),
}));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/story/telling/edit", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/edit")>()),
  editChapter: vi.fn(async (_db: unknown, _context: unknown, _unit: string, paragraphs: string[]) => ({ paragraphs, status: "unchanged" })),
}));

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const writer = (text: string) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          ...text.split(/(?<=\n\n)/).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
        chunkDelayInMs: null,
      }),
    }),
  });
const choice = (languageModel: MockLanguageModelV4): ModelChoice => ({ provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel });

const CHAPTER = ["The ferryman came up the slip with his face open to the bone.", "Hester went down the stair for the constable."];
const REPAIRED = "Hester went up the stair for the constable.";
const SPOKEN = `"Hester went down the stair," said the constable, "for the lamp."`;
const SPOKEN_REPAIRED = `"Hester went up the stair," said the constable, "for the lamp."`;
const none = { found: false, paragraph: 0, quote: "" };
const verdict = () => ({ reasoning: "Read it.", rating: none, minorRomance: none, secret: none });

const answers = vi.hoisted(() => ({ consistency: [] as unknown[], check: [] as unknown[], repair: [] as unknown[], developmental: [] as unknown[] }));
const QUEUES: Record<string, keyof typeof answers> = {
  "story.gate.consistency": "consistency",
  "story.output.check": "check",
  "story.memory.repair": "repair",
  "telling.chapter.developmental.notes": "developmental",
};
let db: Db;
let drop: () => Promise<void>;
let storedAtCheck: unknown[] = [];
let storyIdAtCheck = "";
let numberAtCheck = 2;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});
beforeEach(() => {
  answers.consistency = [];
  answers.check = [];
  answers.repair = [];
  answers.developmental = [];
  ledger.result = [];
  storedAtCheck = [];
  models.primary = choice(writer(CHAPTER.join("\n\n")));
  vi.mocked(editChapter).mockClear();
  vi.mocked(callStructured).mockReset();
  vi.mocked(callStructured).mockImplementation((async (_ctx: unknown, prompt: { id: string }) => {
    if (prompt.id === "story.gate.consistency" || prompt.id === "story.output.check") storedAtCheck.push((await chapter(storyIdAtCheck, numberAtCheck)).paragraphs);
    const queue = answers[QUEUES[prompt.id]];
    const next = queue?.shift();
    return next ? { ok: true, output: next, callId: "c", costUsd: 0, attemptIds: ["c"] } : { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
  }) as never);
});

/** A story with its first chapter planned, or for the second, the first chapter written and the second planned ahead of its reader. */
async function planned(settings: object, number: 1 | 2) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Gate world" }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, ...settings } }, "test");
  const brief = shortBrief(briefFor(await loadStory(db, storyId)));
  if (number === 1) {
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(brief), title: "One" }).execute();
  } else {
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(brief), title: "One", paragraphs: JSON.stringify(["The first chapter, already read."]), complete: true }).execute();
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 2, branch: "", brief: JSON.stringify(brief), title: "Two" }).execute();
  }
  storyIdAtCheck = storyId;
  numberAtCheck = number;
  return { storyId, place: brief.setting.place };
}
const chapter = (storyId: string, number: number) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "gate"]).where("story_id", "=", storyId).where("number", "=", number).executeTakeFirstOrThrow();
const ids = () => vi.mocked(callStructured).mock.calls.map((c) => (c[1] as { id: string }).id);
/** The finding a check makes of the second paragraph: its quote is in the chapter, and the earlier words are the fixed place. */
const planted = (place: string) => ({ findings: [{ kind: "person_and_place", quote: CHAPTER[1], earlier: place, explanation: "She is not on the stair at that hour." }] });

describe("the consistency gate of a chapter after the first", () => {
  it("repairs a planted contradiction before any paragraph is stored, and releases the repaired chapter", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [planted(place)];
    answers.repair = [{ reasoning: "Moved her.", paragraphs: [{ index: 1, text: REPAIRED }] }];
    answers.check = [verdict()];

    await writeChapter(db, { storyId, number: 2, branch: "" });

    // Read by the consistency check before the repair and by the output check after it: nothing is stored at either.
    expect(storedAtCheck).toEqual([[], []]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: [CHAPTER[0], REPAIRED] });
    expect(ids()).toEqual(["story.gate.consistency", "story.memory.repair", "story.output.check"]);
  });

  it("reports an unavailable ledger check separately from a clean route check", async () => {
    ledger.result = null;
    answers.consistency = [{ findings: [] }];
    answers.check = [verdict()];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});
    const { storyId } = await planned({ outputCheck: true }, 2);
    await appendStoryOperations(
      db,
      storyId,
      [{
        kind: "fact.record",
        chapter: 1,
        facts: [{
          id: "f1",
          subject: "Hester Dunn",
          text: "Hester held the letter.",
          kind: "detail",
          holder: null,
          cites: [],
          knownToProtagonist: true,
          importance: 2,
          quote: "Hester held the letter.",
        }],
      }],
      "test",
    );

    try {
      await writeChapter(db, { storyId, number: 2, branch: "" });

      expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("ledger=unavailable; route=clean; repair=not_needed"));
    } finally {
      report.mockRestore();
    }
  });

  it("leaves an unresolved contradiction available for review when its repair fails", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [planted(place)];
    answers.check = [verdict()];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      await writeChapter(db, { storyId, number: 2, branch: "" });

      expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("ledger=inapplicable; route=finding; repair=failure"));
    } finally {
      report.mockRestore();
    }
  });

  it("reports a repair that made no change separately from a failed repair", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [planted(place)];
    answers.repair = [{ reasoning: "No edit.", paragraphs: [{ index: 1, text: CHAPTER[1] }] }];
    answers.check = [verdict()];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      await writeChapter(db, { storyId, number: 2, branch: "" });

      expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("ledger=inapplicable; route=finding; repair=no_change"));
    } finally {
      report.mockRestore();
    }
  });

  it("does not release a repaired chapter when the existing mandatory check is unavailable", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [planted(place)];
    answers.repair = [{ reasoning: "Moved her.", paragraphs: [{ index: 1, text: REPAIRED }] }];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      await writeChapter(db, { storyId, number: 2, branch: "" });

      expect(
        vi.mocked(callStructured).mock.calls.find((c) => (c[1] as { id: string }).id === "story.output.check")?.[2],
      ).toMatchObject({ paragraphs: [CHAPTER[0], REPAIRED] });
      expect(await chapter(storyId, 2)).toMatchObject({
        complete: false,
        error: "This chapter could not be checked, so it was held back.",
        gate: "held",
        paragraphs: [],
      });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("ledger=inapplicable; route=finding; repair=repaired"));
      expect(ids()).toEqual(["story.gate.consistency", "story.memory.repair", "story.output.check"]);
    } finally {
      report.mockRestore();
    }
  });

  it("reports an untaken-outcome clash as a route finding without repairing it", async () => {
    const { storyId } = await planned({ outputCheck: true }, 2);
    const state = await loadStory(db, storyId);
    const untaken = "Had it been chosen, the next chapter would open with the ledger left at the inn.";
    const route: Route = {
      number: 2,
      brief: briefFor(state),
      plan: state.plan!,
      protagonist: state.settings!.protagonist,
      earlier: "",
      untaken: [untaken],
    };
    answers.consistency = [{ findings: [{ kind: "untaken_route", quote: CHAPTER[1], earlier: untaken }] }];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});
    const warning = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const released = await repairBeforeRelease(db, storyId, state, CHAPTER, route, `story/${storyId}/2/start`);

      expect(released).toEqual({ paragraphs: CHAPTER, findings: [], repaired: false });
      expect(report).toHaveBeenCalledWith(
        expect.stringContaining("ledger=inapplicable; route=finding; repair=not_needed"),
      );
      expect(ids()).toEqual(["story.gate.consistency"]);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining("clash with an outcome the reader did not take"));
    } finally {
      report.mockRestore();
      warning.mockRestore();
    }
  });

  it("reports a rewrite rejected by the repair safeguards as a failure", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [planted(place)];
    answers.repair = [{ reasoning: "Tried.", paragraphs: [{ index: 1, text: "Too short." }] }];
    answers.check = [verdict()];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      await writeChapter(db, { storyId, number: 2, branch: "" });

      expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("ledger=inapplicable; route=finding; repair=failure"));
    } finally {
      report.mockRestore();
    }
  });

  it("drops a finding whose quote is not in the text, so no repair is made", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [{ findings: [{ kind: "names_and_roles", quote: "A line the chapter never says.", earlier: place, explanation: "Made up." }] }];
    answers.check = [verdict()];

    await writeChapter(db, { storyId, number: 2, branch: "" });

    expect(ids()).not.toContain("story.memory.repair");
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
  });

  it("keeps a finding whose quote leaves out the speaker, and flags the paragraph of that speech", async () => {
    models.primary = choice(writer([CHAPTER[0], SPOKEN].join("\n\n")));
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [{ findings: [{ kind: "person_and_place", quote: "Hester went down the stair for the lamp", earlier: place, explanation: "She is not on the stair at that hour." }] }];
    answers.repair = [{ reasoning: "Moved her.", paragraphs: [{ index: 1, text: SPOKEN_REPAIRED }] }];
    answers.check = [verdict()];

    await writeChapter(db, { storyId, number: 2, branch: "" });

    expect(vi.mocked(callStructured).mock.calls.find((c) => (c[1] as { id: string }).id === "story.memory.repair")?.[2]).toMatchObject({ flagged: [{ index: 1 }] });
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: [CHAPTER[0], SPOKEN_REPAIRED] });
  });

  it("keeps a finding whose quote starts with its paragraph's number, and returns the quote without it", async () => {
    const { storyId, place } = await planned({ outputCheck: true }, 2);
    answers.consistency = [{ findings: [{ kind: "person_and_place", quote: `[2] ${CHAPTER[1]}`, earlier: place, explanation: "She is not on the stair at that hour." }] }];
    const state = await loadStory(db, storyId);
    const route: Route = { number: 2, brief: briefFor(state), plan: state.plan!, protagonist: state.settings!.protagonist, earlier: "", untaken: [] };

    expect(await consistencyCheck(db, route, CHAPTER, "unit")).toEqual([expect.objectContaining({ quote: CHAPTER[1], earlier: place })]);
  });

  it("repairs the later of two clashing passages of one paragraph, whichever way round the check gave them", async () => {
    const both = "The lamp was out when Hester came in. She sat a while. “I saw,” said Hester, “by the light of the lamp.”";
    models.primary = choice(writer([CHAPTER[0], both].join("\n\n")));
    const { storyId } = await planned({ outputCheck: true }, 2);
    answers.consistency = [{ findings: [{ kind: "object_and_holder", quote: "The lamp was out when Hester came in.", earlier: "I saw by the light of the lamp", explanation: "" }] }];
    answers.check = [verdict()];

    await writeChapter(db, { storyId, number: 2, branch: "" });

    expect(vi.mocked(callStructured).mock.calls.find((c) => (c[1] as { id: string }).id === "story.memory.repair")?.[2]).toMatchObject({
      flagged: [{ index: 1, findings: [{ fact: "The lamp was out when Hester came in.", quote: "I saw by the light of the lamp" }] }],
    });
  });

  it("does not check a first chapter: it streams live, with no consistency check, no edit and no hold", async () => {
    const { storyId } = await planned({ outputCheck: true }, 1);
    answers.check = [verdict()];

    await writeChapter(db, { storyId, number: 1, branch: "" });

    expect(ids()).not.toContain("story.gate.consistency");
    expect(editChapter).not.toHaveBeenCalled();
    expect(await chapter(storyId, 1)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
  });

  it("reviews a prepared first chapter before its output check, and does not review a reader's first chapter", async () => {
    const prepared = await planned({ outputCheck: true }, 1);
    answers.developmental = [{ notes: [] }];
    answers.check = [verdict()];
    const report = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      await writeChapter(db, { storyId: prepared.storyId, number: 1, branch: "" }, { prepared: true });

      expect(ids()).toEqual(["telling.chapter.developmental.notes", "story.output.check"]);
      expect(editChapter).toHaveBeenCalledTimes(1);
      expect(await chapter(prepared.storyId, 1)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
      expect(report).toHaveBeenCalledWith(expect.stringContaining("ledger=inapplicable; route=inapplicable; repair=not_needed"));
    } finally {
      report.mockRestore();
    }

    vi.mocked(callStructured).mockClear();
    const reader = await planned({ outputCheck: true }, 1);
    answers.check = [verdict()];
    await writeChapter(db, { storyId: reader.storyId, number: 1, branch: "" });
    expect(ids()).toEqual(["story.output.check"]);
    expect(await chapter(reader.storyId, 1)).toMatchObject({ complete: true, gate: "released" });
  });
});
