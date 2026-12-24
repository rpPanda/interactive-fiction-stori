import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import type { Brief } from "@/src/story/brief";
import { editChapter, mustItemsOf } from "@/src/story/telling/edit";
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

const evidence = (paragraph: number, quote: string) => [{ item: mustItemsOf(brief)[0].id, evidence: [{ paragraph, quote }] }];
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
      { id: string; system: string; schema: { safeParse: (value: unknown) => { success: boolean } } },
      { editorNotes: string[]; paragraphs: { paragraph: number; text: string }[] },
    ];
    expect(prompt.id).toBe("telling.chapter.editor");
    expect(prompt.system).toContain("never the item's text");
    const mustId = mustItemsOf(brief)[0].id;
    expect(
      prompt.schema.safeParse({
        faults: [],
        mustEvidence: [{ item: mustId, evidence: [{ paragraph: 2, quote: "The lead keeps the sealed note." }] }],
        edits: [],
      }).success,
    ).toBe(true);
    expect(
      prompt.schema.safeParse({
        faults: [],
        mustEvidence: [{ item: brief.must[0], evidence: [{ paragraph: 2, quote: "The lead keeps the sealed note." }] }],
        edits: [],
      }).success,
    ).toBe(false);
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

  it("protects must paragraphs and refuses a bridge after the final paragraph", async () => {
    const paragraphs = [
      "The room had a narrow door beside the tall window and the writing desk.",
      "The lead keeps the sealed note. It is beside the old brass lamp.",
      "A door opens, and the lead waits beside the desk.",
    ];
    const short = { ...brief, wordRange: { min: 16, max: 40 } };
    scripted.output = response({
      faults: [
        { paragraph: 2, kind: "unnoticed-contradiction", why: "The note's state conflicts with the established fact." },
        { paragraph: 3, kind: "scene-join", why: "The final paragraph contradicts the established door state." },
      ],
      mustEvidence: evidence(2, "The lead keeps the sealed note."),
      edits: [
        { action: "replace", paragraph: 2, text: "The lead keeps the sealed note. It remains beside the old brass lamp." },
        { action: "replace", paragraph: 3, text: "The door opens, and the lead steps into the hall." },
      ],
    });

    const edited = await editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, []);

    expect(edited).toMatchObject({ paragraphs, status: "rejected", reason: expect.stringContaining("must item") });

    scripted.output = response({
      mustEvidence: evidence(2, "The lead keeps the sealed note."),
      faults: [{ paragraph: 3, kind: "scene-join", why: "The ending needs a bridge." }],
      edits: [{ action: "bridge", paragraph: 3, text: "They crossed the threshold." }],
    });
    await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("bridge"),
    });
  });

  it("protects a must paragraph even when the editor omits that paragraph from its evidence", async () => {
    const paragraphs = [
      "The lead keeps the sealed note.",
      "The lead keeps the sealed note. It is beside the old brass lamp.",
      "A door opens, and the lead waits beside the desk.",
    ];
    scripted.output = response({
      mustEvidence: evidence(1, "The lead keeps the sealed note."),
      faults: [{ paragraph: 2, kind: "unnoticed-contradiction", why: "The note's location conflicts with the story." }],
      edits: [{ action: "replace", paragraph: 2, text: "The lead keeps the sealed note. It remains beside the brass lamp." }],
    });
    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("must item"),
    });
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

    await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs, status: "rejected" });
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

  it("uses stable must IDs and protects a must paragraph from replacement", async () => {
    const paragraphs = ["The lead keeps the sealed note. It is beside the old brass lamp.", "A door opens, and the lead waits beside the desk."];
    scripted.output = response({
      faults: [{ paragraph: 1, kind: "unnoticed-contradiction", why: "The paragraph says the note is sealed after it was opened." }],
      mustEvidence: evidence(1, "The lead keeps the sealed note."),
      edits: [{ action: "replace", paragraph: 1, text: "The lead keeps the sealed note. It remains beside the old brass lamp." }],
    });

    const edited = await editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, []);
    const [, , input] = vi.mocked(callStructured).mock.calls[0] as unknown as [unknown, unknown, { mustItems: { id: string; text: string }[] }];

    expect(input.mustItems).toEqual(mustItemsOf(brief));
    expect(edited.paragraphs).toEqual(paragraphs);
    expect(edited.status).toBe("rejected");
  });

  it("reports an unknown must ID as a rejected editor response", async () => {
    const paragraphs = ["The lead keeps the sealed note. It is beside the old brass lamp.", "A door opens, and the lead waits beside the desk."];
    scripted.output = response({
      mustEvidence: [{ item: "not-a-brief-item", evidence: [{ paragraph: 1, quote: "The lead keeps the sealed note." }] }],
      edits: [{ action: "replace", paragraph: 1, text: "The lead keeps the sealed note. It stays by the lamp." }],
    });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("stable IDs"),
    });
  });

  it("requires a meaningful quote and matches must evidence with italic markers ignored", async () => {
    const paragraphs = ["The lead keeps the sealed *note* in one hand.", "A door opens, and the lead steps toward it."];
    scripted.output = response({
      mustEvidence: evidence(1, "The lead keeps the sealed note"),
      faults: [{ paragraph: 2, kind: "scene-join", why: "Clarify the movement." }],
      edits: [{ action: "replace", paragraph: 2, text: "A door opens, and the lead walks toward it." }],
    });
    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ status: "edited" });
    const [, activePrompt] = vi.mocked(callStructured).mock.calls[0] as unknown as [unknown, { schema: { safeParse: (value: unknown) => { success: boolean } } }];
    expect(activePrompt.schema.safeParse({
      faults: [],
      mustEvidence: [{ item: mustItemsOf(brief)[0].id, evidence: [{ paragraph: 1, quote: "********" }] }],
      edits: [],
    }).success).toBe(false);
  });

  it("keeps the original when the structured call fails", async () => {
    scripted.fail = true;
    const paragraphs = ["The lead keeps the sealed note.", "A door opens."];

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs, status: "rejected" });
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
