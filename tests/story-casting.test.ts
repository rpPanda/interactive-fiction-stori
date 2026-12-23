import { getPack } from "@/src/packs";
import { describe, expect, it } from "vitest";
import {
  adultOnlyProblem,
  ageOf,
  ageWithRecord,
  bondsAmong,
  bondsText,
  castable,
  castingText,
  deadOf,
  leadAgeOf,
  rolesOf,
  shortlist,
  type CastingCandidate,
  type CastingMaterial,
  type WorldBond,
} from "@/src/story/casting";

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

const MYSTERY_ROLES = rolesOf(getPack("genre", "mystery", 1)!);
const role = (name: string) => MYSTERY_ROLES.find((r) => r.role === name)!;

describe("ageOf", () => {
  it.each([
    ["about twenty; the book says she is not yet one-and-twenty", "unknown"],
    ["Unknown; a young lady still at school", "minor"],
    ["Fifteen", "minor"],
    ["middle-aged", "adult"],
    ["I am an adult.", "adult"],
    ["not yet sixteen", "minor"],
    ["a girl of twelve", "minor"],
    ["I am 23 years old.", "adult"],
    ["about 23", "adult"],
    ["over 18", "adult"],
    ["between 20 and 30", "adult"],
    ["I am 17", "minor"],
    ["under 18", "minor"],
    ["in my twenties", "unknown"],
    ["a man of fifty", "adult"],
    ["18", "adult"],
    ["I am 23 years old, the eldest of five", "adult"],
    ["Age 23, with two siblings", "adult"],
    ["about 23 years old", "adult"],
    ["about age 23", "adult"],
    ["between 22 and 24 years old", "adult"],
    ["I am 23 or older", "adult"],
    ["I am 23 years old or so", "adult"],
    ["I am 23, maybe", "unknown"],
    ["I am 23, but the record says I am 24", "unknown"],
    ["I am 18, but was 16 last year", "minor"],
    ["not yet nineteen", "unknown"],
    ["about fifty", "adult"],
    ["around forty", "adult"],
    ["nearly forty", "adult"],
    ["over thirty", "adult"],
    ["at least eighteen", "adult"],
    ["18 or older", "adult"],
    ["18 years old or older", "adult"],
    ["eighteen and over", "adult"],
    ["25 or so", "adult"],
    ["25 or thereabouts", "adult"],
    ["twenty-five or older", "adult"],
    ["18+", "adult"],
    ["about 18", "unknown"],
    ["18 years old or so", "unknown"],
    ["nearly eighteen", "minor"],
    ["under 25", "unknown"],
    ["under twenty-one", "unknown"],
    ["18 or under", "unknown"],
    ["younger than thirty", "unknown"],
    ["my sister is 22; I am 16", "minor"],
    ["believed to be thirty", "unknown"],
    ["between 17 and 25", "unknown"],
    ["between 18 and 25", "adult"],
    ["elderly widow", "adult"],
    ["Unknown", "unknown"],
    ["", "unknown"],
    ["tall and thin", "unknown"],
  ] as const)("reads %j as %s", (text, age) => expect(ageOf(text)).toBe(age));

  it("treats a missing line as unknown", () => expect(ageOf(null)).toBe("unknown"));
});

describe("adult-only age checks", () => {
  it.each([
    ["adult", null],
    ["minor", 'the lead is a minor, so cannot lead a romance: only an adult may'],
    ["unknown", 'the lead is of unknown age, so cannot lead a romance: only an adult may'],
  ] as const)("requires adulthood for %s", (age, problem) => {
    expect(adultOnlyProblem("the lead", age, "lead a romance")).toBe(problem);
  });

  it("accepts age eighteen, but an age supplied only by a premise cannot establish adulthood", () => {
    expect(leadAgeOf("At eighteen")).toBe("adult");
    expect(leadAgeOf("", "The premise says the protagonist is eighteen.")).toBe("unknown");
  });

  it("uses the world record when it fills a missing age, but preserves non-adult evidence", () => {
    expect(ageWithRecord("unknown", "adult")).toBe("adult");
    expect(ageWithRecord("adult", "unknown")).toBe("unknown");
    expect(ageWithRecord("minor", "adult")).toBe("minor");
  });

  it("does not let a premise-injected minor age override an adult reader input", () => {
    expect(leadAgeOf("At twenty-four, a solicitor.", "The protagonist is sixteen.")).toBe("minor");
  });
});

describe("deadOf", () => {
  it("reads plain statements of death", () => {
    for (const text of ["Dead; killed at the Reichenbach", "died years ago", "the late Mr. Darcy", "murdered in the first chapter"]) {
      expect(deadOf(text)).toBe(true);
    }
  });
  it("leaves the living alone", () => {
    for (const text of ["Alive and well", "believed dead, but alive", "nearly killed in the fall", "steward to the late Mr. Darcy's estate"]) {
      expect(deadOf(text)).toBe(false);
    }
  });
});

