// New stories follow the requested genre-pack version and record it; mystery@1 keeps its original three-chapter contract. Models are stubbed.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { getPack } from "@/src/packs";
import { validatePlan } from "@/src/story/headless";
import { checkPlan, type StoryPlan } from "@/src/story/plan";
import { fromV2, type StoryPlanV2 } from "@/src/story/plan-v2";
import { forCastChoices, PACK, plannerPrompt, planStory, shortPlanners, shortPlannersOf } from "@/src/story/planner";
import { genericPrompts } from "@/src/story/planner-generic";
import { MYSTERY_FORM, mysteryForm, PartOutput, planLongStory, Spine, spinePrompt, spineProblems, type LongDeps } from "@/src/story/planner-long";
import type { ActionV2 as Action } from "@/src/story/plan-v2";

const model = vi.hoisted(() => ({ calls: [] as { id: string; version: number }[], answer: null as unknown as (id: string, input: unknown) => unknown }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async (_ctx: unknown, prompt: { id: string; version: number }, input: unknown) => {
    model.calls.push({ id: prompt.id, version: prompt.version });
    const output = model.answer(prompt.id, input);
    return output ? { ok: true, output, callId: "c", costUsd: null, attemptIds: [`${prompt.id}#${model.calls.length}`] } : { ok: false, error: "stubbed", callId: "c", attemptIds: [] };
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));

beforeEach(() => {
  model.calls = [];
});

const leaks = (given: unknown) => ({ briefs: (given as { briefs: unknown[] }).briefs.map((_, index) => ({ index, reasoning: "fine", leaks: false, quote: "" })), sheets: { reasoning: "fine", leaks: false, quote: "" } });
const world = { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] };
const casting = { candidates: [], bonds: [] };

/** The settlement story as a short story of four chapters: a chapter of inquiry added, with a choice of its own after it, and the reckoning's choice after the third. */
function fourChapters(): StoryPlanV2 {
  const base = { ...PLAN_V2, cast: PLAN_V2.cast.map((c) => ({ ...c, worldName: null })) };
  const [first, second, third] = base.acts;
  const acts = [first, { ...second, number: 2 }, { ...second, number: 3, place: "Lincoln's Inn Fields, the next morning", time: "Wednesday, ten o'clock", beats: ["Mr. Farrant is shown what Hester has found, and says little."], hook: "A clerk brings word that Mr. Lisle has not come in." }, { ...third, number: 4 }];
  const early = base.actions.filter((a) => a.after === 1);
  const second2: Action[] = [
    { ...early[0], key: "press-hurd", after: 2, label: "Hester presses Mr. Hurd about the night of the theft", effects: { clues: [], flags: [], cost: "Hurd begins to watch her at her desk." }, outcome: "Hester asks Mr. Hurd, in his office, where the settlement was kept on Tuesday night.", place: "Mr. Hurd's office, Chancery Lane", present: ["hurd"] },
    { ...early[1], key: "walk-lane", after: 2, label: "Walk the lane behind the shop at dusk", effects: { clues: [], flags: [], cost: null }, outcome: "Hester walks the lane behind the shop and finds the side door newly oiled.", place: "The lane behind Hurd's shop", present: [] },
    { ...early[2], key: "ask-farrant", after: 2, label: "Hester asks Mr. Farrant what Lisle knew of the settlement", effects: { clues: [], flags: [], cost: "Lisle grows careful when he speaks to her." }, outcome: "Mr. Farrant answers her civilly, and not at all.", place: "Mr. Farrant's room at Farrant and Royce", present: ["farrant"] },
  ];
  const reckoning = base.actions.filter((a) => a.after === 2).map((a) => ({ ...a, after: 3 }));
  return {
    ...base,
    hero: {
      pronouns: "she/her",
      standing: "Hester is the copyist at Farrant and Royce.",
      externalWant: "To find who altered the account before the hearing.",
      personalWant: "To be trusted by the people who employ her.",
      fear: "Being blamed and losing her position.",
      thingAtRisk: "Her position at Farrant and Royce.",
      whyItMatters: "Keeping it is the only way to pay her brother's fees and stay independent.",
      contradiction: "She wants to be trusted but hides what she noticed.",
      vulnerability: "Her wages support her brother's schooling.",
      speech: "She answers a hard question with a small correction, and brings any talk round to money.",
    },
    acts,
    actions: [...early, ...second2, ...reckoning],
  };
}

