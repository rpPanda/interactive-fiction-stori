import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import type { Brief } from "@/src/story/brief";
import { editChapter } from "@/src/story/telling/edit";
import type { ChapterContext } from "@/src/story/telling/prompt";

const scripted = vi.hoisted(() => ({ output: null as unknown, fail: false, halt: false }));

// The editor's structured response is scripted; no provider key or paid request is used.
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async () => {
    if (scripted.halt) throw new BuildHalt("cap", "editor call exceeded the build budget");
    if (scripted.fail) throw new Error("editor timed out");
    return scripted.output
      ? { ok: true, output: scripted.output, callId: "test-call", costUsd: 0, attemptIds: ["test-call"] }
      : { ok: false, error: "no editor response scripted", callId: "test-call", attemptIds: [] };
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));

const brief: Brief = {
  chapter: { number: 1, of: 2 },
  setting: { place: "a place", time: "now" },
  present: ["Lead"],
  must: ["The lead keeps the sealed note."],
  should: [],
  may: [],
  mustNot: [],
  hook: "A door opens.",
  targetWords: 20,
  wordRange: { min: 20, max: 40 },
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

const evidence = (paragraph: number, quote: string) => [{ item: 1, evidence: [{ paragraph, quote }] }];
const response = (over: object = {}) => ({ faults: [{ paragraph: 1, kind: "scene-join", why: "The transition repeats the room." }], mustEvidence: evidence(2, "The lead keeps the sealed note."), edits: [], ...over });

afterEach(() => {
  scripted.output = null;
  scripted.fail = false;
  scripted.halt = false;
  vi.mocked(callStructured).mockClear();
});

describe("the whole-chapter editor", () => {
  it("reads the assembled chapter and pack notes, then changes only the located paragraph", async () => {
    const paragraphs = [
      "The lead crossed the room and asked if the courier had arrived.",
      "The lead keeps the sealed note.",
      "The lamp went out.",
      "A door opens.",
    ];
    scripted.output = response({
      edits: [{ action: "replace", paragraph: 1, text: "The lead crossed the room and asked after the courier." }],
    });

    const edited = await editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, ["No pleasant chatter without a shift."]);

    expect(edited.paragraphs).toEqual([
      "The lead crossed the room and asked after the courier.",
      paragraphs[1],
      paragraphs[2],
      paragraphs[3],
    ]);
    const [, prompt, input] = vi.mocked(callStructured).mock.calls[0] as unknown as [
      { noRetry: boolean; maxInputTokens: number; maxOutputTokens: number; signal: AbortSignal },
      { id: string },
      { editorNotes: string[]; paragraphs: { paragraph: number; text: string }[] },
    ];
    expect(prompt.id).toBe("telling.chapter.editor");
    expect(input.editorNotes).toEqual(["No pleasant chatter without a shift."]);
    expect(input.paragraphs.map(({ paragraph }) => paragraph)).toEqual([1, 2, 3, 4]);
    expect(input.paragraphs[0].text).toBe(paragraphs[0]);
    expect(vi.mocked(callStructured).mock.calls[0][0]).toMatchObject({
      stage: "story-polish",
      noRetry: true,
      maxInputTokens: expect.any(Number),
      maxOutputTokens: expect.any(Number),
    });
  });

  it("keeps must evidence and the final hook paragraph unchanged", async () => {
    const paragraphs = [
      "The room had a door.",
      "The lead keeps the sealed note.",
      "A door opens.",
    ];
    const short = { ...brief, wordRange: { min: 16, max: 40 } };
    for (const edit of [
      { action: "replace" as const, paragraph: 2, text: "The lead gives away the sealed note." },
      { action: "replace" as const, paragraph: 3, text: "A door stays shut." },
    ]) {
      scripted.output = response({
        faults: [{ paragraph: edit.paragraph, kind: "scene-join", why: "This located paragraph should remain protected." }],
        edits: [edit],
      });

      await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs });
    }
  });

  it("keeps the original if an edit would take the chapter below its word floor", async () => {
    const paragraphs = [
      "The lead keeps the sealed note in one hand.",
      "A redundant paragraph repeats the same detail.",
      "A door opens, and the lead steps toward it.",
    ];
    scripted.output = response({
      mustEvidence: evidence(1, "The lead keeps the sealed note"),
      faults: [{ paragraph: 2, kind: "repeated-exposition", why: "The same detail was stated already." }],
      edits: [{ action: "delete", paragraph: 2 }],
    });
    const short = { ...brief, wordRange: { min: 28, max: 40 }, must: ["The lead keeps the sealed note."] };

    await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs });
  });

  it("adjusts scene starts for an inserted bridge and keeps both scene floors", async () => {
    const sceneBrief: Brief = {
      ...brief,
      wordRange: { min: 16, max: 30 },
      scenes: [
        { number: 1, present: ["Lead"], must: [0], should: [], may: [], wordRange: { min: 8, max: 15 } },
        { number: 2, present: ["Lead"], must: [], should: [], may: [], wordRange: { min: 8, max: 15 } },
      ],
    };
    const paragraphs = [
      "The lead keeps the sealed note in one hand.",
      "They turned toward the hall.",
      "@break",
      "The corridor stayed dark for the length of a breath.",
      "A door opens, and the lead steps toward it.",
    ];
    scripted.output = response({
      mustEvidence: evidence(1, "The lead keeps the sealed note"),
      faults: [{ paragraph: 1, kind: "scene-join", why: "A short bridge makes the movement clear." }],
      edits: [{ action: "bridge", paragraph: 1, text: "They crossed the room before turning." }],
    });

    const edited = await editChapter(null as unknown as Db, context(sceneBrief), "chapter/edit", paragraphs, [], undefined, [0, 2]);

    expect(edited.paragraphs).toEqual([
      paragraphs[0],
      "They crossed the room before turning.",
      paragraphs[1],
      "@break",
      paragraphs[3],
      paragraphs[4],
    ]);
    expect(edited.sceneStarts).toEqual([0, 3]);
  });

  it("applies figures, listed-choices and stakes faults to a whole chapter of a scene brief", async () => {
    const sceneBrief: Brief = {
      ...brief,
      wordRange: { min: 16, max: 30 },
      scenes: [
        { number: 1, present: ["Lead"], must: [0], should: [], may: [], wordRange: { min: 8, max: 15 } },
        { number: 2, present: ["Lead"], must: [], should: [], may: [], wordRange: { min: 8, max: 15 } },
      ],
    };
    const paragraphs = [
      "Forty sheets had been sent, and nine were short on the shelf.",
      "The lead keeps the sealed note, and the courses open are the depot, the Vicar and the carrier.",
      "The ward would go without its sheets.",
      "A door opens, and the lead steps toward it.",
    ];
    scripted.output = response({
      quantities: [{ paragraph: 1, counts: "sheets", figure: "forty sent, nine short" }],
      reconciliation: [{ counts: "sheets", verdict: "conflicts", settled: "forty sent, six bundles on the shelf" }],
      stakes: null,
      faults: [
        { paragraph: 1, kind: "figures", why: "Nine short does not follow from forty sent and six bundles found." },
        { paragraph: 2, kind: "listed-choices", why: "The paragraph lists the courses open to the lead." },
        { paragraph: 3, kind: "stakes", why: "The loss is narrated and no one on the page acts from it." },
      ],
      mustEvidence: evidence(2, "The lead keeps the sealed note"),
      edits: [
        { action: "replace", paragraph: 1, text: "Forty sheets had been sent, and six bundles were on the shelf." },
        { action: "replace", paragraph: 2, text: "The lead keeps the sealed note, and goes to ask the depot about the count." },
        { action: "replace", paragraph: 3, text: "The lead said the ward would have no sheets." },
      ],
    });

    const edited = await editChapter(null as unknown as Db, { ...context(sceneBrief), offered: ["Ask the depot", "Ask the Vicar"] }, "chapter/edit", paragraphs, []);

    expect(edited.paragraphs).toEqual([
      "Forty sheets had been sent, and six bundles were on the shelf.",
      "The lead keeps the sealed note, and goes to ask the depot about the count.",
      "The lead said the ward would have no sheets.",
      paragraphs[3],
    ]);
    const [, , input] = vi.mocked(callStructured).mock.calls[0] as unknown as [unknown, unknown, { offered: string[] }];
    expect(input.offered).toEqual(["Ask the depot", "Ask the Vicar"]);
  });

  it("corrects a figure in a must paragraph only where the must quote survives", async () => {
    const paragraphs = [
      "Forty sheets had been sent, and nine were short on the shelf.",
      "The lead keeps the sealed note, and counts forty-eight bundles on the sheet.",
      "The ward would go without its sheets.",
      "A door opens, and the lead steps toward it.",
    ];
    const correction = (text: string) =>
      response({
        faults: [{ paragraph: 2, kind: "figures", why: "The bundles on the sheet do not match the count on the shelf." }],
        mustEvidence: evidence(2, "The lead keeps the sealed note"),
        edits: [{ action: "replace", paragraph: 2, text }],
      });

    scripted.output = correction("The lead keeps the sealed note, and counts six bundles on the shelf against forty-eight on the sheet.");
    const kept = await editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, []);
    expect(kept.paragraphs[1]).toBe("The lead keeps the sealed note, and counts six bundles on the shelf against forty-eight on the sheet.");

    scripted.output = correction("The lead counts six bundles on the shelf against forty-eight on the sheet.");
    const dropped = await editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, []);
    expect(dropped.paragraphs).toEqual(paragraphs);
  });

  it("keeps the original when the structured call fails", async () => {
    scripted.fail = true;
    const paragraphs = ["The lead keeps the sealed note.", "A door opens."];

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs });
  });

  it.each([
    { action: "replace" as const, text: "@break" },
    { action: "bridge" as const, text: "@heading An editor's note" },
  ])("does not let an edit introduce a structural mark ($action)", async ({ action, text }) => {
    const paragraphs = [
      "The lead crossed the room and asked if the courier had arrived.",
      "The lead keeps the sealed note.",
      "The lamp went out.",
      "A door opens.",
    ];
    scripted.output = response({ edits: [{ action, paragraph: 1, text }] });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs });
  });

  it("propagates a build budget halt to the writer", async () => {
    scripted.halt = true;

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", ["The lead keeps the sealed note.", "A door opens."], [])).rejects.toBeInstanceOf(BuildHalt);
  });
});
