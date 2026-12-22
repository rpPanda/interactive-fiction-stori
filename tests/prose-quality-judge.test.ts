import { describe, expect, it } from "vitest";
import { checkCoverage, Judgement, judgePrompt, lettered, requireIndependent } from "@/eval/prose-quality/judge";
import { graderConfig } from "@/src/quality/cascade";

const criterion = { evidence: "The lamp goes out on the stairs.", score: 4 };
const mark = (letter: string, discovery: typeof criterion | null = criterion) => ({
  letter,
  stakes: criterion,
  padding: criterion,
  viewpoint: criterion,
  voices: criterion,
  discovery,
  bookVoice: criterion,
  verdict: "work" as const,
  note: "The stairs scene decides it.",
});

describe("the judgement", () => {
  it("scores the five criteria and the book voice per chapter, with a null discovery where a chapter lands none", () => {
    const answer = { marks: [mark("A"), mark("B", null)], ranking: ["A", "B"] };
    expect(Judgement.parse(answer)).toEqual(answer);
  });

  it("refuses a score outside 1 to 5, and a chapter missing a criterion", () => {
    expect(Judgement.safeParse({ marks: [{ ...mark("A"), padding: { ...criterion, score: 6 } }], ranking: ["A"] }).success).toBe(false);
    expect(Judgement.safeParse({ marks: [{ ...mark("A"), padding: undefined }], ranking: ["A"] }).success).toBe(false);
  });
});

describe("what the judge is shown", () => {
  const reference = ["A passage of the book."];

  it("is the same whichever story and chapter number a letter came from", () => {
    const entries = lettered(["Holmes reads the wire.", "Watson keeps the notes."], ["Lestrade calls at noon.", "Mrs Hudson pours the tea."], 7);
    const relabelled = entries.map((e) => ({ ...e, side: e.side === "old" ? ("new" as const) : ("old" as const), chapter: 9 }));
    const shown = judgePrompt.render({ world: "Holmes", reference, entries });
    expect(judgePrompt.render({ world: "Holmes", reference, entries: relabelled })).toBe(shown);
    for (const e of entries) expect(shown).toContain(`<chapter letter="${e.letter}">\n${e.text}\n</chapter>`);
  });

  it("letters every chapter of both stories once", () => {
    const entries = lettered(["one", "two", "three"], ["four", "five", "six"], 7);
    expect(entries.map((e) => e.letter).sort()).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(entries.filter((e) => e.side === "new").map((e) => e.text).sort()).toEqual(["five", "four", "six"]);
  });
});

describe("the runner's grader", () => {
  it("refuses a grader of the family that wrote the chapters, and takes one of the other family", () => {
    expect(() => requireIndependent(graderConfig({ QUALITY_GRADER: "openai/gpt-6.1-terra" }))).toThrow(/family that wrote the chapters/);
    expect(requireIndependent(graderConfig({ QUALITY_GRADER: "anthropic/claude-sonnet-5-5" }))).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5" });
  });
});

describe("a judge's answer covers the chapters it was sent", () => {
  const entries = lettered(["one", "two"], ["three"], 7);
  const answer: Judgement = { marks: entries.map((e) => mark(e.letter)), ranking: ["B", "A", "C"] };

  it("accepts marks and a ranking that each cover the letters sent once, in any order", () => {
    expect(checkCoverage(answer, entries)).toBe(answer);
  });

  it.each([
    ["a mark missing", { marks: answer.marks.slice(1) }, "marks: missing A"],
    ["a letter missing from the ranking", { ranking: ["B", "C"] }, "ranking: missing A"],
    ["a mark twice", { marks: [...answer.marks, mark("B")] }, "marks: duplicate B"],
    ["a letter twice in the ranking", { ranking: ["A", "B", "C", "C"] }, "ranking: duplicate C"],
    ["a mark for a letter not sent", { marks: [...answer.marks, mark("Z")] }, "marks: unknown Z"],
    ["a letter not sent in the ranking", { ranking: ["A", "B", "C", "Z"] }, "ranking: unknown Z"],
  ])("refuses %s", (_, change, problem) => {
    expect(() => checkCoverage({ ...answer, ...change }, entries)).toThrow(problem);
  });
});
