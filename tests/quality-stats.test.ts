import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { burrowsDelta, castLines, ceilingChapter, eachItem, inRepository, outOfBook, pageOf, readRun, scoreSpeakers, sharedRun, storyCast, verifyPassages, wordsOf, type MarksAnswer } from "@/eval/story-quality/stats";
import { BuildHalt } from "@/src/llm/budget";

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

describe("the run folder", () => {
  it("reads each page by its record's storyId, keeps the database id apart, and fails only a story whose page is missing", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "a1c-run-"));
    try {
      const record = { chaptersFinished: 1, words: 3, costUsd: 0, seconds: [1], failure: null };
      await writeFile(
        path.join(dir, "run.json"),
        JSON.stringify([
          { ...record, storyId: "bench-a", dbStoryId: "db-a", world: "world-1" },
          { ...record, storyId: "bench-b", dbStoryId: null, world: "world-1" },
          { ...record, storyId: "bench-c", dbStoryId: "db-c", world: "world-2" },
        ]),
      );
      await writeFile(path.join(dir, "bench-a.md"), "## Chapter 1\n\nA line.");
      await writeFile(path.join(dir, "bench-c.md"), "## Chapter 1\n\nAnother line.");
      const stories = await readRun(dir);
      expect(stories.map((s) => ({ id: s.storyId, db: s.dbStoryId, world: s.world, read: s.page !== null }))).toEqual([
        { id: "bench-a", db: "db-a", world: "world-1", read: true },
        { id: "bench-b", db: null, world: "world-1", read: false },
        { id: "bench-c", db: "db-c", world: "world-2", read: true },
      ]);
      expect(stories[1].readError).toContain("could not be read");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads a story's cast by the story row's id, the protagonist first with a name and description, and never for a record with no story row", async () => {
    const asked: string[] = [];
    const stateOf = async (id: string) => {
      asked.push(id);
      return {
        plan: { hero: { standing: "A clerk." }, cast: [{ name: "Ada", part: "the heir", sheet: "Proud.", speech: "Clipped." }] },
        settings: { protagonist: { name: "Mina", about: "Curious." } },
      };
    };
    expect(await storyCast("db-a", stateOf)).toEqual({
      cast: [
        { name: "Mina", description: "Curious. A clerk." },
        { name: "Ada", description: "the heir Proud. Speech: Clipped." },
      ],
    });
    expect(await storyCast(null, stateOf)).toEqual({ failed: "its record names no database story, so its cast is not known" });
    expect(asked).toEqual(["db-a"]);
  });

  it("is inside the repository when its real path is the root or under it, through a link too", async () => {
    const repo = path.resolve(import.meta.dirname, "..");
    const dir = await mkdtemp(path.join(os.tmpdir(), "a1c-place-"));
    try {
      await symlink(repo, path.join(dir, "to-root"));
      await symlink(path.join(repo, "eval"), path.join(dir, "to-eval"));
      await mkdir(path.join(dir, "run"));
      expect(await inRepository(repo, repo)).toBe(true);
      expect(await inRepository(path.join(dir, "to-root"), repo)).toBe(true);
      expect(await inRepository(path.join(dir, "to-eval"), repo)).toBe(true);
      expect(await inRepository(path.dirname(repo), repo)).toBe(false);
      expect(await inRepository(path.join(dir, "run"), repo)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the book's ceiling chapter", () => {
  const speech = Array.from({ length: 8 }, (_, i) => `\u201cLine ${i}, said Holmes to Watson.\u201d`);

  it("is the first unit with speech among two or more of the world's people, and none when no unit has it", () => {
    const units = [
      { key: "part-1#1", paragraphs: ["Narration only."] },
      { key: "part-2#1", paragraphs: speech },
    ];
    const people = [{ name: "Sherlock Holmes" }, { name: "John Watson" }, { name: "Irene Adler" }];
    expect(ceilingChapter(units, people)).toMatchObject({ unit: { key: "part-2#1" }, speech: 8, named: 2, cast: [{ name: "Sherlock Holmes" }, { name: "John Watson" }] });
    expect(ceilingChapter(units.slice(0, 1), people)).toEqual({ reason: expect.stringContaining("no unit of the book") });
  });

  it("gives the ceiling a cast of a story's size at most, the most-named first", () => {
    const surnames = ["Able", "Baker", "Carter", "Dyer", "Evans", "Frost", "Green", "Hunt", "Irwin", "Jones"];
    const people = surnames.map((s) => ({ name: `Pat ${s}` }));
    const units = [{ key: "part-1#1", paragraphs: [...speech, surnames.join(" and ")] }];
    expect(ceilingChapter(units, people)).toMatchObject({ named: 10, cast: people.slice(0, 8) });
  });
});

describe("the speaker test", () => {
  const cast = [
    { name: "Sherlock Holmes", description: "The detective: curt and exact." },
    { name: "John Watson", description: "His friend, a doctor: warm." },
  ];
  const listed = [
    { line: "Come at once.", speaker: "Holmes" },
    { line: "Who is it?", speaker: "a passer-by" },
    { line: "Coming.", speaker: "John Watson" },
  ];

  it("keeps the lines of the cast under the cast's name (Holmes is Sherlock Holmes) and counts the rest as other", () => {
    expect(castLines(listed, cast)).toEqual({
      lines: [
        { line: "Come at once.", speaker: "Sherlock Holmes" },
        { line: "Coming.", speaker: "John Watson" },
      ],
      other: 1,
    });
  });

  it("scores the second read over the cast's lines only, so a line left out as other is not in the share", () => {
    const keyed = castLines(listed, cast);
    expect(scoreSpeakers(keyed, cast, [{ number: 1, speaker: "Sherlock Holmes" }, { number: 2, speaker: "Holmes" }])).toEqual({ scored: 2, correct: 1, share: 50, other: 1 });
  });
});

describe("a run of stories", () => {
  it("lands a story whose work throws with its reason, and goes on to the next", async () => {
    const landed: [string, unknown][] = [];
    await eachItem(
      ["closed", "good"],
      (id) => id,
      async (id) => {
        if (id === "closed") throw new Error("this story was begun under the old rules and is closed");
        return { words: 3 };
      },
      (id, result) => {
        landed.push([id, result]);
      },
    );
    expect(landed).toEqual([
      ["closed", { failed: "this story was begun under the old rules and is closed" }],
      ["good", { words: 3 }],
    ]);
  });

  it("ends at a budget halt, after landing what was finished", async () => {
    const halt = new BuildHalt("cap", "the cap of $1.00 would be passed");
    const landed: string[] = [];
    await expect(
      eachItem(
        ["a", "b", "c"],
        (id) => id,
        async (id) => {
          if (id === "b") throw halt;
          return id;
        },
        (id) => {
          landed.push(id);
        },
      ),
    ).rejects.toBe(halt);
    expect(landed).toEqual(["a"]);
  });
});
