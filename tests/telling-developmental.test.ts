import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import type { Brief } from "@/src/story/brief";
import { developmentalSendBack } from "@/src/story/telling/developmental";
import type { ChapterContext } from "@/src/story/telling/prompt";
import { streamProse } from "@/src/story/telling/stream";

// The developmental notes and the one revision are scripted; no provider key or paid request is used.
const scripted = vi.hoisted(() => ({
  notes: null as unknown,
  revision: { text: "" } as { text: string; error?: string | null; cutOff?: boolean },
  halt: false,
}));

vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async () => {
    if (scripted.halt) throw new BuildHalt("cap", "developmental notes exceeded the build budget");
    return scripted.notes
      ? { ok: true, output: scripted.notes, callId: "test-call", costUsd: 0, attemptIds: ["test-call"] }
      : { ok: false, error: "no developmental notes scripted", callId: "test-call", attemptIds: [] };
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));
vi.mock("@/src/story/telling/stream", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/stream")>()),
  streamProse: vi.fn(async () => ({
    callIds: ["test-call"],
    attempts: 1,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costUsd: 0,
    latencyMs: 0,
    firstTextMs: null,
    error: null,
    cutOff: false,
    ...scripted.revision,
  })),
}));

afterEach(() => {
  scripted.notes = null;
  scripted.revision = { text: "" };
  scripted.halt = false;
  vi.mocked(callStructured).mockClear();
  vi.mocked(streamProse).mockClear();
});

const db = null as unknown as Db;

const brief: Brief = {
  chapter: { number: 1, of: 2 },
  setting: { place: "a place", time: "now" },
  present: ["Lead"],
  must: ["The lead keeps the sealed note."],
  should: [],
  may: [],
  mustNot: [],
  hook: "A door opens.",
  targetWords: 30,
  wordRange: { min: 20, max: 40 },
};

const SCENE_BRIEF: Brief = {
  ...brief,
  wordRange: { min: 32, max: 60 },
  scenes: [
    { number: 1, present: ["Lead"], must: [0], should: [], may: [], wordRange: { min: 16, max: 30 } },
    { number: 2, present: ["Lead"], must: [], should: [], may: [], wordRange: { min: 16, max: 30 } },
  ],
};

const context = (chapterBrief: Brief = brief): ChapterContext => ({
  voice: { profile: "A clear voice.", genreNotes: [], tone: "plain", narration: { person: "third", tense: "past", focus: "Lead" } },
  characters: [{ name: "Lead", sheet: "The lead." }],
  places: [{ name: "a place", description: "A room.", passages: [] }],
  voicePassages: [],
  storySoFar: "The story so far.",
  memory: ["The door was locked."],
  brief: chapterBrief,
});

const NOTE = { focus: "repetition", paragraphs: [1, 2], note: "The sealed note is named twice in a row." };

const DRAFT = [
  "The lead crossed the room and asked if the courier had arrived.",
  "The lead keeps the sealed note.",
  "The lamp went out.",
  "A door opens.",
];
const REVISED = ["The lead crossed the room and asked after the courier.", DRAFT[1], DRAFT[2], DRAFT[3]];

const SCENE_DRAFT = [
  "The lead keeps the sealed note in one hand and reads it twice.",
  "@break",
  "The corridor stayed dark for the length of a breath.",
  "A door opens, and the lead steps toward it.",
];
const SCENE_STARTS = [0, 1];
const SCENE_REVISED = [
  "The lead keeps the sealed note in one hand and reads it twice, slowly.",
  "The lamp on the desk hisses and goes still.",
  "@break",
  SCENE_DRAFT[2],
  SCENE_DRAFT[3],
];
const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");

