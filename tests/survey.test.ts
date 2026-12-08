import { describe, expect, it } from "vitest";
import { assembleSurvey } from "@/src/builder/survey/assemble";
import type { SurveyEntity, SurveyOutput } from "@/src/builder/survey/prompt";
import { buildWindows, type SurveyWindow } from "@/src/builder/survey/windows";

const window = (index: number, text: string): SurveyWindow => ({
  index,
  divisionAddresses: [`book/${index + 1}`],
  labels: [`Part ${index + 1}`],
  text,
  estimatedTokens: 0,
});
const entity = (e: Partial<SurveyEntity> & Pick<SurveyEntity, "name">): SurveyEntity => ({
  kind: "character",
  aliases: [],
  description: "",
  importance: "minor",
  ...e,
});
const output = (...entities: SurveyEntity[]): SurveyOutput => ({ notes: "", entities });

describe("assembleSurvey", () => {
  const windows = [
    window(0, "Captain Harrow, the old gentleman, met the Duke of Quell. Mrs. Pell, Agnes Pell, kept the ledger. A rocket went up. Lee shouted."),
    window(1, "Harrow sailed. The Duke of Quell wrote to Mary Pell, whom some called Mrs. Pell. The porter left. Near Lee, in Kent."),
    window(2, "The Yard sent a man. The Yard was busy."),
  ];
  const result = assembleSurvey(windows, [
    output(
      entity({ name: "Captain Harrow", aliases: ["Harrow", "the old gentleman"], importance: "major" }),
      entity({ name: "the Duke of Quell" }),
      entity({ name: "Agnes Pell", aliases: ["Mrs. Pell", "Agnes"] }),
      entity({ name: "the ledger", kind: "item", aliases: ["rocket", "the blue ledger"], importance: "major" }),
      entity({ name: "Lee", importance: "mentioned" }),
    ),
    output(
      entity({ name: "Harrow" }),
      entity({ name: "Duke of Quell" }),
      entity({ name: "Mary Pell", aliases: ["Mrs. Pell"] }),
      entity({ name: "the porter" }),
      entity({ name: "Lee", kind: "place" }),
    ),
    output(entity({ name: "the Yard", kind: "place" }), entity({ name: "the Yard", kind: "faction" }), entity({ name: "Yard", kind: "faction" })),
  ]);
  const names = result.entities.map((e) => `${e.kind}: ${e.name}`).sort();

  it("merges across windows on names, ignoring a leading article, and absorbs a surname-only entity", () => {
    expect(names).toContain("character: Captain Harrow");
    expect(names).not.toContain("character: Harrow");
    expect(result.entities.filter((e) => e.name.includes("Duke of Quell"))).toHaveLength(1);
  });

  it("never merges people whose given names differ, even when they share a titled form", () => {
    expect(names).toContain("character: Agnes Pell");
    expect(names).toContain("character: Mary Pell");
  });

  it("drops aliases missing from the text or made of one common word, and rejects unnamed minor entities", () => {
    expect(result.droppedAliases).toContainEqual(expect.objectContaining({ alias: "rocket", reason: "single common word" }));
    expect(result.droppedAliases).toContainEqual(expect.objectContaining({ alias: "the blue ledger", reason: "not in text" }));
    expect(result.droppedAliases).toContainEqual(
      expect.objectContaining({ alias: "the old gentleman", reason: "description, not a name" }),
    );
    expect(result.rejections).toContainEqual(expect.objectContaining({ name: "the porter", reason: "unnamed and not major" }));
    expect(names).toContain("item: the ledger");
  });

  it("keeps apart what one window listed separately, strips italics marks and drops possessive aliases", () => {
    const own = assembleSurvey(
      [window(0, "Toller and Mrs. Toller kept the gate. Toller\u2019s lamp went out near the _Gull_.")],
      [
        output(
          entity({ name: "Toller", aliases: ["Toller\u2019s"] }),
          entity({ name: "Mrs. Toller" }),
          entity({ name: "the _Gull_", kind: "item", importance: "major" }),
        ),
      ],
    );
    expect(own.entities.map((e) => e.name).sort()).toEqual(["Mrs. Toller", "Toller", "the Gull"]);
    expect(own.droppedAliases).toContainEqual(expect.objectContaining({ alias: "Toller\u2019s", reason: "possessive form" }));
  });

  it("never merges on a shared title and surname, and never takes a pronoun as a name", () => {
    const sisters = assembleSurvey(
      [window(0, "Jane, Miss Pell, smiled. I wrote it."), window(1, "Agnes, whom they called Miss Pell, laughed.")],
      [
        output(entity({ name: "Jane", aliases: ["Miss Pell"] }), entity({ name: "I", importance: "major" })),
        output(entity({ name: "Agnes", aliases: ["Miss Pell"] })),
      ],
    );
    expect(sisters.entities.map((e) => e.name).sort()).toEqual(["Agnes", "Jane"]);
    expect(sisters.droppedAliases).toContainEqual(expect.objectContaining({ alias: "I", reason: "pronoun" }));
  });

  it("settles two kinds for one name only when one window gave both", () => {
    expect(names.filter((n) => n.endsWith(": the Yard"))).toEqual(["faction: the Yard"]);
    expect(names).toEqual(expect.arrayContaining(["character: Lee", "place: Lee"]));
    expect(result.kindConflicts).toEqual([
      { name: "Lee", kinds: ["character", "place"], chosen: null },
      { name: "Yard", kinds: ["faction", "place"], chosen: "faction" },
    ]);
  });

  it("gives an entity the same ID whichever run produced it", () => {
    const again = assembleSurvey(windows, [null, null, output(entity({ name: "the Yard", kind: "faction" }))]);
    expect(again.entities[0].entityId).toBe(result.entities.find((e) => e.name === "the Yard")!.entityId);
  });
});

describe("buildWindows", () => {
  const divisions = [1, 2, 3].map((n) => ({ id: `d${n}`, parentId: null, level: 1, position: n, address: `b/${n}`, label: `Chapter ${n}` }));
  const blocks = [1, 2, 3].flatMap((n) =>
    Array.from({ length: 4 }, (_, i) => ({ divisionId: `d${n}`, position: n * 10 + i, kind: "paragraph", text: "x".repeat(400) })),
  );

  it("packs whole divisions up to the budget and splits an oversized one at paragraphs", () => {
    expect(buildWindows(divisions, blocks, 900).map((w) => w.divisionAddresses)).toEqual([["b/1", "b/2"], ["b/3"]]);
    const split = buildWindows(divisions.slice(0, 1), blocks, 250);
    expect(split.map((w) => w.labels)).toEqual([["Chapter 1 (part 1)"], ["Chapter 1 (part 2)"]]);
  });
});
