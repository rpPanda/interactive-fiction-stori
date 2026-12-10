import { describe, expect, it } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { getPack } from "@/src/packs";
import { castProblems, type CastRules } from "@/src/story/book";
import { castPolicyOf, DEFAULT_CAST, isCustomCast, type CastSettings } from "@/src/story/cast-policy";
import { castingText, choicesText, entryText, rolesOf, shortlist, type CastingCandidate, type CastingMaterial, type EntryPoint, type RoleSpec } from "@/src/story/casting";
import { determinantProblems, investmentsOf } from "@/src/story/determinant";
import { castingSection, forCastChoices, plannerPrompt, repairPrompt } from "@/src/story/planner";
import { genericPrompts, packFor } from "@/src/story/planner-generic";
import { spinePrompt } from "@/src/story/planner-long";
import { StoryPlan } from "@/src/story/plan";
import { Settings } from "@/src/story/state";

const person = (name: string, id: string, mentions: number, over: Partial<CastingCandidate> = {}): CastingCandidate => ({
  id,
  name,
  description: "",
  mentions,
  age: "adult",
  dead: false,
  summary: `${name}, as the book has them`,
  traits: "",
  wants: "to be left alone",
  fears: "",
  speech: "",
  hasSecret: false,
  tensions: [],
  ...over,
});

/** The Holmes world as casting sees it: three leads, and enough others for there to be leads at all. */
const WORLD: CastingMaterial = {
  candidates: [
    person("Sherlock Holmes", "holmes", 500),
    person("Dr. Watson", "watson", 400),
    person("Mrs. Hudson", "hudson", 300),
    person("Dr. Grimesby Roylott", "roylott", 60, { hasSecret: true, tensions: [{ nature: "grievance", stake: "a stepdaughter's money", with: ["Helen Stoner"] }] }),
    person("Helen Stoner", "stoner", 50),
    person("Mr. Pike", "pike", 40),
    person("Inspector Gregson", "gregson", 30),
    person("Mr. Tobias Crane", "crane", 20, { dead: true }),
    person("The Page", "page", 10),
    person("Wiggins", "wiggins", 8),
  ],
  bonds: [],
};
const PACK = getPack("genre", "mystery", 1)!;
const ROLES = rolesOf(PACK);
const rules = (policy: CastSettings = DEFAULT_CAST, extra: Partial<CastRules> = {}): CastRules => ({ roles: ROLES, policy, ...extra });
const plan = () => StoryPlan.parse(structuredClone(PLAN));
const asPlan = (edit: (p: StoryPlan) => void) => {
  const p = plan();
  edit(p);
  return p;
};
const cast = (p: StoryPlan, key: string) => p.cast.find((c) => c.key === key)!;
const policy = (presence: CastSettings["presence"], by: CastSettings["default"] = "leads-present"): CastSettings => ({ default: by, presence });

describe("cast settings", () => {
  it("leave stories begun before them alone, and know a custom cast when they see one", () => {
    const old = { protagonist: { name: "Hester", about: "" }, tone: "tense", person: "third" };
    expect(Settings.parse(old)).toEqual(old);
    expect(Settings.parse({ ...old, cast: policy({ holmes: "featured" }, "leads-central"), seat: null }).cast?.presence.holmes).toBe("featured");
    expect(Settings.safeParse({ ...old, cast: { default: "leads-present", presence: { holmes: "famous" } } }).success).toBe(false);
    expect(Settings.safeParse({ ...old, cast: { default: "everyone", presence: {} } }).success).toBe(false);
    expect(castPolicyOf(Settings.parse(old))).toEqual(DEFAULT_CAST);
    expect(isCustomCast(Settings.parse(old))).toBe(false);
    expect(isCustomCast({ cast: DEFAULT_CAST, seat: null })).toBe(false);
    expect(isCustomCast({ cast: policy({}, "leads-absent") })).toBe(true);
    expect(isCustomCast({ cast: policy({ holmes: "cameo" }) })).toBe(true);
    expect(isCustomCast({ seat: "seat-1" })).toBe(true);
  });
});