describe("the short planner for four chapters", () => {
  it("is planned in the latest mystery pack, whose plan records it, under prompt versions of their own", async () => {
    model.answer = (id, given) => (id === "story.plan" ? { reasoning: "ok", plan: fourChapters() } : id.startsWith("story.plan.leaks") ? leaks(given) : null);
    const result = await planStory({} as Db, { world, settings: SETTINGS, casting, recent: [] } as never, "u");
    if (!result.ok) throw new Error(result.problems.join("; "));
    expect(result.plan.genre).toEqual({ id: "mystery", version: 3 });
    expect(result.plan.acts).toHaveLength(4);
    expect(checkPlan(result.plan)).toEqual([]);
    expect(model.calls[0]).toEqual({ id: "story.plan", version: 236 });
    // A reader's cast choices are a variant of it, one version on.
    await planStory({} as Db, { world, settings: { ...SETTINGS, cast: { default: "leads-present", presence: { holmes: "absent" } } }, casting, recent: [] } as never, "u");
    expect(model.calls.some((c) => c.id === "story.plan" && c.version === 237)).toBe(true);
  });

  it("holds a plan to the chapters of the pack it records: four in version 2, three in version 1, whichever the model wrote", async () => {
    const three = { ...PLAN_V2, cast: PLAN_V2.cast.map((c) => ({ ...c, worldName: null })) };
    model.answer = (id) => (id === "story.plan" || id === "story.plan.repair" ? { reasoning: "ok", plan: three } : null);
    const tooShort = await planStory({} as Db, { world, settings: SETTINGS, casting, recent: [] } as never, "u");
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) expect(tooShort.problems.join("\n")).toContain("a short story has 4 chapters, not 3");
    // The same plan, asked for in the version before, is the story it always was: three chapters, the prompt it always had.
    model.calls = [];
    model.answer = (id, given) => (id === "story.plan" ? { reasoning: "ok", plan: three } : id.startsWith("story.plan.leaks") ? leaks(given) : null);
    const old = await planStory({} as Db, { world, settings: SETTINGS, casting, recent: [], packVersion: 1 } as never, "u");
    if (!old.ok) throw new Error(old.problems.join("; "));
    expect(old.plan.genre).toEqual({ id: "mystery", version: 1 });
    expect(model.calls[0]).toEqual({ id: "story.plan", version: 9 });
    // And a plan of four, which is a story of version 2, is too long for version 1.
    const four = fromV2(fourChapters(), { id: "mystery", version: 1 });
    expect(checkPlan(four)).toContain("a short story has 3 chapters, not 4");
    expect(validatePlan(fromV2(fourChapters(), { id: "mystery", version: 2 }), SETTINGS)).toEqual([]);
  });

  it("asks for four chapters in words the three-chapter prompt does not have, and the same words for three as it always had", () => {
    const next = shortPlannersOf(getPack("genre", "mystery")!);
    for (const text of ["four chapters, with a choice at the end of chapters 1, 2 and 3", "exactly four, numbered 1 to 4", "Chapters 1, 2 and 3 have a hook", "chapter 4 has hook null", "after = 1 to after = 2 each offer 3 actions of inquiry; after = 3 offers 4 to 6 actions", "only after = 3 actions name anyone", "actions after chapter 3 find no clues", "The beats of chapter 4", "The odd chapters are seen through the protagonist"]) expect(next.plan.system, text).toContain(text);
    expect(next.plan.system).not.toMatch(/three chapters|chapter 3 has hook null/);
    expect(plannerPrompt.system).toContain("three chapters, with a choice at the end of chapters 1 and 2");
    expect(shortPlannersOf(PACK).plan.system).toBe(plannerPrompt.system);
    expect([next.plan.version, next.repair.version, next.tellings.version, next.repairTellings.version]).toEqual([236, 236, 247, 247]);
    expect(forCastChoices(next.plan, { settings: SETTINGS, entry: { id: "seat" }, chosen: null } as never).version).toBe(237);
    expect(shortPlanners(getPack("genre", "mystery", 3)!, 180).plan.version).toBe(180);
    expect(shortPlannersOf(getPack("genre", "mystery", 3)!).plan.version).toBe(236);
  });

  it("asks a genre that plans directly for four chapters, with the choices after each chapter", () => {
    const romance = genericPrompts(getPack("genre", "romance")!);
    expect(romance.plan.system).toContain("four chapters, with a choice at the end of chapters 1, 2 and 3");
    expect(romance.plan.system).toContain("after = 1 to after = 2 each offer 3 actions; after = 3 (the last choice) offers 3 to 6 actions");
    expect(romance.plan.system).not.toMatch(/three chapters/);
  });
});

