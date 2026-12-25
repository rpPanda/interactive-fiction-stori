import { describe, expect, it } from "vitest";
import { makeBlindSet } from "@/eval/story-quality/blind";
import {
  confirmedFindings,
  measureContinuity,
  pooledFindings,
  proseFromStoryMarkdown,
  runContinuityPasses,
  type ContinuityFinding,
  type ContinuityPass,
} from "@/eval/story-quality/continuity";

const finding = (earlierQuote: string, laterQuote: string): ContinuityFinding => ({
  kind: "where an object is or who holds it",
  earlierQuote,
  laterQuote,
});

const completePass = (pass: 1 | 2, findings: ContinuityFinding[]): ContinuityPass => ({
  pass,
  status: "complete",
  findings,
});

describe("continuity counts", () => {
  it("drops findings whose quotes are not in the story and counts matching passages across passes", () => {
    const story = "Mara left the key in the blue box. Later, the key was in the drawer.";
    const valid = finding("Mara left the key in the blue box.", "Later, the key was in the drawer.");
    const measure = measureContinuity(story, [
      completePass(1, [valid, finding("The sealed letter was on the desk.", "No one could find the letter.")]),
      completePass(2, [finding("left the key in the blue box.", "the key was in the drawer.")]),
    ]);

    expect(measure).toMatchObject({
      words: 15,
      passes: [
        {
          pass: 1,
          status: "complete",
          found: 2,
          kept: 1,
          dropped: 1,
          droppedFindings: [{ earlierQuote: "The sealed letter was on the desk." }],
        },
        { pass: 2, status: "complete", found: 1, kept: 1, dropped: 0 },
      ],
      eitherCount: 1,
      bothCount: 1,
    });

    const repeated = measureContinuity(
      "The key was in the blue box. Later, the key was in the drawer.",
      [
        completePass(1, [finding("the key was in the drawer.", "The key was in the blue box.")]),
        completePass(2, [finding("The key was in the blue box.", "the key was in the drawer.")]),
      ],
    );
    expect(repeated).toMatchObject({ eitherCount: 1, bothCount: 1 });

    const typography = measureContinuity(
      'Mara said “I’ll keep—this key.”\nLater, Mara said "I\'ll keep-this key."',
      [
        completePass(1, [finding("“I’ll keep—this key.”", '"I’ll keep—this key."')]),
        completePass(2, [finding('"I\'ll keep-this key."', "I'll keep-this\n key.")]),
      ],
    );
    expect(typography).toMatchObject({
      passes: [
        { kept: 1, dropped: 0 },
        { kept: 1, dropped: 0 },
      ],
      bothCount: 1,
    });
  });

  it("reports the per-10,000-word rate and retains pass one when pass two fails", async () => {
    const prose = proseFromStoryMarkdown(`# Story A

## Chapter 1

One two three four

**Choices offered:**

- Choice wording is not prose

## Ending

The ending is not a contradiction quote.`);
    const firstFinding = finding("One two", "three four");
    const measure = measureContinuity(prose, [
      completePass(1, [firstFinding]),
      completePass(2, []),
    ]);

    expect(measure).toMatchObject({ words: 11, eitherCount: 1, eitherPer10kWords: 909.09, bothCount: 0, bothPer10kWords: 0 });
    expect(prose).not.toContain("Choice wording");
    expect(prose).not.toContain("Chapter 1");

    const passes = await runContinuityPasses(async (pass) => {
      if (pass === 2) throw new Error("second pass unavailable");
      return [firstFinding];
    });
    const failed = measureContinuity(prose, passes);
    expect(failed).toMatchObject({
      passes: [
        { pass: 1, status: "complete", found: 1, kept: 1, findings: [firstFinding] },
        { pass: 2, status: "failed", reason: "second pass unavailable" },
      ],
      eitherCount: null,
      bothCount: null,
      eitherPer10kWords: null,
      bothPer10kWords: null,
    });
  });
});