describe("castProblems with the reader's cast", () => {
  it("holds a plan that follows the default policy, and checks nothing more without rules", () => {
    expect(castProblems(plan(), WORLD, rules())).toEqual([]);
    expect(castProblems(asPlan((p) => (cast(p, "holmes").role = "culprit")), WORLD)).toEqual([]);
  });

  it("keeps the world's leads out of the roles the pack spares them from, unless the reader put them at the centre", () => {
    const against = asPlan((p) => {
      cast(p, "holmes").role = "culprit";
      cast(p, "watson").role = "false-suspect";
    });
    const problems = castProblems(against, WORLD, rules());
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/Sherlock Holmes.*leading characters.*culprit/);
    // At the centre they are featured, so the third lead must be cast too; the roles are no longer spared them.
    expect(castProblems(against, WORLD, rules(policy({}, "leads-central")))).toEqual([expect.stringMatching(/Mrs\. Hudson.*featured/)]);
    // Someone who is not a lead may take the role.
    expect(castProblems(asPlan((p) => ((cast(p, "roylott").role = "culprit"))), WORLD, rules())).toEqual([]);
  });

  it("never casts, and never names in a chapter or a choice, someone the reader kept absent", () => {
    expect(castProblems(plan(), WORLD, rules(policy({ watson: "absent" })))[0]).toBe(`"Dr. Watson" is absent from this book at the reader's wish and may not be cast`);

    const without = (edit?: (p: StoryPlan) => void) =>
      asPlan((p) => {
        p.cast = p.cast.filter((c) => c.key !== "watson");
        p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
        edit?.(p);
      });
    const absent = rules(policy({ watson: "absent" }));
    // The settlement plan names Dr. Watson nowhere but in its cast; once he is not cast it holds.
    expect(castProblems(without((p) => p.cast.forEach((c) => (c.sheet = c.sheet.replace(/Watson/g, "the doctor")))), WORLD, absent).filter((x) => x.includes("Watson"))).toEqual([]);
    expect(castProblems(without((p) => p.acts[1].beats.push("Watson waits outside in the cab.")), WORLD, absent).join("\n")).toMatch(/Dr\. Watson.*named in chapter 2/);
    expect(castProblems(without((p) => (p.actions[0].label = "Ask Dr. Watson what he saw")), WORLD, absent).join("\n")).toMatch(/named in the choice/);
    // The lead's surname alone names no one else: Mrs. Hudson and a Mr. Hudson would share it, so only the full name counts there.
    const twins: CastingMaterial = { ...WORLD, candidates: [...WORLD.candidates, person("Mr. Hudson", "hudson2", 5)] };
    expect(castProblems(without((p) => p.acts[1].beats.push("Hudson waits outside.")), twins, rules(policy({ hudson: "absent" }))).join("\n")).not.toMatch(/named in/);
  });

  it("keeps the leads absent when the default says so, but lets the reader bring one back", () => {
    expect(castProblems(plan(), WORLD, rules(policy({}, "leads-absent"))).join("\n")).toMatch(/Sherlock Holmes.*absent.*may not be cast/);
    const holmesBack = castProblems(
      asPlan((p) => {
        p.cast = p.cast.filter((c) => c.key !== "watson");
        p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
        p.cast.forEach((c) => (c.sheet = c.sheet.replace(/Watson/g, "the doctor")));
      }),
      WORLD,
      rules(policy({ holmes: "featured" }, "leads-absent")),
    );
    expect(holmesBack.filter((x) => x.includes("Holmes"))).toEqual([]);
  });

  it("asks a featured person to be cast and on stage in at least half the chapters", () => {
    const featured = rules(policy({ holmes: "featured" }));
    expect(castProblems(plan(), WORLD, featured)).toEqual([]);
    const brief = asPlan((p) => (p.acts[2].present = p.acts[2].present.filter((k) => k !== "holmes")));
    expect(castProblems(brief, WORLD, featured)).toEqual([expect.stringMatching(/Sherlock Holmes.*featured.*at least 2 of the 3 chapters/)]);
    const missing = asPlan((p) => {
      p.cast = p.cast.filter((c) => c.key !== "holmes");
      p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "holmes")));
    });
    expect(castProblems(missing, WORLD, featured)).toEqual([expect.stringMatching(/Sherlock Holmes.*featured.*cast them/)]);
    // Someone dead cannot be featured: the book's rule comes first.
    expect(castProblems(plan(), WORLD, rules(policy({ crane: "featured" })))).toEqual([]);
    // The leads at the centre are featured.
    expect(castProblems(brief, WORLD, rules(policy({}, "leads-central"))).join("\n")).toMatch(/Sherlock Holmes.*featured/);
  });

  it("keeps a cameo to one chapter and the background out of the parts the plot turns on", () => {
    expect(castProblems(plan(), WORLD, rules(policy({ holmes: "cameo" })))).toEqual([expect.stringMatching(/Sherlock Holmes.*cameo.*at most one chapter, not 2/)]);
    const once = asPlan((p) => (p.acts[2].present = p.acts[2].present.filter((k) => k !== "holmes")));
    expect(castProblems(once, WORLD, rules(policy({ holmes: "cameo" })))).toEqual([]);
    const behind = asPlan((p) => (cast(p, "roylott").role = "culprit"));
    expect(castProblems(behind, WORLD, rules(policy({ roylott: "background" })))).toEqual([expect.stringMatching(/Dr\. Grimesby Roylott.*background.*culprit role/)]);
    expect(castProblems(asPlan((p) => (cast(p, "roylott").role = "witness")), WORLD, rules(policy({ roylott: "background" })))).toEqual([]);
  });

  it("holds a role to the pack's own rules: invented-only roles, and conditions over the signals", () => {
    const strict: RoleSpec[] = [
      { role: "stranger", romantic: false, weights: { prominence: 1 }, canon: false },
      { role: "plain", romantic: false, weights: { prominence: 1 }, conditions: { required: [{ signal: "hasSecret", atLeast: 1 }], forbidden: [{ signal: "prominence", atLeast: 0.5 }] } },
    ];
    const hold = { roles: strict, policy: DEFAULT_CAST };
    expect(castProblems(asPlan((p) => (cast(p, "roylott").role = "stranger")), WORLD, hold).join("\n")).toMatch(/stranger role is for someone invented/);
    // Needs a secret, and not a lead's prominence: Roylott has the one and not the other; Pike has no secret; Holmes is too prominent.
    expect(castProblems(asPlan((p) => (cast(p, "roylott").role = "plain")), WORLD, hold)).toEqual([]);
    expect(castProblems(asPlan((p) => (cast(p, "roylott").worldName = "Mr. Pike", cast(p, "roylott").role = "plain")), WORLD, hold).join("\n")).toMatch(/plain role needs hasSecret at least 1/);
    expect(castProblems(asPlan((p) => (cast(p, "holmes").role = "plain")), WORLD, hold).join("\n")).toMatch(/plain role (needs hasSecret|is not for someone with prominence)/);
  });

  it("asks a story that begins at a seat to cast someone the seat meets, where the pack lets seats lead a role", () => {
    const entry: EntryPoint = { id: "s1", role: "a new client at Baker Street", at: "book/1", text: "A client waits.", meets: ["Dr. Watson", "Mrs. Hudson"] };
    expect(castProblems(plan(), WORLD, rules(DEFAULT_CAST, { entry }))).toEqual([]);
    const nobody = asPlan((p) => {
      p.cast = p.cast.filter((c) => c.key !== "watson");
      p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
    });
    expect(castProblems(nobody, WORLD, rules(DEFAULT_CAST, { entry })).join("\n")).toMatch(/begins as a new client at Baker Street, where the reader meets Dr\. Watson and Mrs\. Hudson: cast at least one/);
    expect(castProblems(nobody, WORLD, { roles: ROLES.map((r) => ({ ...r, seat: false })), policy: DEFAULT_CAST, entry })).toEqual([]);
  });
});

