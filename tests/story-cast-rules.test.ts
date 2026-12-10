import { describe, expect, it } from "vitest";
import { PLAN, SETTINGS as SETTINGS_FOR_ROUTES } from "@/fixtures/stories/settlement";
import { getPack } from "@/src/packs";
import { castProblems, type CastRules } from "@/src/story/book";
import { castPolicyOf, DEFAULT_CAST, isCustomCast, type CastSettings } from "@/src/story/cast-policy";
import { castingText, choicesText, entryText, rolesOf, shortlist, type CastingCandidate, type CastingMaterial, type EntryPoint, type RoleSpec } from "@/src/story/casting";
import { determinantProblems, determinantRouteProblems, investmentsOf, routeBriefProblems } from "@/src/story/determinant";
import { carriedRoles, castingSection, forCastChoices, plannerPrompt, repairPrompt } from "@/src/story/planner";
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
      cast(p, "hurd").role = null;
      cast(p, "holmes").role = "culprit";
      cast(p, "watson").role = "false-suspect";
    });
    const problems = castProblems(against, WORLD, rules());
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/Sherlock Holmes.*leading characters.*culprit/);
    // At the centre they are featured, so the third lead must be cast too; the roles are no longer spared them.
    expect(castProblems(against, WORLD, rules(policy({}, "leads-central")))).toEqual([expect.stringMatching(/Mrs\. Hudson.*featured/)]);
    // Someone who is not a lead may take the role.
    expect(castProblems(asPlan((p) => ((cast(p, "hurd").role = null), (cast(p, "roylott").role = "culprit"))), WORLD, rules())).toEqual([]);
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
    expect(castProblems(plan(), WORLD, rules(policy({ holmes: "cameo" })))).toEqual([expect.stringMatching(/Sherlock Holmes.*cameo.*at most one chapter.*has them in 2/)]);
    const once = asPlan((p) => (p.acts[2].present = p.acts[2].present.filter((k) => k !== "holmes")));
    expect(castProblems(once, WORLD, rules(policy({ holmes: "cameo" })))).toEqual([]);
    const behind = asPlan((p) => ((cast(p, "hurd").role = null), (cast(p, "roylott").role = "culprit")));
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

