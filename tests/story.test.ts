import { describe, expect, it } from "vitest";
import { getStory, SAMPLE_PATHS } from "@/lib/reading";
import { compile, type SampleStory } from "@/lib/story";

const ledger = getStory("lamplighters-ledger") as SampleStory;

/** Every way through a story, as the lists of choices that reach an ending. */
function paths(story: SampleStory, id = story.start, made: string[] = []): string[][] {
  const c = story.chapters[id];
  if (!c.choices?.length) return [made];
  return c.choices.flatMap((x) => paths(story, x.next, [...made, x.id]));
}

describe("compile", () => {
  it("walks the reader's choices and sets the paragraphs those choices allow", () => {
    const told = compile(ledger, ["tell", "yard"]);
    const spared = compile(ledger, ["holmes", "yard"]);
    expect(told.chapters.map((c) => c.title)).toEqual(["The Unlit Street", "A Name in a Notebook", "Lestrade’s Desk"]);
    expect(told.chapters[0].chosen?.changed).toMatch(/Lestrade/);
    expect(told.chapters[2].last).toBe(true);
    expect(told.ending?.outcome).toBe("lost");
    expect(spared.ending?.outcome).toBe("won");
    expect(told.chapters[2].paragraphs.map((p) => p.id)).toContain("ly3");
    expect(spared.chapters[2].paragraphs.map((p) => p.id)).not.toContain("ly3");
  });

  it("stops at the first choice not on offer, and nothing after it shapes the story", () => {
    expect(compile(ledger, []).chapters).toHaveLength(1);
    expect(compile(ledger, ["nonsense"]).chapters).toHaveLength(1);
    expect(compile(ledger, []).ending).toBeNull();
    expect(compile(ledger, ["tell", "yard", "holmes"])).toEqual(compile(ledger, ["tell", "yard"]));
  });
});

describe("sample stories", () => {
  for (const slug of Object.keys(SAMPLE_PATHS)) {
    const story = getStory(slug) as SampleStory;
    it(`${slug}: every way through ends, and every sample state is a real path`, () => {
      for (const made of paths(story)) {
        const view = compile(story, made);
        expect(view.ending, made.join(" > ")).not.toBeNull();
        expect(view.chapters.at(-1)?.last).toBe(true);
      }
      const { turn, ...ends } = SAMPLE_PATHS[slug];
      expect(compile(story, turn).chapters).toHaveLength(turn.length + 1);
      for (const made of Object.values(ends)) expect(compile(story, made).ending).not.toBeNull();
    });
  }
});