/** Each chapter's throughline and the one plot turn it holds, in the settlement story: what happens in it whatever the reader chose. */
const SEVEN_TURNS = [
  {
    throughline: { want: "Hester wants the settlement found before Saturday, when Mr. Hurd means to name her as the copyist.", personalStake: "Her place at the stationer's and her brother's school fees depend on her being believed.", opposition: "Mr. Hurd has already decided the copyist is to blame, and tells the clerks so.", change: "She stops waiting for the house to clear her and takes her trouble to a detective." },
    turn: { event: "Hester tells Holmes how the fair copy went missing from the locked copying-room on Friday evening.", situationChange: "She is no longer only the accused: a man of reputation has heard her out.", viewpointWant: "To get Holmes to take the case before Saturday.", obstacle: "Holmes will not commit himself until he has seen the room with his own eyes.", characterSubtext: [{ character: "Sherlock Holmes", wantOrSuspicion: "Suspects the copying-room was not as locked as Mr. Hurd says." }] },
  },
  {
    throughline: { want: "Hester wants to see the copying-room and the side door before the house tidies them.", personalStake: "If the room yields nothing, the blame falls on her alone.", opposition: "The clerks will not meet her eye, and every answer about the house comes back through Mr. Hurd.", change: "She learns that the house would rather blame her than look at itself." },
    turn: { event: "Holmes goes over the copying-room and the shop's side door with Hester while the clerks stay at their desks.", situationChange: "The house now knows a detective is in the shop, and the copyist is under his eye.", viewpointWant: "To learn who else could draw a bolt or keep a key to the side door.", obstacle: "Each clerk she asks says he was at his desk all Friday and saw nothing.", characterSubtext: [{ character: "Sherlock Holmes", wantOrSuspicion: "Notices which clerk answers too quickly, and says nothing of it." }] },
  },
  {
    throughline: { want: "Hester wants to learn what Mr. Lisle knew of the settlement before the firm closes ranks.", personalStake: "Mr. Lisle has the run of the shop's side door, so her case may rest on what he says.", opposition: "Mr. Farrant wants the matter settled quietly, to keep his firm's name out of it.", change: "She learns that the firm's good name weighs more with its partners than her innocence does." },
    turn: { event: "Holmes and Hester are told at the door of Farrant and Royce that Mr. Farrant will see them, but only for a quarter of an hour and on his terms.", situationChange: "They have a hearing, and the firm's terms show how much it wants its name kept out of the matter.", viewpointWant: "To learn what Mr. Lisle knew of the settlement, and when.", obstacle: "The firm's clerks have their orders, and the partners' room stays shut.", characterSubtext: [{ character: "Mr. Farrant", wantOrSuspicion: "Believes in evidence and in his firm's good name, in that order." }] },
  },
  {
    throughline: { want: "Hester wants to speak to Ned Kettle, the junior clerk, before Mr. Hurd can.", personalStake: "Ned is the one clerk who has had money lately, and she needs to know why.", opposition: "The house keeps its clerks apart, and Hester is watched whenever she leaves the shop.", change: "She begins to suspect the clerk who has had money lately." },
    turn: { event: "A note from Ned Kettle asks Hester to meet him after dark, and Holmes reads it twice before he lets her go.", situationChange: "Hester has a lead, and the meeting may be watched.", viewpointWant: "To learn what Ned knows about the money he has had.", obstacle: "Holmes insists on walking part of the way, which the note forbids.", characterSubtext: [{ character: "Ned Kettle", wantOrSuspicion: "Wants his money kept quiet and his name out of the house's talk." }] },
  },
  {
    throughline: { want: "Hester wants proof of who had the side door open on Friday night.", personalStake: "Without proof, Mr. Hurd's word will be taken over hers by Saturday.", opposition: "Ned has gone quiet since the note, and the house has tightened its doors.", change: "She starts to reason like the thief, asking what each person gained by Friday night." },
    turn: { event: "Holmes and Hester walk the lane behind the shop at dusk, and the house's windows go dark one by one.", situationChange: "Whoever is inside may now know the lane is watched.", viewpointWant: "To learn who has come and gone by the side door since Friday.", obstacle: "The lane is dark, and the side door shows no light.", characterSubtext: [{ character: "Mr. Edmund Lisle", wantOrSuspicion: "Wants the firm's business kept out of the shop's trouble." }] },
  },
  {
    throughline: { want: "Hester wants to prove who took the settlement before Mr. Hurd gathers the house to judge her.", personalStake: "Her brother's school fees and her name both go onto Saturday's ledger.", opposition: "Mr. Hurd has set the house against her, and the clerks will say what they have seen of her.", change: "She gives up hoping for a quiet clearing and plans a public one." },
    turn: { event: "A clerk brings word that Mr. Hurd has called the house together for Saturday morning to hear the copyist answer for the settlement.", situationChange: "The clerks have been told what to say, and the reckoning has a day and an hour.", viewpointWant: "To be in the room when the house is gathered, and to say what she knows first.", obstacle: "Mr. Hurd has put it about that the copyist must answer first and be heard after.", characterSubtext: [{ character: "Mr. Josiah Hurd", wantOrSuspicion: "Expects the answers to point at the copyist and wants them said aloud." }] },
  },
  {
    throughline: { want: "Hester wants the settlement and her name back before the house sits down to judge her.", personalStake: "Her place and her brother's school fees hang on what is said in the copying-room.", opposition: "Mr. Hurd means to have her named as the thief before the whole house.", change: "She stops asking to be believed and makes the house look at the evidence instead." },
    turn: { event: "Holmes sends word to Mr. Hurd and the clerks that the matter will be answered in the copying-room on Saturday morning.", situationChange: "The question is set for the room where the settlement was lost.", viewpointWant: "To put the evidence in front of everyone who had a key, a reason or a day to spare.", obstacle: "Mr. Hurd will not come to the room unless he is made to.", characterSubtext: [{ character: "Sherlock Holmes", wantOrSuspicion: "Has his answer, and is waiting for the house to be assembled before he gives it." }] },
  },
];

