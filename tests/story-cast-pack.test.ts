import { describe, expect, it } from "vitest";
import { getPack } from "@/src/packs";
import { rolesOf, shortlist, type CastingCandidate, type CastingMaterial, type WorldBond } from "@/src/story/casting";

const person = (name: string, over: Partial<CastingCandidate> = {}): CastingCandidate => ({
  name,
  description: `${name} of the book`,
  mentions: 10,
  age: "adult",
  dead: false,
  summary: "",
  traits: "",
  wants: "",
  fears: "",
  speech: "",
  hasSecret: false,
  tensions: [],
  ...over,
});
const bond = (from: string, toward: string, standings: WorldBond["standings"]): WorldBond => ({ from, toward, standings, moment: `${from} and ${toward} met` });

/** A world of eleven people, with leads, a secret, a danger, a dead man and a minor, as the Holmes worlds have them. */
const WORLD: CastingMaterial = {
  candidates: [
    person("Lead One", { mentions: 400, wants: "to solve it", hasSecret: true }),
    person("Lead Two", { mentions: 300, wants: "to help" }),
    person("Lead Three", { mentions: 200, wants: "to keep house" }),
    person("Schemer", { mentions: 40, hasSecret: true, wants: "the inheritance", tensions: [{ nature: "grievance", stake: "a stolen will", with: ["Lead One"] }, { nature: "debt", stake: "money owed to a lender", with: ["Lender"] }] }),
    person("Lender", { mentions: 30, wants: "his money", tensions: [{ nature: "danger", stake: "he threatens ruin", with: ["Schemer"] }] }),
    person("Clerk", { mentions: 25, wants: "a place", tensions: [{ nature: "rivalry", stake: "the same post", with: ["Schemer"] }] }),
    person("Widow", { mentions: 12, wants: "quiet" }),
    person("Maid", { mentions: 8, age: "minor" }),
    person("Cabman", { mentions: 6 }),
    person("Ghost", { mentions: 90, dead: true, hasSecret: true, wants: "revenge" }),
    person("Porter", { mentions: 5 }),
  ],
  bonds: [
    bond("Lead One", "Schemer", [{ axis: "trust", word: "distrusts" }, { axis: "respect", word: "despises" }]),
    bond("Lender", "Schemer", [{ axis: "fear", word: "afraid" }]),
    bond("Schemer", "Lender", [{ axis: "trust", word: "doubts" }]),
    bond("Clerk", "Lead Two", [{ axis: "trust", word: "trusts" }, { axis: "respect", word: "admires" }]),
    bond("Widow", "Lead One", [{ axis: "affection", word: "fond" }]),
    bond("Cabman", "Clerk", [{ axis: "trust", word: "distrusts" }]),
  ],
};

const shown = (material: CastingMaterial, roles = rolesOf(getPack("genre", "mystery", 1)!)) =>
  shortlist(material, { roles }).roles.map((r) => ({ role: r.role.role, picks: r.picks.map((p) => `${p.candidate.name} ${p.score}: ${p.reasons.join(" | ")}`) }));

describe("role scoring from the pack", () => {
  it("reproduces the shortlist the hand-written scoring made for the mystery roles", () => {
    expect(shown(WORLD)).toMatchInlineSnapshot(`
      [
        {
          "picks": [
            "Schemer 9: party to a grievance with Lead One: a stolen will | the book gives them a secret | wants: the inheritance",
            "Clerk 4: party to a rivalry with Schemer: the same post | wants: a place | Cabman distrusts them",
            "Lender 2: wants: his money | Schemer doubts them",
          ],
          "role": "culprit",
        },
        {
          "picks": [
            "Schemer 5.5: party to a grievance with Lead One: a stolen will | Lead One distrusts them | wants: the inheritance",
            "Lender 4: Schemer doubts them | party to a danger with Schemer: he threatens ruin | wants: his money",
            "Clerk 4: Cabman distrusts them | party to a rivalry with Schemer: the same post | wants: a place",
          ],
          "role": "false-suspect",
        },
        {
          "picks": [
            "Lead Two 5: Clerk trusts them | Clerk admires them | one of the book's most named people (300 mentions)",
            "Lead One 3: one of the book's most named people (400 mentions) | Widow is fond of them",
            "Lead Three 1: one of the book's most named people (200 mentions)",
          ],
          "role": "ally",
        },
        {
          "picks": [
            "Schemer 3.5: Lender is afraid of them | doubts Lender",
            "Lender 2: party to a danger with Schemer: he threatens ruin",
            "Cabman 1.5: distrusts Clerk",
          ],
          "role": "pressure",
        },
        {
          "picks": [
            "Schemer 1.67: bound to 2 others in the book | named often enough to be known, not so often as to lead (40 mentions)",
            "Clerk 1.42: bound to 2 others in the book | named often enough to be known, not so often as to lead (25 mentions)",
            "Lead One 1: bound to 2 others in the book",
          ],
          "role": "witness",
        },
      ]
    `);
  });
});