describe("castable", () => {
  const romantic = { role: "lead", romantic: true, weights: {} };
  it("never casts the dead", () => expect(castable(person("Ghost", { dead: true }), role("witness"))).toBe(false));
  it("keeps minors and unknown ages out of a romantic role only", () => {
    expect(castable(person("Girl", { age: "minor" }), romantic)).toBe(false);
    expect(castable(person("Who", { age: "unknown" }), romantic)).toBe(false);
    expect(castable(person("Adult"), romantic)).toBe(true);
    expect(castable(person("Girl", { age: "minor" }), role("ally"))).toBe(true);
  });
});

describe("shortlist", () => {
  const material: CastingMaterial = {
    candidates: [
      person("Hero", { mentions: 100, wants: "to clear his name" }),
      person("Schemer", { mentions: 20, hasSecret: true, wants: "the inheritance", tensions: [{ nature: "grievance", stake: "a stolen will", with: ["Hero"] }] }),
      person("Bystander", { mentions: 5 }),
      person("Ghost", { mentions: 60, dead: true, hasSecret: true, wants: "revenge" }),
    ],
    bonds: [bond("Hero", "Schemer", [{ axis: "trust", word: "distrusts" }]), bond("Bystander", "Hero", [{ axis: "trust", word: "trusts" }])],
  };

  it("ranks by the weighted signals, gives reasons from the data, and never picks the dead", () => {
    const list = shortlist(material, { roles: [role("culprit"), role("ally")] });
    const culprit = list.roles[0].picks;
    expect(culprit[0].candidate.name).toBe("Schemer");
    expect(culprit[0].reasons.length).toBeGreaterThan(0);
    expect(culprit[0].reasons.length).toBeLessThanOrEqual(3);
    expect(culprit[0].reasons.join(" ")).toContain("grievance with Hero");
    expect(list.roles.flatMap((r) => r.picks).some((p) => p.candidate.name === "Ghost")).toBe(false);
    expect(list.roles[1].picks[0].candidate.name).toBe("Hero");
    expect(list.excluded).toEqual([{ name: "Ghost", why: "dead" }]);
  });

  it("spares the world's leads from the culprit, false-suspect and pressure roles", () => {
    const leads: CastingMaterial = { candidates: [person("Lead", { mentions: 500, hasSecret: true, wants: "x" }), person("Second", { mentions: 400 }), person("Third", { mentions: 300 }), person("Minor", { mentions: 5, hasSecret: true, wants: "y" }), ...Array.from({ length: 6 }, (_, i) => person(`Extra${i}`, { mentions: 3 }))], bonds: [] };
    expect(shortlist(leads, { roles: [role("culprit")] }).roles[0].picks.map((p) => p.candidate.name)).toEqual(["Minor"]);
  });

  it("keeps the number of picks to the size", () => {
    expect(shortlist(material, { roles: [role("culprit")], size: 1 }).roles[0].picks).toHaveLength(1);
  });
});

describe("bondsAmong", () => {
  const bonds = [bond("A", "B", [{ axis: "trust", word: "trusts" }]), bond("B", "A", [{ axis: "fear", word: "afraid" }]), bond("A", "C", [{ axis: "trust", word: "doubts" }])];
  it("keeps bonds with both ends in the names, in both directions", () => {
    expect(bondsAmong({ bonds }, ["A", "B"]).map((b) => `${b.from}>${b.toward}`)).toEqual(["A>B", "B>A"]);
  });
});

describe("castingText", () => {
  it("lists the excluded in one line each, and escapes tags", () => {
    const material: CastingMaterial = {
      candidates: [
        person("Keeper", { hasSecret: true, wants: "to hide <b>it</b>", description: "a quiet keeper" }),
        person("Ghost", { dead: true }),
        person("Girl", { age: "minor" }),
      ],
      bonds: [],
    };
    const text = castingText(shortlist(material, { roles: [...MYSTERY_ROLES, { role: "lead", romantic: true, weights: { prominence: 1 } }] }));
    expect(text).not.toMatch(/<b>/);
    expect(text).toContain("Ghost: dead");
    expect(text).toMatch(/Girl: a minor, so not for the romantic role lead/);
  });

  it("fits 6 KB for forty long-winded characters", () => {
    const long = "x".repeat(400);
    const candidates = Array.from({ length: 40 }, (_, i) =>
      person(`Person ${i}`, { mentions: 100 - i, description: long, traits: long, speech: long, wants: long, hasSecret: true, tensions: [{ nature: "danger", stake: long, with: ["Person 0"] }] }),
    );
    const bonds = candidates.slice(1).map((c) => bond(c.name, "Person 0", [{ axis: "trust", word: "distrusts" }, { axis: "fear", word: "afraid" }]));
    const text = castingText(shortlist({ candidates, bonds }, { roles: MYSTERY_ROLES }));
    expect(Buffer.byteLength(text)).toBeLessThan(6 * 1024);
    expect(bondsText(bonds.slice(0, 1))).toContain("Person 1 toward Person 0");
  });
});