/** A seven-chapter spine in three acts, in the settlement story's cast and clues. No return type: its chapters satisfy both the beat-only spine and the typed-turn one. */
function sevenChapters() {
  const rest = Spine.omit({ parts: true }).parse(PLAN_V2);
  const acts = [
    [1, 2, ["unbolted-door", "debt-letter"]],
    [3, 5, ["green-ink", "lisle-key"]],
    [6, 7, []],
  ] as const;
  return {
    ...rest,
    cast: rest.cast.map((c) => ({ ...c, worldName: null })),
    parts: acts.map(([from, to, findsClues], i) => ({
      title: `Act ${i + 1}`,
      from,
      to,
      purpose: `What turns in act ${i + 1}.`,
      findsClues: [...findsClues],
      chapters: Array.from({ length: to - from + 1 }, (_, j) => {
        const { throughline, turn } = SEVEN_TURNS[from + j - 1];
        return { number: from + j, place: `Place ${from + j}`, time: `Day ${from + j}`, present: ["holmes"], throughline, turns: [turn], beats: [turn.event], mustNot: ["Say nothing of the truth."], hook: from + j === 7 ? null : `Chapter ${from + j} ends.` };
      }),
    })),
  };
}

function partOf(spine: Spine, i: number): PartOutput {
  const part = spine.parts[i];
  const last = spine.parts.at(-1)!.to - 1;
  const action = (c: number, suffix: string, over: Partial<Action>): Action => ({ key: `p${i + 1}-c${c}-${suffix}`, after: c, kind: "deed", label: `Hester looks into matter ${c}${suffix}`, accuses: null, requires: { clues: [], flags: [] }, effects: { clues: [], flags: [], cost: null }, outcome: `Chapter ${c + 1} opens differently${suffix}.`, place: null, present: [], ...over });
  const actions = Array.from({ length: Math.min(part.to, last) - part.from + 1 }, (_, j) => part.from + j).flatMap((c) =>
    c === last
      ? [action(c, "a", { label: "Hester names Mr. Hurd to Mr. Farrant", accuses: "hurd" }), action(c, "b", { label: "Hester names Mr. Lisle to Mr. Farrant", accuses: "lisle", effects: { clues: [], flags: [], cost: "Lisle is shamed." } }), action(c, "c", { kind: "course", label: "Go home and say nothing" })]
      : [action(c, "a", {}), action(c, "b", { kind: "course", label: `Go to the lane at chapter ${c}`, place: `Elsewhere ${c}`, effects: { clues: [], flags: [], cost: "Something is lost." } })],
  );
  part.findsClues.forEach((clue, k) => actions.find((a) => a.after === part.from + Math.floor(k / 2) && a.key.endsWith(k % 2 ? "b" : "a"))!.effects.clues.push(clue));
  return { reasoning: "ok", chapters: part.chapters.map((c) => ({ ...c, beats: [...c.beats, "A little more."] })), actions };
}

