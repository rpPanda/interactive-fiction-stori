import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getStory, SAMPLE_PATHS } from "@/lib/reading";
import { compile, passageEnds, type SampleStory } from "@/lib/story";
import { typeset } from "@/src/story/telling/typeset";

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
    expect(told.chapters[0].chosen?.told).toMatch(/Lestrade/);
    expect(told.chapters[2].last).toBe(true);
    expect(told.ending?.tone).toBe("dark");
    expect(spared.ending?.tone).toBe("hopeful");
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

describe("passages", () => {
  // Real chapters from the S1 prose bench: 28 to 100 paragraphs, many a single line of speech.
  const run = JSON.parse(readFileSync("eval/prose-bench/runs/2026-12-08-d0cbf169.json", "utf8")) as {
    outputs: { sceneId: string; text: string | null }[];
  };
  const chapters = run.outputs
    .filter((o) => o.text)
    .map((o) => typeset(o.text!).split(/\n\s*\n/).map((text, i) => ({ id: `${o.sceneId}-${i}`, text: text.trim() })))
    .map((ps) => ps.filter((p) => p.text));

  it("turns a real chapter into a reader's handful of reveals, each of whole paragraphs", () => {
    for (const ps of chapters) {
      const ends = passageEnds(ps, ps.length, ps.length, true);
      expect(ends.at(-1)).toBe(ps.length);
      expect(ends.length).toBeGreaterThanOrEqual(8);
      expect(ends.length).toBeLessThanOrEqual(30);
    }
  });

  it("holds its boundaries still while the rest of the chapter streams in", () => {
    const ps = chapters[0];
    const whole = passageEnds(ps, ps.length, ps.length, true);
    const half = passageEnds(ps, Math.floor(ps.length / 2), ps.length, false);
    expect(whole.slice(0, half.length)).toEqual(half);
  });
});

describe("sample stories", () => {
  for (const slug of Object.keys(SAMPLE_PATHS)) {
    const story = getStory(slug) as SampleStory;
    it(`${slug}: every way through reads to its full length and a whole ending, and every sample state is a real path`, () => {
      for (const made of paths(story)) {
        const view = compile(story, made);
        expect(view.ending, made.join(" > ")).not.toBeNull();
        expect(view.chapters.at(-1)?.last).toBe(true);
        expect(view.chapters, made.join(" > ")).toHaveLength(story.target);
        expect(view.ending!.epilogue.length).toBeGreaterThan(0);
      }
      const { turn, ...ends } = SAMPLE_PATHS[slug];
      expect(compile(story, turn).chapters).toHaveLength(turn.length + 1);
      for (const [tone, made] of Object.entries(ends)) expect(compile(story, made!).ending?.tone).toBe(tone);
    });
  }
});