describe("the shortlist under the reader's cast", () => {
  const names = (list: ReturnType<typeof shortlist>, role: string) => list.roles.find((r) => r.role.role === role)!.picks.map((p) => p.candidate.name);

  it("leaves out the absent, spares the leads unless they are at the centre, and puts the people a seat meets first", () => {
    const base = shortlist(WORLD, { roles: ROLES });
    expect(names(base, "culprit")).not.toContain("Sherlock Holmes");
    const absent = shortlist(WORLD, { roles: ROLES, policy: policy({ roylott: "absent" }) });
    expect(names(absent, "culprit")).not.toContain("Dr. Grimesby Roylott");
    expect(absent.excluded).toContainEqual({ name: "Dr. Grimesby Roylott", why: "not in this book, at the reader's wish" });
    expect(castingText(absent)).toMatch(/Left out:\n- Dr\. Grimesby Roylott: not in this book/);
    const wide = shortlist(WORLD, { roles: ROLES.map((r) => ({ ...r, spareLeads: true })), policy: policy({}, "leads-central") });
    const narrow = shortlist(WORLD, { roles: ROLES.map((r) => ({ ...r, spareLeads: true })) });
    expect(names(narrow, "ally").some((n) => ["Sherlock Holmes", "Dr. Watson", "Mrs. Hudson"].includes(n))).toBe(false);
    expect(names(wide, "ally").some((n) => ["Sherlock Holmes", "Dr. Watson", "Mrs. Hudson"].includes(n))).toBe(true);

    const entry: EntryPoint = { id: "s1", role: "a new client", at: "book/1", text: "", meets: ["The Page"] };
    const met = shortlist(WORLD, { roles: ROLES, entry });
    expect(names(met, "ally")[0]).toBe("The Page");
    expect(met.roles.find((r) => r.role.role === "ally")!.picks[0].reasons[0]).toBe("met at the way in (a new client)");
    expect(names(met, "culprit")).toEqual(names(base, "culprit"));
  });

  it("tells a planner what the reader chose and where the story begins, and nothing for the default", () => {
    expect(castingSection(WORLD, undefined, { settings: {} })).toBe(castingSection(WORLD));
    const settings = { cast: policy({ holmes: "featured", watson: "cameo", roylott: "absent" }) };
    const entry: EntryPoint = { id: "s1", role: "a locum for <b>Watson</b>", at: "book/1", text: "A practice to mind.", meets: ["Dr. Watson"] };
    const text = castingSection(WORLD, undefined, { settings, entry, chosen: { picks: [{ role: "ally", name: "Dr. Watson", reason: "knows the practice" }, { role: "culprit", name: null, reason: "nobody fits" }] } });
    expect(text).toMatch(/<cast_choices>[\s\S]*Featured[^\n]*Sherlock Holmes[\s\S]*Cameo[^\n]*Dr\. Watson[\s\S]*Absent[^\n]*Dr\. Grimesby Roylott[\s\S]*<\/cast_choices>/);
    expect(text).toMatch(/<entry_point>[\s\S]*a locum for ‹b›Watson‹\/b›[\s\S]*<\/entry_point>/);
    expect(text).toContain("- ally: Dr. Watson: knows the practice");
    expect(text).toContain("- culprit: nobody in the world fits; invent someone: nobody fits");
    expect(choicesText(WORLD, DEFAULT_CAST)).toBe("");
    expect(entryText(entry)).toContain("nothing the book tells after it has happened yet");
  });
});

