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

const mustId = mustItemsOf(brief)[0].id;
const carries = (quote: string) => [{ item: mustId, quote }];
const response = (over: object = {}) => ({ faults: [{ paragraph: 1, kind: "scene-join", why: "The transition repeats the room." }], carriers: [], edits: [], ...over });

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
      edits: [{ action: "replace", paragraph: 1, text: "The lead crossed the room and asked after the courier.", carries: [] }],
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
    expect(
      prompt.schema.safeParse({
        faults: [],
        carriers: [],
        edits: [{ action: "replace", paragraph: 2, text: "The lead keeps the sealed note.", carries: carries("The lead keeps the sealed note.") }],
      }).success,
    ).toBe(true);
    expect(prompt.schema.safeParse({ faults: [], carriers: [{ item: "not-a-brief-item", paragraphs: [99] }], edits: [] }).success).toBe(true);
    expect(
      prompt.schema.safeParse({
        faults: [],
        carriers: [],
        edits: [{ action: "delete", paragraph: 2, carries: [{ item: brief.must[0], quote: "The lead keeps the sealed note." }] }],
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

  it("drops an edit that changes a must paragraph alone, and keeps the good edit beside it", async () => {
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
      edits: [
        { action: "replace", paragraph: 2, text: "The lead keeps the sealed note. It remains beside the old brass lamp.", carries: carries("The lead keeps the sealed note.") },
        { action: "replace", paragraph: 3, text: "The door opens, and the lead steps into the hall.", carries: [] },
      ],
    });

    const edited = await editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, []);

    expect(edited).toMatchObject({
      paragraphs: [paragraphs[0], paragraphs[1], "The door opens, and the lead steps into the hall."],
      status: "edited",
      reason: "1 applied, 1 dropped: it targets a paragraph carrying a must item",
    });

    scripted.output = response({
      faults: [{ paragraph: 3, kind: "scene-join", why: "The ending needs a bridge." }],
      edits: [{ action: "bridge", paragraph: 3, text: "They crossed the threshold." }],
    });
    await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("bridge"),
    });
  });

  it("protects a must paragraph even when the editor lists no must quote for it", async () => {
    const paragraphs = [
      "The lead keeps the sealed note.",
      "The lead keeps the sealed note. It is beside the old brass lamp.",
      "A door opens, and the lead waits beside the desk.",
    ];
    scripted.output = response({
      faults: [{ paragraph: 2, kind: "unnoticed-contradiction", why: "The note's location conflicts with the story." }],
      edits: [{ action: "replace", paragraph: 2, text: "The lead keeps the sealed note. It remains beside the brass lamp.", carries: [] }],
    });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("must item"),
    });
  });

  it("keeps a paragraph the editor lists in paraphrase, unless the edit names its item and keeps the quote", async () => {
    const paragraphs = ["The lead has the sealed letter tucked inside a glove.", "A door opens, and the lead waits beside the desk."];
    scripted.output = response({
      faults: [{ paragraph: 1, kind: "scene-join", why: "The opening needs a clearer lead-in." }],
      carriers: [{ item: mustId, paragraphs: [1] }],
      edits: [{ action: "replace", paragraph: 1, text: "The lead waits with the letter tucked inside a glove, unread.", carries: [] }],
    });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("without naming it"),
    });

    scripted.output = response({
      faults: [{ paragraph: 1, kind: "scene-join", why: "The opening needs a clearer lead-in." }],
      carriers: [{ item: mustId, paragraphs: [1] }],
      edits: [{ action: "replace", paragraph: 1, text: "The lead waits with the sealed letter tucked inside a glove, unread.", carries: carries("the sealed letter tucked inside a glove") }],
    });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs: ["The lead waits with the sealed letter tucked inside a glove, unread.", paragraphs[1]],
      status: "edited",
    });
  });

  it("keeps the original if an edit would take the chapter below its word floor", async () => {
    const paragraphs = [
      "The lead keeps the sealed note in one hand.",
      "A redundant paragraph repeats the same detail.",
      "A door opens, and the lead steps toward it.",
    ];
    scripted.output = response({
      faults: [{ paragraph: 2, kind: "repeated-exposition", why: "The same detail was stated already." }],
      edits: [{ action: "delete", paragraph: 2, carries: [] }],
    });
    const short = { ...brief, wordRange: { min: 28, max: 40 }, must: ["The lead keeps the sealed note."] };

    await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("floor"),
    });
  });

  it("applies no edit when the accepted edits together would take the chapter below its word floor", async () => {
    const paragraphs = [
      "The lead keeps the sealed note in one hand.",
      "The door stayed shut now.",
      "The lamp stayed lit now.",
      "A door opens, and the lead steps toward it.",
    ];
    scripted.output = response({
      faults: [
        { paragraph: 2, kind: "repeated-exposition", why: "The door was stated already." },
        { paragraph: 3, kind: "repeated-exposition", why: "The lamp was stated already." },
      ],
      edits: [
        { action: "delete", paragraph: 2, carries: [] },
        { action: "delete", paragraph: 3, carries: [] },
      ],
    });
    const short = { ...brief, wordRange: { min: 26, max: 40 } };

    await expect(editChapter(null as unknown as Db, context(short), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("0 applied, 2 dropped"),
    });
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
      edits: [
        { action: "replace", paragraph: 1, text: "The lead keeps the sealed note. It remains beside the old brass lamp.", carries: carries("The lead keeps the sealed note.") },
      ],
    });

    const edited = await editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, []);
    const [, , input] = vi.mocked(callStructured).mock.calls[0] as unknown as [unknown, unknown, { mustItems: { id: string; text: string }[] }];

    expect(input.mustItems).toEqual(mustItemsOf(brief));
    expect(edited.paragraphs).toEqual(paragraphs);
    expect(edited.status).toBe("rejected");
  });

  it("drops an edit that names a must item outside the stable IDs", async () => {
    const paragraphs = ["The lead keeps the sealed note. It is beside the old brass lamp.", "A door opens, and the lead waits beside the desk."];
    scripted.output = response({
      faults: [{ paragraph: 2, kind: "scene-join", why: "The door line needs a clearer lead-in." }],
      edits: [
        { action: "replace", paragraph: 2, text: "A door opens, and the lead waits by the desk.", carries: [{ item: "not-a-brief-item", quote: "A door opens" }] },
      ],
    });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("stable IDs"),
    });
  });

  it("matches a must quote with italic markers ignored, and drops a quote too short to mean anything", async () => {
    const paragraphs = ["The lead keeps the sealed *note* in one hand.", "A door opens, and the lead steps toward it."];
    scripted.output = response({
      faults: [{ paragraph: 1, kind: "scene-join", why: "Clarify the movement." }],
      edits: [{ action: "replace", paragraph: 1, text: "The lead keeps the sealed note in one hand, by the window.", carries: carries("The lead keeps the sealed note") }],
    });
    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ status: "edited" });

    scripted.output = response({
      faults: [{ paragraph: 2, kind: "scene-join", why: "Clarify the movement." }],
      edits: [{ action: "replace", paragraph: 2, text: "A door opens, and the lead walks toward it.", carries: carries("********") }],
    });
    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("too short"),
    });
  });

  it("never deletes a paragraph that lists a must quote, or rewrites one without it", async () => {
    const paragraphs = ["The lead keeps the sealed note in one hand.", "A door opens, and the lead steps toward it."];
    const quote = "The lead keeps the sealed note";
    scripted.output = response({
      faults: [{ paragraph: 1, kind: "repeated-exposition", why: "The note is stated twice." }],
      edits: [{ action: "delete", paragraph: 1, carries: carries(quote) }],
    });
    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("deletes"),
    });

    scripted.output = response({
      faults: [{ paragraph: 1, kind: "repeated-exposition", why: "The note is stated twice." }],
      edits: [{ action: "replace", paragraph: 1, text: "The lead holds a lamp in one hand.", carries: carries(quote) }],
    });
    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({
      paragraphs,
      status: "rejected",
      reason: expect.stringContaining("dropped a must quote"),
    });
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
    scripted.output = response({
      edits: [action === "replace" ? { action, paragraph: 1, text, carries: [] } : { action, paragraph: 1, text }],
    });

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", paragraphs, [])).resolves.toMatchObject({ paragraphs });
  });

  it("propagates a build budget halt to the writer", async () => {
    scripted.halt = true;

    await expect(editChapter(null as unknown as Db, context(), "chapter/edit", ["The lead keeps the sealed note.", "A door opens."], [])).rejects.toBeInstanceOf(BuildHalt);
  });
});