describe("a longer story's chapters and acts", () => {
  const deps: LongDeps = { briefsOf: () => [], routeProblems: checkPlan };
  const given = { world, settings: SETTINGS, casting, recent: [], length: "medium" as const };

  it("are asked for from the pack the story is planned in: seven chapters in three acts now, ten in four before", () => {
    const render = (input: object) => spinePrompt.render({ world, settings: SETTINGS, ...input } as never);
    expect(render({ length: "medium" })).toContain("a medium story of about 7 chapters (6 to 8) in 3 parts (2 to 3)");
    expect(render({ length: "novel" })).toContain("a novel story of about 12 chapters (11 to 14) in 4 parts (4 to 5)");
    expect(render({ length: "medium", packVersion: 1 })).toContain("a medium story of about 10 chapters (9 to 11) in 4 parts (3 to 4)");
    expect(render({ length: "novel", packVersion: 1 })).toContain("a novel story of about 20 chapters (18 to 22) in 6 parts (5 to 6)");
  });

  it("are held to the pack's counts: a spine of seven chapters in three acts is a new story's, and one of ten in four is a stored story's", () => {
    const seven = sevenChapters();
    expect(spineProblems(seven, "medium", getPack("genre", "mystery")!)).toEqual([]);
    expect(spineProblems(seven, "medium", PACK).join("\n")).toMatch(/a medium story has 9 to 11 chapters, not 7/);
    expect(mysteryForm(getPack("genre", "mystery")!).spineProblems(seven, "medium")).toEqual([]);
    expect(MYSTERY_FORM.spineProblems(seven, "medium").join("\n")).toContain("a medium story has 9 to 11 chapters, not 7");
    const ten = { ...seven, parts: [...seven.parts.slice(0, 2), { ...seven.parts[2], to: 10, chapters: Array.from({ length: 5 }, (_, j) => ({ ...seven.parts[2].chapters[0], number: 6 + j, hook: j === 4 ? null : "Ends." })) }] };
    expect(spineProblems(ten, "medium").join("\n")).toContain("a medium story has 6 to 8 chapters, not 10");
  });

  it("are planned whole in the latest pack by default, and the plan records it and passes the plan's checks", async () => {
    const spine = sevenChapters();
    model.answer = (id, input) => (id === "story.plan.spine" ? { reasoning: "ok", spine } : id.startsWith("story.plan.leaks") ? leaks(input) : id === "story.plan.part" ? partOf(spine, (input as { index: number }).index) : null);
    const result = await planLongStory({} as Db, given, "u", deps);
    if (!result.ok) throw new Error(result.problems.join("; "));
    expect(result.plan.genre).toEqual({ id: "mystery", version: 3 });
    expect(result.plan.acts).toHaveLength(7);
    expect(result.plan.parts).toHaveLength(3);
    expect(result.plan.length).toBe("medium");
    expect(checkPlan(result.plan as StoryPlan)).toEqual([]);
    // Asked for the version before, a spine of seven chapters is refused for what it is not: ten chapters in the first version.
    model.calls = [];
    const old = await planLongStory({} as Db, { ...given, packVersion: 1 }, "u", deps);
    expect(old.ok).toBe(false);
    if (!old.ok) expect(old.problems.join("\n")).toContain("a medium story has 9 to 11 chapters, not 7");
  });
});