describe("determinant characters", () => {
  const withInvestment = (edit: (p: StoryPlan) => void = () => {}) =>
    asPlan((p) => {
      const first = p.actions.find((a) => a.after === 1)!;
      first.effects.standings = [{ from: "hester", toward: "holmes", axis: "trust", word: "trusts" }];
      edit(p);
    });
  const first = (p: StoryPlan) => p.actions.find((a) => a.after === 1)!.key;
  const featured = { material: WORLD, settings: { cast: policy({ holmes: "featured" }) } };

  it("reads a route's investments: someone named, or someone a choice made warmer toward", () => {
    const p = withInvestment((q) => (q.actions.find((a) => a.effects.names?.target === "hurd")!.effects.standings = [{ from: "hester", toward: "ned", axis: "fear", word: "afraid" }]));
    expect(investmentsOf(p, [first(p)])).toEqual([{ key: "holmes", name: "Sherlock Holmes", after: 1, how: "sided with" }]);
    const accuse = p.actions.find((a) => a.key === "accuse-hurd")!;
    expect(investmentsOf(p, [first(p), accuse.key]).map((i) => `${i.key}:${i.how}`)).toEqual(["holmes:sided with", "hurd:named"]);
    expect(investmentsOf(p, [])).toEqual([]);
  });

  it("flags a featured person the reader invested in who is then sidelined or killed, and not one the plan lets go", () => {
    const kept = withInvestment();
    expect(determinantProblems(kept, [first(kept)], featured)).toEqual([]);

    const sidelined = withInvestment((p) => (p.acts[2].present = p.acts[2].present.filter((k) => k !== "holmes")));
    expect(determinantProblems(sidelined, [first(sidelined)], featured)).toEqual([expect.stringMatching(/Sherlock Holmes.*sided with.*after chapter 1.*none of chapters 2 to 3/)]);
    expect(determinantProblems(sidelined, [], featured)).toEqual([]);
    expect(determinantProblems(sidelined, [first(sidelined)], { ...featured, sanctioned: new Set(["holmes"]) })).toEqual([]);
    expect(determinantProblems(sidelined, [first(sidelined)], { material: WORLD, settings: {} })).toEqual([]);

    const killed = withInvestment((p) => p.acts[2].beats.push("Holmes is found dead in the river. Watson says nothing."));
    expect(determinantProblems(killed, [first(killed)], featured)).toEqual([expect.stringMatching(/Sherlock Holmes.*killed in chapter 3/)]);
    const hedged = withInvestment((p) => p.acts[2].beats.push("Holmes is believed dead, and is not."));
    expect(determinantProblems(hedged, [first(hedged)], featured)).toEqual([]);
  });
});