describe("the developmental send-back of a held chapter", () => {
  it("keeps the draft and makes no revision when there are no notes", async () => {
    scripted.notes = { notes: [] };

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).resolves.toEqual({ paragraphs: DRAFT, notes: [], revised: false });
    expect(streamProse).not.toHaveBeenCalled();
  });

  it("gives one whole-chapter revision for a valid note, and keeps it when it is complete", async () => {
    scripted.notes = { notes: [NOTE] };
    scripted.revision = { text: REVISED.join("\n\n") };

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).resolves.toEqual({ paragraphs: REVISED, notes: [NOTE], revised: true });
    expect(streamProse).toHaveBeenCalledTimes(1);
    expect(vi.mocked(streamProse).mock.calls[0][3]).toMatchObject({ noRetry: true });
    expect(vi.mocked(streamProse).mock.calls[0][2].prompt).toContain(NOTE.note);
  });

  it.each([
    { name: "fails", revision: { text: "", error: "provider timed out" } },
    { name: "is cut off", revision: { text: REVISED.join("\n\n"), cutOff: true } },
    { name: "is empty", revision: { text: "  " } },
    { name: "is below the word floor", revision: { text: "The lead went.\n\nA door opens." } },
  ])("leaves the exact original paragraphs when the revision $name", async ({ revision }) => {
    scripted.notes = { notes: [NOTE] };
    scripted.revision = revision;

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).resolves.toEqual({ paragraphs: DRAFT, notes: [NOTE], revised: false });
  });

  it("leaves the exact original paragraphs when a non-scene revision runs above the brief's word ceiling", async () => {
    scripted.notes = { notes: [NOTE] };
    scripted.revision = { text: words(brief.wordRange!.max + 1) };

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).resolves.toEqual({ paragraphs: DRAFT, notes: [NOTE], revised: false });
    expect(streamProse).toHaveBeenCalledTimes(1);
  });

  it("keeps the original when a 1,600-word revision misses a 1,800-word minimum for a 2,000-word target", async () => {
    const longBrief: Brief = { ...brief, targetWords: 2_000, wordRange: { min: 1_800, max: 2_200 } };
    scripted.notes = { notes: [NOTE] };
    scripted.revision = { text: words(1_600) };

    await expect(developmentalSendBack(db, context(longBrief), "chapter/dev", DRAFT)).resolves.toEqual({
      paragraphs: DRAFT,
      notes: [NOTE],
      revised: false,
    });
    expect(vi.mocked(streamProse).mock.calls[0][3]).toMatchObject({ minWords: 1_800 });
  });

  it.each([
    { name: "the notes call fails", notes: null },
    { name: "a note's focus is not one of the three", notes: { notes: [{ ...NOTE, focus: "mood" }] } },
    { name: "a note names a paragraph outside the chapter", notes: { notes: [{ ...NOTE, paragraphs: [9] }] } },
  ])("makes no revision when $name", async ({ notes }) => {
    scripted.notes = notes;

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).resolves.toEqual({ paragraphs: DRAFT, notes: [], revised: false });
    expect(streamProse).not.toHaveBeenCalled();
  });

  it("keeps the draft when the notes answer is cut off at its output cap", async () => {
    vi.mocked(callStructured).mockResolvedValueOnce({ ok: false, error: "truncated: finish reason length", callId: "test-call", attemptIds: [] });

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).resolves.toEqual({ paragraphs: DRAFT, notes: [], revised: false });
    expect(streamProse).not.toHaveBeenCalled();
  });

  it("keeps every structural mark, moves the scene start to its mark, and stays in each scene's range", async () => {
    scripted.notes = { notes: [NOTE] };
    scripted.revision = { text: SCENE_REVISED.join("\n\n") };

    await expect(developmentalSendBack(db, context(SCENE_BRIEF), "chapter/dev", SCENE_DRAFT, { sceneStarts: SCENE_STARTS })).resolves.toEqual({
      paragraphs: SCENE_REVISED,
      sceneStarts: [0, 2],
      notes: [NOTE],
      revised: true,
    });
  });

  it.each([
    {
      name: "drops the break",
      text: [SCENE_DRAFT[0], SCENE_DRAFT[2], SCENE_DRAFT[3]],
    },
    {
      name: "renames the break",
      text: [SCENE_DRAFT[0], "@heading Papers", SCENE_DRAFT[2], SCENE_DRAFT[3]],
    },
    {
      name: "runs a scene below its minimum",
      text: [SCENE_DRAFT[0], "@break", SCENE_DRAFT[2], SCENE_DRAFT[3]],
    },
    {
      name: "runs a scene over its ceiling",
      text: [`${SCENE_DRAFT[0]} ${words(20)}`, "@break", SCENE_DRAFT[2], SCENE_DRAFT[3]],
    },
  ])("keeps the scene draft when the revision $name", async ({ text }) => {
    scripted.notes = { notes: [NOTE] };
    scripted.revision = { text: text.join("\n\n") };

    await expect(developmentalSendBack(db, context(SCENE_BRIEF), "chapter/dev", SCENE_DRAFT, { sceneStarts: SCENE_STARTS })).resolves.toEqual({
      paragraphs: SCENE_DRAFT,
      sceneStarts: SCENE_STARTS,
      notes: [NOTE],
      revised: false,
    });
  });

  it.each([
    { name: "a start that is not on a scene break", options: { sceneStarts: [0, 2] } },
    { name: "no starts at all", options: {} },
  ])("makes no call for a scene chapter with $name", async ({ options }) => {
    await expect(developmentalSendBack(db, context(SCENE_BRIEF), "chapter/dev", SCENE_DRAFT, options)).resolves.toMatchObject({ paragraphs: SCENE_DRAFT, revised: false });
    expect(callStructured).not.toHaveBeenCalled();
    expect(streamProse).not.toHaveBeenCalled();
  });

  it("lets a build budget halt reach the writer", async () => {
    scripted.halt = true;

    await expect(developmentalSendBack(db, context(), "chapter/dev", DRAFT)).rejects.toBeInstanceOf(BuildHalt);
  });
});
