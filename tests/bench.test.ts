import { describe, expect, it } from "vitest";
import { Brief } from "@/src/story/brief";
import { CHARACTER_SHEETS, SCENES } from "@/eval/prose-bench/fixtures";
import { findStockPhrases } from "@/src/story/telling/stock-phrases";
import { typeset } from "@/src/story/telling/typeset";

describe("bench scenes", () => {
  it.each(SCENES.map((s) => [s.id, s] as const))("%s has a valid brief and a sheet for everyone on stage", (_, scene) => {
    expect(() => Brief.parse(scene.brief)).not.toThrow();
    for (const name of scene.brief.present) expect(CHARACTER_SHEETS[name], name).toBeTruthy();
  });
});

describe("typeset", () => {
  it("curls straight quotes and apostrophes the way curly-quoting writers already do", () => {
    expect(typeset(`"It's the clerks' copy," she said -- 'quite so.'`)).toBe("“It’s the clerks’ copy,” she said — ‘quite so.’");
    expect(typeset(`"I--" he began. She cried--"Go!" Give 'em time.`)).toBe("“I—” he began. She cried—“Go!” Give ’em time.");
    expect(typeset(`"It was taken by a -- "\n\n"...by whom?"`)).toBe("“It was taken by a — ”\n\n“…by whom?”");
  });
});

describe("findStockPhrases", () => {
  it("finds machine-fiction stock phrases and leaves period prose alone", () => {
    const hits = findStockPhrases("The silence stretched between them. It was a testament to her nerve, and a shiver ran down her spine.");
    expect(hits.map((h) => h.label)).toEqual(["a testament to", "a shiver ran down …", "the silence stretched"]);
    expect(findStockPhrases("He stepped swiftly forward, seized the poker, and bent it into a curve with his huge brown hands.")).toEqual([]);
  });
});