describe("the planner prompts of a custom cast", () => {
  const settings = (over: object = {}) => ({ protagonist: { name: "H", about: "" }, tone: "tense", person: "third" as const, ...over });

  it("keep their version and text for the default cast, and take the next version, with the same system text, when the reader chose the cast or a seat", () => {
    const plain = { settings: settings() };
    for (const prompt of [plannerPrompt, repairPrompt, spinePrompt]) expect(forCastChoices(prompt, plain)).toBe(prompt);
    expect(forCastChoices(plannerPrompt, { settings: settings({ cast: DEFAULT_CAST, seat: null }) })).toBe(plannerPrompt);

    const entry = { id: "s1", role: "r", at: "a/1", text: "t", meets: [] };
    const custom = [{ settings: settings({ cast: policy({ holmes: "featured" }) }) }, { settings: settings({ seat: "s1" }) }, { settings: settings(), entry }, { settings: settings(), chosen: { picks: [] } }];
    for (const input of custom) {
      const planner = forCastChoices(plannerPrompt, input);
      expect([planner.id, planner.version, planner.system]).toEqual([plannerPrompt.id, 10, plannerPrompt.system]);
      expect(forCastChoices(repairPrompt, input).version).toBe(10);
      expect(forCastChoices(spinePrompt, input).version).toBe(4);
    }
    const generic = genericPrompts(packFor("romance"));
    expect(forCastChoices(generic.plan, plain).version).toBe(1);
    expect(forCastChoices(generic.plan, custom[0]).version).toBe(2);
    expect(forCastChoices(generic.repair, custom[0]).version).toBe(2);
    // The original is never changed: a later default plan is still version 9.
    expect(plannerPrompt.version).toBe(9);
  });
});
