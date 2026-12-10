// G6: the visual brief, checked by code before anything is drawn, and turned into draw requests. Pure: no database, no model.
import { describe, expect, it } from "vitest";
import { BRIEF_PIECES_MAX, briefRequests, checkVisualBrief, type BriefContext } from "@/src/art/brief";

const [lane, quay, mill] = ["a", "b", "c"].map((x) => `00000000-0000-4000-8000-00000000000${x.charCodeAt(0) - 96}`);
const cast = [
  { name: "Agnes Pell", part: "a typewriter girl at a City shipping office" },
  { name: "Captain Harrow", part: "a captain home from the sea" },
];
const ctx = (over: Partial<BriefContext> = {}): BriefContext => ({
  rating: "teens",
  kinds: ["place", "headpiece", "cameo", "map", "initial"],
  places: new Set([lane, quay]),
  cast,
  budget: { headpiece: { leftUsd: 1, ceilingUsd: 0.04 }, cameo: { leftUsd: 1, ceilingUsd: 0.04 }, map: { leftUsd: 0.5, ceilingUsd: 0.06 }, initial: { leftUsd: 0.5, ceilingUsd: 0.04 } },
  ...over,
});
const brief = (pieces: unknown[], over: Record<string, unknown> = {}) => ({ chapter: 2, rating: "teens", pieces, ...over });
const problems = (input: unknown, over?: Partial<BriefContext>) => checkVisualBrief(input, ctx(over)).problems;

describe("a visual brief", () => {
  it("passes when it asks for what the world's style draws, of what the world has, inside the rating and the caps", () => {
    const input = brief([
      { kind: "headpiece", place: lane, direction: { hour: "dusk", weather: "fog", mood: "tense" } },
      { kind: "cameo", character: "Agnes Pell" },
      { kind: "map", places: [lane, quay] },
      { kind: "initial", letter: "T" },
    ]);
    const out = checkVisualBrief(input, ctx());
    expect(out.problems).toEqual([]);
    expect(out.brief?.pieces).toHaveLength(BRIEF_PIECES_MAX);
    expect(checkVisualBrief(brief([], { chapter: undefined, part: 1 }), ctx()).problems).toEqual([]);
  });

  it("is for a part or a chapter, and carries nothing the schema does not name", () => {
    expect(problems(brief([], { chapter: undefined }))).toEqual(["the brief: a visual brief is for a part or a chapter"]);
    expect(problems(brief([{ kind: "headpiece", place: lane, caption: "The lane" }])).join(" ")).toMatch(/Unrecognized key/);
    expect(problems(brief([{ kind: "headpiece", place: "the lane" }])).join(" ")).toMatch(/pieces\.0\.place/);
    expect(problems(brief(Array.from({ length: BRIEF_PIECES_MAX + 1 }, () => ({ kind: "initial", letter: "A" }))))[0]).toMatch(/pieces/);
    expect(problems(brief([{ kind: "initial", letter: "ab" }]))[0]).toMatch(/one capital letter/);
    expect(problems(brief([{ kind: "frontispiece" }]))[0]).toMatch(/pieces\.0/);
    expect(problems("a picture of a lane")).not.toEqual([]);
  });

  it("holds the no-face rule: no piece may be asked for a face, a portrait, a likeness or an expression, in any field", () => {
    for (const ask of [
      { kind: "cameo", character: "Agnes Pell", description: "a smiling face" },
      { kind: "cameo", character: "Agnes Pell", direction: { mood: "tense", note: "show her expression" } },
      { kind: "headpiece", place: lane, direction: { weather: "a portrait of the caretaker's face" } },
      { kind: "cameo", character: "Agnes Pell", direction: { eyes: "wide" } },
    ]) {
      const found = problems(brief([ask]));
      expect(found.some((p) => p.startsWith("the no-face rule")), JSON.stringify(ask)).toBe(true);
      expect(checkVisualBrief(brief([ask]), ctx()).brief).toBeNull();
    }
    // A name is a name: a character called Smiley is not a request for a smile.
    expect(problems(brief([{ kind: "cameo", character: "Smiley" }]), { cast: [{ name: "Smiley", part: "a spy" }] })).toEqual([]);
  });

  it("holds the rating: not looser than the world's, and no mood the rating does not allow", () => {
    expect(problems(brief([], { rating: "adults" }))).toEqual(["the brief is written for the adults rating, which is looser than the world's teens"]);
    expect(problems(brief([], { rating: "everyone" }))).toEqual([]);
    expect(problems(brief([{ kind: "headpiece", place: lane, direction: { mood: "grim" } }]))).toEqual(["pieces.0: a grim picture does not suit a world rated teens"]);
    expect(problems(brief([{ kind: "headpiece", place: lane, direction: { mood: "grim" } }]), { rating: "adults" })).toEqual([]);
    expect(problems(brief([{ kind: "headpiece", place: lane, direction: { mood: "tense" } }], { rating: "everyone" }), { rating: "everyone" })).toEqual(["pieces.0: a tense picture does not suit a world rated everyone"]);
  });

  it("asks only for kinds the world's style draws, and for places and characters the world has", () => {
    expect(problems(brief([{ kind: "map" }, { kind: "initial", letter: "A" }]), { kinds: ["place", "initial"] })).toEqual(["pieces.0: the world's image style does not draw a map"]);
    expect(problems(brief([{ kind: "headpiece", place: mill }]))).toEqual(["pieces.0: the world has no such place"]);
    expect(problems(brief([{ kind: "map", places: [lane, mill] }]))).toEqual(["pieces.0: the world has no such place"]);
    expect(problems(brief([{ kind: "cameo", character: "Mr Nobody" }]))).toEqual(["pieces.0: Mr Nobody is not in the cast"]);
  });

  it("holds each kind's cap: a kind's pictures, at their ceilings, must fit what its cap leaves, and one kind's spend is not another's", () => {
    const initials = (n: number) => brief(Array.from({ length: n }, (_, i) => ({ kind: "initial", letter: "ABCD"[i] })));
    expect(problems(initials(3), { budget: { initial: { leftUsd: 0.12, ceilingUsd: 0.04 } } })).toEqual([]);
    expect(problems(initials(3), { budget: { initial: { leftUsd: 0.11, ceilingUsd: 0.04 } } })).toEqual(["initial: 3 would cost up to $0.12; the cap leaves $0.11"]);
    expect(problems(brief([{ kind: "initial", letter: "A" }, { kind: "headpiece", place: lane }]), { budget: { initial: { leftUsd: 0, ceilingUsd: 0.04 }, headpiece: { leftUsd: 1, ceilingUsd: 0.04 } } })).toEqual(["initial: 1 would cost up to $0.04; the cap leaves $0.00"]);
    expect(problems(initials(1), { budget: {} })).toEqual(["initial: no cap is known for it, so none is drawn"]);
  });

  it("becomes draw requests in the brief's order, a cameo told only the character's public part", () => {
    const checked = checkVisualBrief(
      brief([{ kind: "cameo", character: "Captain Harrow", direction: { hour: "night" } }, { kind: "headpiece", place: quay }, { kind: "map" }, { kind: "initial", letter: "N" }]),
      ctx(),
    ).brief!;
    expect(briefRequests(checked, cast)).toEqual([
      { kind: "cameo", character: { key: "Captain Harrow", about: "a captain home from the sea" }, direction: { hour: "night" } },
      { kind: "headpiece", placeId: quay, direction: undefined },
      { kind: "map", placeIds: undefined, direction: undefined },
      { kind: "initial", letter: "N" },
    ]);
  });
});
