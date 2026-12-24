import { describe, expect, it } from "vitest";
import { makeBlindSet } from "@/eval/story-quality/blind";
import { measureContinuity, proseFromStoryMarkdown, type ContinuityFinding } from "@/eval/story-quality/continuity";

const finding = (earlierQuote: string, laterQuote: string): ContinuityFinding => ({
  kind: "where an object is or who holds it",
  earlierQuote,
  laterQuote,
});

describe("continuity counts", () => {
  it("drops findings whose quotes are not in the story and counts matching passages across passes", () => {
    const story = "Mara left the key in the blue box. Later, the key was in the drawer.";
    const valid = finding("Mara left the key in the blue box.", "Later, the key was in the drawer.");
    const measure = measureContinuity(story, [
      valid,
      finding("The sealed letter was on the desk.", "No one could find the letter."),
    ], [finding("left the key in the blue box.", "the key was in the drawer.")]);

    expect(measure).toMatchObject({ words: 15, passCounts: [1, 1], eitherCount: 1, bothCount: 1 });
  });

  it("reports the per-10,000-word rate from the number of words in the known story", () => {
    const prose = proseFromStoryMarkdown(`# Story A

## Chapter 1

One two three four

**Choices offered:**

- Choice wording is not prose

## Ending

The ending is not a contradiction quote.`);
    const measure = measureContinuity(prose, [
      finding("One two", "three four"),
    ], []);

    expect(measure).toMatchObject({ words: 11, eitherCount: 1, eitherPer10kWords: 909.09, bothCount: 0, bothPer10kWords: 0 });
    expect(prose).not.toContain("Choice wording");
    expect(prose).not.toContain("Chapter 1");
  });
});

describe("blind reading sets", () => {
  it("shuffles a page permutation and maps every page back only through the key", () => {
    const stories = [
      { run: "run-a", storyId: "story-a", text: "# Story A\n\n## Chapter 1\n\nOpening alpha.\n\n**Choices offered:**\n\n- Choose alpha **(taken)**\n\n## Chapter 2\n\nLater alpha." },
      { run: "run-b", storyId: "story-b", text: "# Story B\n\n## Chapter 1\n\nOpening beta.\n\n**Choices offered:**\n\n- Choose beta **(taken)**\n\n## Chapter 2\n\nLater beta." },
      { run: "run-c", storyId: "story-c", text: "# Story A\n\n## Chapter 1\n\nOpening gamma.\n\n**Choices offered:**\n\n- Choose gamma **(taken)**\n\n## Chapter 2\n\nLater gamma." },
    ];
    const set = makeBlindSet(stories, "review seed", true);

    expect(set.pages.map((page) => page.number)).toEqual([1, 2, 3]);
    expect(Object.values(set.key).sort((a, b) => a.run.localeCompare(b.run))).toEqual(
      stories.map(({ run, storyId }) => ({ run, storyId })).sort((a, b) => a.run.localeCompare(b.run)),
    );
    expect(makeBlindSet(stories, "review seed", true).pages).toEqual(set.pages);
    expect(set.pages.every((page) => !page.markdown.includes("Later"))).toBe(true);
    expect(set.pages.every((page) => page.markdown.includes("Choose "))).toBe(true);
    expect(set.pages.every((page) => !page.markdown.includes("(taken)"))).toBe(true);
    expect(set.pages.every((page) => !page.markdown.includes("run-") && !page.markdown.includes("story-"))).toBe(true);
    expect(set.pages.map((page) => {
      const source = set.key[String(page.number)];
      const story = stories.find((item) => item.run === source.run && item.storyId === source.storyId)!;
      return page.markdown.includes(story.text.match(/Opening (?:alpha|beta|gamma)\./)?.[0] ?? "missing");
    })).toEqual([true, true, true]);
    expect(set.scoresCsv.trim().split("\n")).toHaveLength(4);
  });
});