describe("castProblems over the routes, the whole text and the casting decided", () => {
  const withActions = (edit: (p: StoryPlan) => void) => asPlan(edit);
  const afterOne = (p: StoryPlan) => p.actions.filter((a) => a.after === 1);
  const afterTwo = (p: StoryPlan) => p.actions.filter((a) => a.after === 2);

  it("counts the choices that bring someone on stage: a cameo is one chapter on every route, and a featured person is in half the chapters whatever is chosen", () => {
    const cameo = rules(policy({ holmes: "cameo" }));
    const once = (p: StoryPlan) => (p.acts[2].present = p.acts[2].present.filter((k) => k !== "holmes"));
    expect(castProblems(withActions(once), WORLD, cameo)).toEqual([]);
    // One choice after chapter 1 brings Holmes on in chapter 2: some route has him in two chapters.
    expect(castProblems(withActions((p) => (once(p), afterOne(p)[0].present.push("holmes"))), WORLD, cameo)).toEqual([expect.stringMatching(/Sherlock Holmes.*cameo.*some route.*has them in 2/)]);

    const featured = rules(policy({ holmes: "featured" }));
    const first = (p: StoryPlan) => (p.acts[2].present = p.acts[2].present.filter((k) => k !== "holmes"));
    expect(castProblems(withActions(first), WORLD, featured)).toEqual([expect.stringMatching(/featured.*at least 2 of the 3 chapters whatever the reader chooses/)]);
    // One of the choices that lead to chapter 3 is not enough; all of them are.
    expect(castProblems(withActions((p) => (first(p), afterTwo(p)[0].present.push("holmes"))), WORLD, featured)).toHaveLength(1);
    expect(castProblems(withActions((p) => (first(p), afterTwo(p).forEach((a) => a.present.push("holmes")))), WORLD, featured)).toEqual([]);
  });

  it("keeps an absent person, and anyone the book has not yet met, out of the threads, the endings and how the story is told as well as the chapters", () => {
    const absent = rules(policy({ watson: "absent" }));
    const without = (edit: (p: StoryPlan) => void) =>
      asPlan((p) => {
        p.cast = p.cast.filter((c) => c.key !== "watson");
        p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
        p.cast.forEach((c) => (c.sheet = c.sheet.replace(/Watson/g, "the doctor")));
        edit(p);
      });
    expect(castProblems(without(() => {}), WORLD, absent).filter((x) => x.includes("Watson"))).toEqual([]);
    expect(castProblems(without((p) => (p.endings.dark = "Watson is left to explain it.")), WORLD, absent).join("\n")).toMatch(/Dr\. Watson.*named in the endings/);
    expect(castProblems(without((p) => (p.threads[0].answer.text += " Watson saw it.")), WORLD, absent).join("\n")).toMatch(/Dr\. Watson.*named in the thread/);
    expect(castProblems(without((p) => (p.threads[0].reveals[0].meaning += " Watson's coat.")), WORLD, absent).join("\n")).toMatch(/named in the thread/);
    expect(castProblems(without((p) => (p.telling!.viewpoints[0].about += " A friend of Watson's.")), WORLD, absent).join("\n")).toMatch(/named in how the story is told/);

    // Someone the book has not yet met where the story begins is not named in it either.
    const later = { ...WORLD, later: ["Mr. Gregson"] };
    const seat = rules();
    const gregson = castProblems(asPlan((p) => p.acts[1].beats.push("Mr. Gregson arrives from the Yard.")), later, seat).join("\n");
    expect(gregson).toMatch(/a name the book has not used by this point in the story.*is named in chapter 2/);
    expect(gregson).not.toMatch(/Gregson/);
    expect(castProblems(plan(), later, seat)).toEqual([]);
  });

  it("holds the plan to the casting decided: the people picked are cast, in the part where the part carries the plot, and a part with no one is played by an invented person", () => {
    const decided = (picks: { role: string | null; name: string | null }[]) => rules(DEFAULT_CAST, { chosen: { picks: picks.map((p) => ({ ...p, reason: "r" })) } });
    expect(castProblems(plan(), WORLD, decided([{ role: "ally", name: "Sherlock Holmes" }, { role: "culprit", name: null }]))).toEqual([]);
    // Picked and not cast.
    expect(castProblems(plan(), WORLD, decided([{ role: "witness", name: "Wiggins" }]))).toEqual([expect.stringMatching(/casting decided.*"Wiggins" in the witness role: cast them/)]);
    // The culprit carries the plot: the plan's culprit must be the person picked for it.
    expect(castProblems(plan(), WORLD, decided([{ role: "culprit", name: "Dr. Grimesby Roylott" }]))).toEqual([expect.stringMatching(/"Dr\. Grimesby Roylott" in the culprit role, and the plan gives "Dr\. Grimesby Roylott" no role of the genre/)]);
    expect(castProblems(asPlan((p) => ((cast(p, "hurd").role = null), (cast(p, "roylott").role = "culprit"))), WORLD, decided([{ role: "culprit", name: "Dr. Grimesby Roylott" }]))).toEqual([]);
    // Nobody in the world fits the culprit role: an invented person plays it, not someone from the world.
    expect(castProblems(plan(), WORLD, decided([{ role: "culprit", name: null }]))).toEqual([]);
    expect(castProblems(asPlan((p) => ((cast(p, "hurd").role = null), (cast(p, "roylott").role = "culprit"))), WORLD, decided([{ role: "culprit", name: null }]))).toEqual([expect.stringMatching(/nobody in the world fits the culprit role.*"Dr\. Grimesby Roylott".*invent someone/)]);
  });

  it("reads every string of the plan for an absent person: a telling's sections, their headings and foreshadowing, a misreading, whatever a later engine adds", () => {
    const absent = rules(policy({ watson: "absent" }));
    const without = (edit: (p: Record<string, unknown>) => void) =>
      asPlan((p) => {
        p.cast = p.cast.filter((c) => c.key !== "watson");
        p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
        p.cast.forEach((c) => (c.sheet = c.sheet.replace(/Watson/g, "the doctor")));
        edit(p as unknown as Record<string, unknown>);
      });
    const telling = (section: object) => [{ chapter: 2, telling: null, closed: [], sections: [{ telling: null, covers: [0], mark: { kind: "heading", text: "A quiet chapter" }, foreshadow: null, ...section }] }];
    expect(castProblems(without((p) => (p.tellings = telling({}))), WORLD, absent).filter((x) => x.includes("Watson"))).toEqual([]);
    expect(castProblems(without((p) => (p.tellings = telling({ mark: { kind: "heading", text: "Watson's report" } }))), WORLD, absent).join("\n")).toMatch(/Dr\. Watson.*named in the telling of chapter 2/);
    expect(castProblems(without((p) => (p.tellings = telling({ foreshadow: "As Watson would later learn." }))), WORLD, absent).join("\n")).toMatch(/named in the telling of chapter 2/);
    expect(castProblems(without((p) => (p.misreadings = [{ reveal: "green-ink", teller: "Ned Kettle", how: "He takes the ink for Watson's.", correctedIn: 3 }])), WORLD, absent).join("\n")).toMatch(/named in the misreading 1/);
    // A field nobody has listed: the whole plan is read, but not the keys, kinds and ids that only name things, nor the book's notes copied in by code.
    expect(castProblems(without((p) => (p.documents = [{ chapter: 2, title: "A letter", text: "Dear Watson," }])), WORLD, absent).join("\n")).toMatch(/named in the plan's documents/);
    expect(castProblems(without((p) => ((p.documents = [{ id: "watson-letter", kind: "letter" }]), (p.book = { notes: [{ key: "holmes", note: "Watson's friend." }], bonds: [] }))), WORLD, absent).filter((x) => x.includes("Watson"))).toEqual([]);
  });

  it("reads the briefs of every route of a short plan, as they stand, for the people kept out", () => {
    const settings = { ...SETTINGS_FOR_ROUTES, cast: policy({ watson: "absent" }) };
    const fine = asPlan((p) => {
      p.cast = p.cast.filter((c) => c.key !== "watson");
      p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
    });
    expect(routeBriefProblems(fine, settings, WORLD)).toEqual([]);
    // A lowercase word that is only a place's name in the plan (and so no text to the plan's own scan) is the setting of the brief the writer reads.
    const place = asPlan((p) => {
      p.cast = p.cast.filter((c) => c.key !== "watson");
      p.acts.forEach((a) => (a.present = a.present.filter((k) => k !== "watson")));
      p.acts[0].place = "watson";
    });
    expect(castProblems(place, WORLD, rules(settings.cast)).filter((x) => x.includes("Watson"))).toEqual([]);
    expect(routeBriefProblems(place, settings, WORLD)).toEqual([`"Dr. Watson", who is absent from this book at the reader's wish, is named in the brief for chapter 1`]);
    // Nobody kept out, nothing to read; a longer plan is read in its own text instead.
    expect(routeBriefProblems(place, { ...settings, cast: DEFAULT_CAST }, WORLD)).toEqual([]);
    expect(routeBriefProblems({ ...place, acts: [...place.acts, ...place.acts.slice(0, 2).map((a, i) => ({ ...a, number: 4 + i }))] }, settings, WORLD)).toEqual([]);
  });

  it("holds every assignment of the casting where the plan's form can record the role, and tells the planner which parts are suggestions", () => {
    const decided = (carried: string[]) => rules(DEFAULT_CAST, { chosen: { picks: [{ role: "ally", name: "Sherlock Holmes", reason: "He knows the clients." }, { role: "pressure", name: null, reason: "Nobody fits." }] }, carried });
    // A form that records only the plot's roles: the ally is a suggestion, the person is cast.
    expect(castProblems(plan(), WORLD, decided(["culprit", "false-suspect"]))).toEqual([]);
    // A form that records the ally too: Holmes is cast with no role, so the plan is sent back; with the role it is accepted. A pressure no one in the world fits is an invented person's.
    expect(castProblems(plan(), WORLD, decided(["culprit", "false-suspect", "ally"]))).toEqual([expect.stringMatching(/"Sherlock Holmes" in the ally role, and the plan gives "Sherlock Holmes" no role of the genre/)]);
    expect(castProblems(asPlan((p) => (cast(p, "holmes").role = "ally")), WORLD, decided(["culprit", "false-suspect", "ally", "pressure"]))).toEqual([]);
    expect(castProblems(asPlan((p) => ((cast(p, "holmes").role = "ally"), (cast(p, "roylott").role = "pressure"))), WORLD, decided(["ally", "pressure"]))).toEqual([expect.stringMatching(/nobody in the world fits the pressure role.*"Dr\. Grimesby Roylott"/)]);

    // The mystery's form records the plot's roles only; a genre planned directly records every role of its pack.
    expect(carriedRoles(PACK)).toEqual(["culprit", "false-suspect"]);
    expect(carriedRoles(getPack("genre", "romance", 1)!)).toEqual(["love-interest", "rival", "obstacle", "confidant"]);

    const chosen = { picks: [{ role: "culprit", name: null, reason: "r" }, { role: "ally", name: "Sherlock Holmes", reason: "He knows the clients." }] };
    const mystery = castingSection(WORLD, undefined, { settings: {}, chosen });
    expect(mystery).toContain("- culprit: nobody in the world fits; invent someone: r");
    expect(mystery).toContain("- ally (a suggested part, not a role your cast records; still cast the person): Sherlock Holmes: He knows the clients.");
    expect(mystery).toContain("held to all of it");
  });

  it("allows one holder of a role the pack gives one, and asks a story that begins at a seat to open with someone the seat meets", () => {
    expect(castProblems(asPlan((p) => (cast(p, "roylott").role = "culprit")), WORLD, rules())).toEqual([expect.stringMatching(/2 cast members have the culprit role; at most 1 may/)]);
    const entry: EntryPoint = { id: "s1", role: "a locum", at: "book/1", text: "A practice to mind.", meets: ["Dr. Watson"] };
    expect(castProblems(plan(), WORLD, rules(DEFAULT_CAST, { entry }))).toEqual([]);
    const late = asPlan((p) => (p.acts[0].present = p.acts[0].present.filter((k) => k !== "watson")));
    expect(castProblems(late, WORLD, rules(DEFAULT_CAST, { entry }))).toEqual([expect.stringMatching(/begins as a locum.*chapter 1 puts at least one of them on stage/)]);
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
    expect(text).toContain("- ally (a suggested part, not a role your cast records; still cast the person): Dr. Watson: knows the practice");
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

  it("walks every route of a short plan for the featured people the reader asked for, and leaves a longer plan to the continuity check", () => {
    const settings = { ...SETTINGS_FOR_ROUTES, cast: policy({ holmes: "featured" }) };
    const killed = withInvestment((p) => p.acts[2].beats.push("Holmes is found dead in the river."));
    expect(determinantRouteProblems(killed, settings, WORLD)).toEqual([expect.stringMatching(/Sherlock Holmes.*sided with.*killed in chapter 3/)]);
    // The investing choice is one route of several: another route that never takes it is not a problem on its own.
    expect(determinantRouteProblems(withInvestment(), settings, WORLD)).toEqual([]);
    // Nobody featured, nothing to walk.
    expect(determinantRouteProblems(killed, { ...settings, cast: DEFAULT_CAST }, WORLD)).toEqual([]);
    // Too many chapters to list the routes.
    const long = { ...killed, acts: [...killed.acts, ...killed.acts.slice(0, 2).map((a, i) => ({ ...a, number: 4 + i }))] };
    expect(determinantRouteProblems(long, settings, WORLD)).toEqual([]);
  });
});

describe("the planner prompts of a custom cast", () => {
  const settings = (over: object = {}) => ({ protagonist: { name: "H", about: "" }, tone: "tense", person: "third" as const, ...over });

  it("keep their version and text for the default cast, and take the next version, with the same system text, when the reader chose the cast or a seat", () => {
    const plain = { settings: settings() };
    for (const prompt of [plannerPrompt, repairPrompt, spinePrompt]) expect(forCastChoices(prompt, plain)).toBe(prompt);
    expect(forCastChoices(plannerPrompt, { settings: settings({ cast: DEFAULT_CAST, seat: null }) })).toBe(plannerPrompt);

    const entry = { id: "s1", role: "r", at: "a/1", text: "t", meets: [] };
    const chosen = { settings: settings(), chosen: { picks: [] } };
    const custom = [{ settings: settings({ cast: policy({ holmes: "featured" }) }) }, { settings: settings({ seat: "s1" }) }, { settings: settings(), entry }];
    for (const input of custom) {
      const planner = forCastChoices(plannerPrompt, input);
      expect([planner.id, planner.version, planner.system]).toEqual([plannerPrompt.id, 10, plannerPrompt.system]);
      expect(forCastChoices(repairPrompt, input).version).toBe(10);
      expect(forCastChoices(spinePrompt, input).version).toBe(7);
    }
    // A casting decided beforehand has a version of its own: the instruction that introduces it was reworded after 10 and 4 first went out.
    expect([forCastChoices(plannerPrompt, chosen).version, forCastChoices(repairPrompt, chosen).version, forCastChoices(spinePrompt, chosen).version]).toEqual([15, 15, 8]);
    expect(forCastChoices(plannerPrompt, { ...chosen, entry }).version).toBe(15);
    const generic = genericPrompts(packFor("romance"));
    // The genre's own prompt keeps its derived version for the default cast, and takes that of the variant for a custom one: from the text of the sections it carries.
    expect(forCastChoices(generic.plan, plain).version).toBe(generic.plan.version);
    expect(forCastChoices(generic.plan, custom[0]).version).toBe(generic.plan.castVersion("cast"));
    expect(forCastChoices(generic.repair, custom[0]).version).toBe(generic.repair.castVersion("cast"));
    expect(forCastChoices(generic.plan, chosen).version).toBe(generic.plan.castVersion("chosen"));
    expect(new Set(["", "cast", "entry", "chosen"].map((v) => generic.plan.castVersion(v))).size).toBe(4);
    // The original is never changed: a later default plan is still version 9.
    expect(plannerPrompt.version).toBe(9);
  });
});
