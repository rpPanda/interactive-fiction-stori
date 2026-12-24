import { describe, expect, it } from "vitest";
import { burrowsDelta, outOfBook, pageOf, sharedRun, verifyPassages, wordsOf, type MarksAnswer } from "@/eval/story-quality/stats";

// No model or database: the numbers are counted on small fixed texts, and the model's answer is written by the test.

describe("the prose numbers against a book", () => {
  it("gives the longest run of words a text shares with a book, in order, whatever the case and punctuation", () => {
    const book = wordsOf("It was dark. The lamp burned low in the square.");
    expect(sharedRun(wordsOf("Then the Lamp burned low, and nothing else."), book)).toBe(4);
    expect(sharedRun(wordsOf("a dark, low lamp"), book)).toBe(1);
  });

  it("gives the share of a text's words the book never uses, and those words most used first", () => {
    const out = outOfBook(wordsOf("the dog sat on the mat, and the dog barked"), wordsOf("the cat sat on the mat"));
    expect(out.rate).toBe(40);
    expect(out.words).toEqual([
      { word: "dog", count: 2 },
      { word: "and", count: 1 },
      { word: "barked", count: 1 },
    ]);
  });

  it("puts a text at zero from the book that repeats it, and farther from one with other words", () => {
    const story = wordsOf("the cat sat on the mat and the cat slept by the fire");
    const delta = burrowsDelta(story, {
      repeats: wordsOf("the cat sat on the mat and the cat slept by the fire"),
      similar: wordsOf("the dog sat on the rug and the dog slept by the door"),
      other: wordsOf("markets rose and prices fell sharply in the city today"),
    });
    expect(delta.repeats).toBeCloseTo(0, 10);
    expect(delta.similar).toBeGreaterThan(0);
    expect(delta.similar).toBeLessThan(delta.other);
  });
});

describe("the machine-made reads", () => {
  it("keeps a passage only when its kind is one the owner named and its quote is in the story exactly", () => {
    const prose = "Mr. Holmes sat by the fire.\n\nThe room smelled of pipe smoke.";
    const answer: MarksAnswer = {
      passages: [
        { kind: "smell", quote: "The room smelled of pipe smoke.", why: "a stock sensory line" },
        { kind: "smell", quote: "The room smelled of cigars.", why: "not in the story" },
        { kind: "tidy", quote: "Mr. Holmes sat by the fire.", why: "a kind the owner did not name" },
      ],
    };
    expect(verifyPassages(answer, prose, ["smell"])).toEqual({
      passages: [{ kind: "smell", quote: "The room smelled of pipe smoke.", why: "a stock sensory line" }],
      dropped: 2,
    });
  });

  it("reads a stored page's chapters and ending, leaving out headings, choices and breaks", () => {
    const page = pageOf("# Story A\n\n## Chapter 1\n\nFirst paragraph.\n\n* * *\n\nSecond paragraph.\n\n**Choices offered:**\n\n- Go out\n- Stay\n\n## Ending\n\nThe end.");
    expect(page.chapters).toEqual([{ number: 1, paragraphs: ["First paragraph.", "Second paragraph."] }]);
    expect(page.ending).toEqual(["The end."]);
  });
});