describe("contradictions read again", () => {
  it("pools the findings of several counts, and counts those most readings confirm, a repeat once", () => {
    const story = "The key was in the blue box. Later, the key was in the drawer. Mara had two sisters. Her only sister wrote.";
    const key = finding("The key was in the blue box.", "the key was in the drawer.");
    const sister = finding("Mara had two sisters.", "Her only sister wrote.");
    const mixed = finding("The key was in the blue box.", "Her only sister wrote.");
    const findings = pooledFindings(story, [key, sister, finding("was in the blue box.", "the key was in the drawer."), finding("Never said.", "Nor this."), mixed]);
    expect(findings).toEqual([key, sister, mixed]);

    const verdict = (n: number, contradiction: boolean, sameAs: number | null = null) => ({ finding: n, reasoning: "Read.", contradiction, sameAs });
    // The first is confirmed by two of three, the second by one (a reading that skips it does not confirm it), the third repeats the first.
    const readings = [[verdict(1, true), verdict(2, true), verdict(3, true, 1)], [verdict(1, true), verdict(3, true, 1)], [verdict(1, false), verdict(2, false), verdict(3, true)]];
    expect(confirmedFindings(findings, readings)).toEqual([key]);
    // A repeat of a finding that does not stand is counted itself.
    expect(confirmedFindings(findings, readings.map((r) => r.map((v) => (v.finding === 1 ? { ...v, contradiction: false } : v))))).toEqual([mixed]);
  });
});

describe("blind reading sets", () => {
  it("keeps matching stories paired, saves the seed, and supports chapter and whole-story pages", () => {
    const stories = [
      { run: "run-a", storyId: "shared", text: "# Story A\n\n## Chapter 1\n\nOpening alpha.\n\n**Choices offered:**\n\n- Choose alpha **(taken)**\n\n## Chapter 2\n\nLater alpha.\n\n## Ending\n\nThe alpha ending." },
      { run: "run-b", storyId: "shared", text: "# Story B\n\n## Chapter 1\n\nOpening beta.\n\n**Choices offered:**\n\n- Choose beta **(taken)**\n\n## Chapter 2\n\nLater beta.\n\n## Ending\n\nThe beta ending." },
      { run: "run-a", storyId: "only-a", text: "# Story A\n\n## Chapter 1\n\nOpening alone." },
      { run: "run-b", storyId: "only-b", text: "# Story B\n\n## Chapter 1\n\nOpening alone." },
    ];
    const set = makeBlindSet(stories, "review seed", { chapterLimit: 1, runs: ["run-a", "run-b"] });

    expect(set.pages.map((page) => page.number)).toEqual([1, 2]);
    expect(Object.values(set.key.pages).map(({ run, storyId }) => `${run}/${storyId}`).sort()).toEqual([
      "run-a/shared",
      "run-b/shared",
    ]);
    expect(set.pages.every((page) => page.pair === 1)).toBe(true);
    expect(set.key.seed).toBe("review seed");
    expect(set.key.omitted).toEqual([
      { storyId: "only-a", missingRuns: ["run-b"] },
      { storyId: "only-b", missingRuns: ["run-a"] },
    ]);
    expect(makeBlindSet(stories, "review seed", { chapterLimit: 1, runs: ["run-a", "run-b"] }).pages).toEqual(set.pages);
    expect(set.pages.every((page) => !page.markdown.includes("Later"))).toBe(true);
    expect(set.pages.every((page) => page.markdown.includes("Choose "))).toBe(true);
    expect(set.pages.every((page) => !page.markdown.includes("(taken)"))).toBe(true);
    expect(set.pages.every((page) => !page.markdown.includes("run-") && !page.markdown.includes("story-"))).toBe(true);
    expect(set.scoresCsv.trim().split("\n")).toHaveLength(3);
    expect(set.howToScore).toContain("Pages with the same pair number are the same story");
    expect(set.howToScore).toContain("each page is an excerpt of the first N chapters");

    const wholeStory = makeBlindSet(stories.slice(0, 2), "review seed", { runs: ["run-a", "run-b"] });
    expect(wholeStory.pages.every((page) => page.markdown.includes("## Chapter 2") && page.markdown.includes("## Ending"))).toBe(true);
  });
});
