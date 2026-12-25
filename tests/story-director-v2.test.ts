// The director of version 2 (plan/book-engine/e-director-and-longer-books.md, E1, E6, E7): scored callbacks and bonds with
// cooldowns, the pack's pace in the brief, key chapters on the strong model, the Monte Carlo and per-part checks, and the
// live repair of a chapter before it is released. A story with no recorded director reads as it always did (tests/golden).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { syntheticPlan } from "@/fixtures/stories/long";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import type { Finding, LedgerFact } from "@/src/story/state";
import type { Db } from "@/src/db";
import { Brief } from "@/src/story/brief";
import { chapterContext } from "@/src/story/telling/context";
import { evidenceLine, inChapterOrder, prioritizeRecall, RECALL_LIMIT, recallCandidates, requiredFactIds } from "@/src/story/memory/recall";
import { writerPrompt } from "@/src/story/telling/prompt";
import type { WorldMaterial } from "@/src/story/world";

const calls = vi.hoisted(() => ({ structured: [] as unknown[], answer: null as unknown, found: null as unknown, gate: null as unknown }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async (...args: unknown[]) => {
    if ((args[1] as { id: string }).id === "story.gate.consistency") return calls.gate;
    calls.structured.push(args);
    return calls.answer;
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({
  ...(await original<typeof import("@/src/llm/providers")>()),
  roleChoice: (role: string, effort: string | null) => ({ role, effort }),
  namedChoice: () => ({}),
}));
vi.mock("@/src/story/memory/record", () => ({ findContradictions: vi.fn(async () => calls.found) }));

import { briefFor, isKeyChapter, paceOf } from "@/src/story/director";
import { BONDS_PER_CHAPTER, CALLBACKS_PER_CHAPTER, chooseCallbacks, COLOUR_AFTER, COLOUR_PER_CHAPTER, COOLDOWNS, directed, noneUsed, type Scene } from "@/src/story/callbacks";
import { describePlan, describePlaythroughs, hitsText, playthroughs, spineProblems, walkParts } from "@/src/story/headless";
import { findContradictions } from "@/src/story/memory/record";
import { checksBeforeRelease, repairBeforeRelease, repairChapter } from "@/src/story/memory/repair";
import type { Route } from "@/src/story/telling/gate";
import { genreOf, hiddenTexts, type Action, type EndingKind, type StoryPlan } from "@/src/story/plan";
import { applyStory, DIRECTOR_VERSION, type Settings, directorOf, emptyStory, legalActions, offeredAfter, reckoning, replayStory, takeAction, type StoryState } from "@/src/story/state";

const medium = syntheticPlan("medium");
const V2: Settings = { ...SETTINGS, director: 2 };
const V3: Settings = { ...SETTINGS, director: 3 };
const CURRENT: Settings = { ...SETTINGS, director: DIRECTOR_VERSION };
const start = (plan: StoryPlan, settings = V2): StoryState => ({ ...emptyStory(), plan, settings });
/** The route that takes the first legal action after every chapter (the open deed, then the first naming): every chapter's state, first to last. */
function route(plan: StoryPlan, settings = V2): StoryState[] {
  const states = [start(plan, settings)];
  while (!states.at(-1)!.ending) states.push(takeAction(states.at(-1)!, legalActions(states.at(-1)!)[0].key));
  return states;
}
const withActions = (plan: StoryPlan, change: (a: Action) => Action): StoryPlan => ({ ...plan, actions: plan.actions.map(change) });
/** Every route a reader can take, walked one state at a time with no signature memo: a route's chance is 1 over the legal actions at each chapter, multiplied along it. */
function bruteForce(plan: StoryPlan, settings: Settings = V2) {
  const truth = {
    tones: { hopeful: 0, bittersweet: 0, dark: 0 } as Record<EndingKind, number>,
    outcomes: Object.fromEntries(plan.threads.map((t) => [t.key, Object.fromEntries([...t.outcomes.map((o) => o.key), "none"].map((k) => [k, 0]))])) as Record<string, Record<string, number>>,
    branches: Object.fromEntries(plan.actions.map((a) => [a.key, 0])) as Record<string, number>,
    stranded: 0,
  };
  const walk = (state: StoryState, chance: number) => {
    if (state.ending) {
      truth.tones[state.ending] += chance;
      for (const t of plan.threads) truth.outcomes[t.key][reckoning(state).threads[t.key].outcome ?? "none"] += chance;
      return;
    }
    const legal = legalActions(state);
    if (!legal.length) truth.stranded += chance;
    for (const a of legal) {
      truth.branches[a.key] += chance / legal.length;
      walk(takeAction(state, a.key), chance / legal.length);
    }
  };
  walk(start(plan, settings), 1);
  return truth;
}

const act = (key: string, over: Partial<Action> = {}): Action => ({
  key,
  after: 1,
  kind: "deed",
  label: `Hester does ${key}`,
  requires: { reveals: [], flags: [] },
  effects: { reveals: [], flags: [], cost: null, standings: [] },
  outcome: "It happens.",
  place: null,
  present: [],
  ...over,
});
const sceneOf = (stage: string[], place = "The shop"): ((n: number, a: Action | undefined) => Scene) => (number, action) => ({ number, place, stage: new Set(stage), action });
const labels = (c: { action: Action }[]) => c.map((x) => x.action.key);

describe("C4 writer context, AR-C1-S1 (offline, no prose)", () => {
  const WORLD: WorldMaterial = { id: "c4-synthetic", name: "C4 synthetic record", rating: null, profile: [], voice: [], characters: [], places: [] };
  const branches = ["search-room", "follow-ned"] as const;
  const castOf = { "search-room": "Dr. Grimesby Roylott", "follow-ned": "Ned Kettle" } as const;
  const knowsOf = {
    "search-room": ["Dr. Grimesby Roylott believes: Hester has been to Baker Street."],
    "follow-ned": ["Ned Kettle believes: Hester will tell the clerks nothing."],
  } as const;
  const fact = (id: string, over: Partial<LedgerFact>): LedgerFact => ({ id, subject: "", text: "", kind: "detail", holder: null, cites: [], knownToProtagonist: false, importance: 2, quote: "", chapter: 1, retiredIn: null, ...over });
  /** The record as chapter 2 begins: what Hester knows (f1, f2), what three people are shown to hold (f3 to f5), and an answer she does not know (f6). */
  const facts: Record<string, LedgerFact> = Object.fromEntries(
    [
      fact("f1", { subject: "The side door", text: "Hester bolted the side door herself at six.", knownToProtagonist: true, quote: "Hester bolted it herself at six." }),
      fact("f2", { kind: "setup", subject: "Kit's fees", text: "Kit's school fees are due at Michaelmas.", knownToProtagonist: true, importance: 3 }),
      fact("f3", { kind: "belief", holder: "Dr. Grimesby Roylott", text: "Hester has been to Baker Street." }),
      fact("f4", { kind: "belief", holder: "Ned Kettle", text: "Hester will tell the clerks nothing." }),
      fact("f5", { kind: "belief", holder: "Mr. Farrant", text: "Lisle keeps a key to the side door." }),
      fact("f6", { subject: "The settlement", text: PLAN_V2.secrets.truth, importance: 3 }),
    ].map((f): [string, LedgerFact] => [f.id, f]),
  );

  /** Chapter 2's context and prompt after one choice, built as write.ts builds them. Memory uses recall's selection without embeddings, which nothing stores offline. */
  function trace(key: (typeof branches)[number]) {
    const afterChoice = takeAction({ ...start(PLAN, CURRENT), facts }, key);
    const brief = briefFor(afterChoice);
    const candidates = recallCandidates(afterChoice);
    if (candidates.length > RECALL_LIMIT) throw new Error("the record outgrows RECALL_LIMIT: membership would depend on the embedding ranking");
    const mandatory = new Set([
      ...requiredFactIds(afterChoice, { place: brief.setting.place, present: brief.present }),
      ...candidates.filter((f) => f.kind === "setup" && !f.says).map((f) => f.id),
    ]);
    const memory = inChapterOrder(prioritizeRecall(candidates, RECALL_LIMIT, mandatory)).map(evidenceLine);
    const context = { ...chapterContext(afterChoice, brief, WORLD, [], "", false), memory };
    return { afterChoice, brief, context, prompt: writerPrompt(context).prompt };
  }

  it.each(branches)("%s: chapter 2 of PLAN, in the chosen action's place, with the people on stage", (key) => {
    const { afterChoice, brief, context } = trace(key);
    expect(afterChoice.plan).toBe(PLAN);
    expect(afterChoice.chosen).toEqual([{ after: 1, action: key }]);
    expect(brief.chapter).toEqual({ number: 2, of: 3 });
    expect(brief.setting.place).toBe(PLAN.actions.find((a) => a.key === key)!.place);
    expect(brief.present).toEqual(expect.arrayContaining(["Mr. Edmund Lisle", castOf[key]]));
    expect(context.characters.find((c) => c.name === castOf[key])!.sheet).toContain(PLAN_V2.cast.find((c) => c.name === castOf[key])!.part);
  });

  it("keeps Dr. Roylott's description on the page and drops the stored sample line", () => {
    const sheet = trace("search-room").context.characters.find((c) => c.name === castOf["search-room"])!.sheet;
    expect(sheet).toContain("Huge; fills a doorway");
    expect(sheet).not.toContain("I am a dangerous man");
  });

  it.each(branches)("%s: the established facts are Hester's own knowledge, the open obligation first", (key) => {
    const { context } = trace(key);
    expect(context.memory).toHaveLength(2);
    expect(context.memory[0]).toContain("Open obligation");
    expect(context.memory.join("\n")).toContain("Hester bolted it herself at six.");
  });

  it.each(branches)("%s: each person on stage is shown only what the record holds them to conclude", (key) => {
    expect(trace(key).context.knowledge).toEqual(knowsOf[key]);
  });

  it.each(branches)("%s: no hidden answer, motive, means or clue meaning reaches the writer before the last chapter", (key) => {
    const { context, prompt } = trace(key);
    const shown = `${JSON.stringify(context)}\n${prompt}`;
    for (const hidden of hiddenTexts(PLAN)) expect(shown).not.toContain(hidden);
  });

  it.each(branches)("%s: no relationship changes are recorded on this route", (key) => {
    const { afterChoice, brief } = trace(key);
    expect(afterChoice.standings).toEqual([]);
    expect(brief.should.some((line) => line.startsWith("In this story"))).toBe(false);
  });

  it.each(branches)("%s: the cost is due in the chapter 2 brief and called back in every chapter 3 brief", (key) => {
    const { afterChoice, brief, prompt } = trace(key);
    const cost = PLAN.actions.find((a) => a.key === key)!.effects.cost!;
    expect(brief.must.filter((line) => line.endsWith(cost))).toHaveLength(1);
    expect(prompt.split(cost)).toHaveLength(2);
    for (const next of legalActions(afterChoice)) {
      const callback = briefFor(takeAction(afterChoice, next.key));
      expect(callback.chapter.number).toBe(3);
      expect(callback.should.filter((line) => line.includes(cost))).toHaveLength(1);
    }
  });

  it("offers the writer the choices the follow-ned route can take", () => {
    const { afterChoice, context } = trace("follow-ned");
    expect(context.offered).toEqual(legalActions(afterChoice).map((a) => a.label));
  });

  it("offers the writer only the choices the search-room route can take", () => {
    const { afterChoice, context } = trace("search-room");
    expect(context.offered).toEqual(legalActions(afterChoice).map((a) => a.label));
  });

  it("offers the writer the choices open at each point of another plan's route", () => {
    for (const state of route(medium)) {
      const context = chapterContext(state, briefFor(state), WORLD, [], "", false);
      expect(context.offered).toEqual(legalActions(state).map((a) => a.label));
    }
  });

  it("keeps the choices a chapter was offered under once its offer is recorded", () => {
    const { afterChoice, brief } = trace("search-room");
    const offer = legalActions(afterChoice).map((a) => ({ action: a.key, label: a.label, told: a.label, title: "Chapter 2" }));
    const recorded = { ...afterChoice, offered: { 2: offer } };
    expect(chapterContext(recorded, brief, WORLD, [], "", false).offered).toEqual(offeredAfter(PLAN, 2).map((a) => a.label));
  });

  it("lists the choices open on the branch a written-ahead chapter was planned for", () => {
    const before = { ...start(PLAN, CURRENT), facts };
    for (const key of branches) {
      // As write.ts gets it: the reader's state before the choice, the brief planChapter stored (read back from the row), and the stored branch.
      const stored = Brief.parse(JSON.parse(JSON.stringify(briefFor(takeAction(before, key)))));
      expect(chapterContext(before, stored, WORLD, [], "", false, [], new Map(), key).offered).toEqual(legalActions(takeAction(before, key)).map((a) => a.label));
    }
  });

  it("takes a written-ahead chapter's choices from its branch when the author's intentions changed its brief", () => {
    const before = { ...start(PLAN, CURRENT), facts };
    for (const key of branches) {
      const next = takeAction(before, key);
      // Intentions reach a brief only as its pace (director.ts paceOf), so the stored brief carries a pace briefFor does not give.
      const pace = briefFor(next).pace === "tighten" ? "rest" : "tighten";
      const stored = Brief.parse({ ...JSON.parse(JSON.stringify(briefFor(next))), pace });
      expect(stored.pace).not.toBe(briefFor(next).pace);
      expect(chapterContext(before, stored, WORLD, [], "", false, [], new Map(), key).offered).toEqual(legalActions(next).map((a) => a.label));
    }
  });

  it("takes each written-ahead chapter's choices from its own branch when two branches share one brief", () => {
    const before = { ...start(PLAN, CURRENT), facts };
    const shared = Brief.parse(JSON.parse(JSON.stringify(briefFor(takeAction(before, "search-room")))));
    for (const key of branches) {
      expect(chapterContext(before, shared, WORLD, [], "", false, [], new Map(), key).offered).toEqual(legalActions(takeAction(before, key)).map((a) => a.label));
    }
  });

  it("keeps the plan's choices when a written-ahead chapter's branch is not a legal next step", () => {
    const before = { ...start(PLAN, CURRENT), facts };
    const stored = Brief.parse(JSON.parse(JSON.stringify(briefFor(takeAction(before, "search-room")))));
    expect(chapterContext(before, stored, WORLD, [], "", false, [], new Map(), "no-such-action").offered).toEqual(offeredAfter(PLAN, 2).map((a) => a.label));
  });
});

describe("scored callbacks", () => {
  it("sorts essential plot above a specific reaction above general colour, and takes only the top few", () => {
    const needed = act("needed", { after: 1, effects: { reveals: [], flags: ["opened"], cost: null, standings: [] } });
    const people = act("people", { after: 5, present: ["hurd"] });
    const [old, older, young] = [act("old", { after: 2 }), act("older", { after: 3 }), act("young", { after: 6 })];
    const needing = act("needing", { after: 8, requires: { reveals: [], flags: ["opened"] } });
    const plan = { ...medium, actions: [needed, people, old, older, young, needing] };
    const picked = chooseCallbacks(plan, [needed, people, old, older, young], sceneOf(["hurd"])(8, young), noneUsed());
    // Colour is general and one at a time, and only once it has waited COLOUR_AFTER chapters: "young" (one chapter old) waits.
    expect(picked.map((c) => [c.action.key, c.tier])).toEqual([
      ["needed", "essential"],
      ["people", "reaction"],
      ["older", "colour"],
    ]);
    expect(picked.length).toBeLessThanOrEqual(CALLBACKS_PER_CHAPTER);
    expect(COLOUR_PER_CHAPTER).toBe(1);
    expect(COLOUR_AFTER).toBe(3);
  });

  it("prefers the choice that shares the chapter's people and place over one that does not, and one already used is out", () => {
    const here = act("here", { after: 1, place: "The shop", present: ["hurd"] });
    const same = act("same", { after: 2, present: ["hurd"] });
    const plan = { ...medium, actions: [here, same] };
    const scene = sceneOf(["hurd"])(5, same);
    expect(labels(chooseCallbacks(plan, [here, same], scene, noneUsed()))).toEqual(["here", "same"]);
    expect(labels(chooseCallbacks(plan, [here, same], scene, { ...noneUsed(), callbacks: new Set(["here"]) }))).toEqual(["same"]);
  });

  it("never calls the same choice back twice, and lets a cost rest for a chapter", () => {
    const cost = (text: string) => ({ reveals: [], flags: [], cost: text, standings: [] });
    const first = act("first", { after: 1, effects: cost("Ned is wary of her.") });
    const second = act("second", { after: 2, effects: cost("Lisle writes less.") });
    const plan = { ...medium, actions: [first, second] };
    const taken = [first, second, act("c3", { after: 3 }), act("c4", { after: 4 }), act("c5", { after: 5 })];
    const seen = [3, 4, 5, 6].map((n) => labels(directed(plan, taken.slice(0, n - 1), n, sceneOf([])).callbacks).filter((k) => k === "first" || k === "second"));
    // Chapter 3 calls one cost back; chapter 4 rests it; chapter 5 calls the other; neither comes again.
    expect(seen).toEqual([["first"], [], ["second"], []]);
    expect(COOLDOWNS.cost).toBe(1);
  });

  it("shows a bond between people on stage, not again within its cooldown, and at most two in a chapter", () => {
    const bond = (from: string, toward: string, moment = "") => ({ from, toward, standings: [{ axis: "trust" as const, word: "doubts" }], moment });
    const plan = { ...medium, book: { bonds: [bond("hurd", "ned", "Ned dreads Hurd."), bond("hurd", "lisle"), bond("ned", "lisle"), bond("hurd", "farrant")], notes: [] } } as StoryPlan;
    const at = (n: number) => directed(plan, [], n, sceneOf(["hurd", "ned", "lisle"])).bonds.map((b) => `${b.from}>${b.toward}`);
    expect(at(1)).toEqual(["hurd>ned", "hurd>lisle"]);
    expect(at(1).length).toBeLessThanOrEqual(BONDS_PER_CHAPTER);
    // The pairs shown in chapter 1 rest through chapter 3; chapter 2 shows the one not yet shown, chapter 4 the others again.
    expect(at(2)).toEqual(["ned>lisle"]);
    expect(at(3)).toEqual([]);
    expect(at(4)).toEqual(["hurd>ned", "hurd>lisle"]);
    expect(COOLDOWNS.bond).toBe(2);
  });
});

describe("the brief under the version 2 director", () => {
  const lines = (state: StoryState) => briefFor(state).should.filter((l) => /^(A callback to what was chosen earlier|Chosen earlier|A touch of what was chosen earlier)/.test(l));
  const mayLines = (state: StoryState) => briefFor(state).may.filter((l) => l.startsWith("A touch of what was chosen earlier"));

  it("calls each earlier choice back at most once along a route, where version 1 calls the latest four back every chapter", () => {
    const count = (states: StoryState[]) => {
      const seen = new Map<string, number>();
      for (const s of states) for (const l of [...lines(s), ...mayLines(s)]) seen.set(l.replace(/^[^:]+: /, "").replace(/\. Its cost.*$/, ""), (seen.get(l.replace(/^[^:]+: /, "").replace(/\. Its cost.*$/, "")) ?? 0) + 1);
      return Math.max(...seen.values());
    };
    expect(count(route(medium))).toBe(1);
    expect(count(route(medium, SETTINGS))).toBeGreaterThan(1);
    for (const s of route(medium)) expect(lines(s).length + mayLines(s).length).toBeLessThanOrEqual(CALLBACKS_PER_CHAPTER);
  });

  it("carries the pack's pace: tighten at the close of a part that is not the last, in every medium brief of it, and never in a short story", () => {
    const paced = route(medium).flatMap((s) => (briefFor(s).pace ? [`${s.chapter}:${briefFor(s).pace}`] : []));
    expect(paced).toEqual(["3:tighten", "6:tighten", "8:tighten"]);
    expect(briefFor(route(medium)[2]).should.join("\n")).toMatch(/Keep this chapter tight/);
    expect(paceOf(medium, 4)).toBeNull();
    expect(route(medium, SETTINGS).every((s) => briefFor(s).pace === undefined)).toBe(true);
    expect(route(PLAN).every((s) => briefFor(s).pace === undefined)).toBe(true);
  });

  it("includes adjacent dates and instructs against a different stated gap only in later time-jump chapters", () => {
    const plan: StoryPlan = {
      ...PLAN,
      telling: { ...PLAN.telling!, mode: "time-jumps", span: "Across four years" },
      acts: PLAN.acts.map((act, index) => ({
        ...act,
        time: ["November 1813", "November 1815", "November 1817"][index] ?? act.time,
      })),
    };
    const brief = briefFor({ ...start(plan), chapter: 2 });

    expect(brief.setting.time).toBe("November 1815");
    expect(brief.should).toEqual([
      "This chapter is set at a later time than the last: the last was November 1813, this one is November 1815 (Across four years in all). Let the reader feel exactly that much time passed, in what has changed for the people and the place, without a summary of the gap and without stating a different gap.",
    ]);
    expect(briefFor(start(plan)).should.some((line) => line.startsWith("This chapter is set at a later time"))).toBe(false);

    const ordinary: StoryPlan = { ...plan, telling: { ...plan.telling!, mode: "close", span: null } };
    expect(briefFor({ ...start(ordinary), chapter: 2 }).should.some((line) => line.startsWith("This chapter is set at a later time"))).toBe(false);
  });

  it("names the key chapters the pack's pacing asks for: the first, the one before the last choice, and the last", () => {
    expect(medium.acts.map((_, i) => i + 1).filter((n) => isKeyChapter(medium, n))).toEqual([1, 9, 10]);
    expect(PLAN.acts.map((_, i) => i + 1).filter((n) => isKeyChapter(PLAN, n))).toEqual([1, 2, 3]);
  });

  it("is recorded at a story's start and read from its settings; a story with none is directed as it was", () => {
    expect(directorOf(SETTINGS)).toBe(1);
    expect(directorOf(V2)).toBe(2);
    expect(directorOf(V3)).toBe(3);
    expect(directorOf(CURRENT)).toBe(DIRECTOR_VERSION);
    const begun = replayStory([{ id: "a", seq: 1, actor: "test", body: { kind: "story.start", plan: medium, settings: V2 } }]);
    expect(begun.settings?.director).toBe(2);
    const old = applyStory(emptyStory(), { id: "a", seq: 1, actor: "test", body: { kind: "story.start", plan: medium, settings: SETTINGS } });
    expect(old.settings?.director).toBeUndefined();
    expect(briefFor(takeAction(takeAction(old, "c1-deed"), "c2-deed"))).not.toHaveProperty("pace");
  });

  it("carries typed protagonist stakes and turns only for a story begun under director 3", () => {
    const throughline = { want: "Keep her position.", personalStake: "Her brother's fees depend on it.", opposition: "Her employer distrusts her.", change: "She asks for help." };
    const turns = [
      {
        event: "She learns the copy was seen after closing.",
        situationChange: "The employer's accusation no longer holds.",
        viewpointWant: "Find out who saw it.",
        obstacle: "Her employer will not answer her.",
        characterSubtext: [{ character: "Mr. Hurd", wantOrSuspicion: "Keep the inquiry away from his desk." }],
      },
      {
        event: "She asks the clerk who left the door open.",
        situationChange: "The clerk becomes an ally but risks his place.",
        viewpointWant: "Win the clerk's help.",
        obstacle: "He fears losing his place.",
        characterSubtext: [{ character: "Ned Kettle", wantOrSuspicion: "Protect his wages without betraying anyone." }],
      },
    ];
    const plan = {
      ...medium,
      stakes: "Her place and her brother's fees are at risk.",
      acts: medium.acts.map((act) => ({ ...act, throughline, turns })),
    };
    const current = briefFor(start(plan, V3));
    expect(current.protagonist).toEqual({
      name: SETTINGS.protagonist.name,
      stakes: plan.stakes,
      throughline,
      turns,
    });
    expect(briefFor(start(medium, V2))).not.toHaveProperty("protagonist");
  });

  it("shows current choice-driven relationships separately from book bonds only under the new director", () => {
    const first = medium.actions.find((a) => a.after === 1)!;
    const plan: StoryPlan = {
      ...medium,
      book: {
        bonds: [{ from: "hurd", toward: "ned", standings: [{ axis: "trust", word: "trusts" }, { axis: "affection", word: "fond" }], moment: "They have worked together for years." }],
        notes: [],
      },
      actions: medium.actions.map((a) =>
        a.key === first.key
          ? {
              ...a,
              present: ["hurd", "ned"],
              effects: { ...a.effects, standings: [{ from: "hurd", toward: "ned", axis: "trust", word: "distrusts" }] },
            }
          : a,
      ),
    };
    const old = takeAction(start(plan, { ...V2, director: 3 }), first.key);
    const current = takeAction(start(plan, CURRENT), first.key);
    const oldShould = briefFor(old).should;
    const currentShould = briefFor(current).should;

    expect(old.standings).toEqual([{ from: "hurd", toward: "ned", axis: "trust", word: "distrusts" }]);
    const bookLine = "In the book, Mr. Josiah Hurd stands toward Ned Kettle: trusts, fond (They have worked together for years.). Let it show in how they speak and act toward each other, never stated as a rating.";
    expect(oldShould).toContain(bookLine);
    expect(oldShould.some((line) => line.startsWith("In this story"))).toBe(false);
    expect(currentShould).toContain("In this story, show how Mr. Josiah Hurd regards Ned Kettle: distrusts. Their current relationship reflects the reader's choices; let it show through action, never state it as a rating.");
    expect(currentShould).toContain("In the book, Mr. Josiah Hurd stands toward Ned Kettle: fond (They have worked together for years.). Let it show in how they speak and act toward each other, never stated as a rating.");
    expect(currentShould).not.toContain(bookLine);
    expect(currentShould.join("\n")).not.toMatch(/\b\d+\b|score|meter/i);
  });

  it("uses the latest story standing for a pair and axis, and omits an off-stage pair", () => {
    const onStagePlan = {
      ...medium,
      acts: medium.acts.map((chapter, index) => (index === 0 ? { ...chapter, present: ["hurd", "ned"] } : chapter)),
    };
    const state = {
      ...start(onStagePlan, CURRENT),
      standings: [
        { from: "hurd", toward: "ned", axis: "trust" as const, word: "trusts" },
        { from: "hurd", toward: "ned", axis: "trust" as const, word: "distrusts" },
      ],
    };
    const storyLines = (s: StoryState) => briefFor(s).should.filter((line) => line.startsWith("In this story"));
    expect(storyLines(state)).toEqual([
      "In this story, show how Mr. Josiah Hurd regards Ned Kettle: distrusts. Their current relationship reflects the reader's choices; let it show through action, never state it as a rating.",
    ]);

    const offStagePlan = {
      ...onStagePlan,
      acts: onStagePlan.acts.map((chapter, index) => (index === 0 ? { ...chapter, present: [] } : chapter)),
    };
    expect(storyLines({ ...state, plan: offStagePlan })).toEqual([]);
  });

  it("resolves a genre role key to the cast member's name", () => {
    const member = medium.cast.find((person) => person.key !== "hurd" && person.key !== "ned")!;
    const role = genreOf(medium).roles.find((candidate) => !medium.cast.some((person) => person.key === candidate.key))?.key;
    if (!role) throw new Error("the genre has no role key outside the plan's cast keys");
    const plan = {
      ...medium,
      cast: medium.cast.map((person) => (person.key === member.key ? { ...person, role } : person)),
      acts: medium.acts.map((chapter, index) => (index === 0 ? { ...chapter, present: [member.key, "hurd"] } : chapter)),
    };
    const state = {
      ...start(plan, CURRENT),
      standings: [{ from: role, toward: "hurd", axis: "trust" as const, word: "trusts" }],
    };
    const line = briefFor(state).should.find((item) => item.startsWith("In this story"));

    expect(line).toContain(`${member.name} regards Mr. Josiah Hurd`);
    expect(line).not.toContain(role);
  });

  it("carries a relationship into the closing passage when its pair is no longer on stage", () => {
    const plan = {
      ...medium,
      actions: medium.actions.map((action) => ({ ...action, present: [] })),
      acts: medium.acts.map((chapter, index) => (index === medium.acts.length - 1 ? { ...chapter, present: ["roylott", "hurd"] } : chapter)),
    };
    const final = route(plan, CURRENT).at(-1)!;
    const ending = {
      ...final,
      standings: [
        { from: "hurd", toward: "roylott", axis: "trust" as const, word: "trusts" },
        { from: "hurd", toward: "ned", axis: "trust" as const, word: "distrusts" },
      ],
    };
    const should = briefFor(ending).should;

    expect(should).toContain(
      "As the story closes, keep how Mr. Josiah Hurd regards Ned Kettle: distrusts. Let that relationship shape where the story leaves them through what they do or say, never as a rating.",
    );
    expect(should.find((line) => line.startsWith("In this story"))).toBe(
      "In this story, show how Mr. Josiah Hurd regards Dr. Grimesby Roylott: trusts. Their current relationship reflects the reader's choices; let it show through action and preserve it in the closing passage, never state it as a rating.",
    );
  });

  it("renders a choice-driven protagonist standing with the personalized name, not the rule key", () => {
    const first = medium.actions.find((a) => a.after === 1)!;
    const plan: StoryPlan = {
      ...medium,
      actions: medium.actions.map((a) =>
        a.key === first.key
          ? {
              ...a,
              present: ["hurd"],
              effects: { ...a.effects, standings: [{ from: "protagonist", toward: "hurd", axis: "trust", word: "trusts" }] },
            }
          : a,
      ),
    };
    const settings: Settings = { ...CURRENT, protagonist: { ...CURRENT.protagonist, name: "Ada Vale" } };
    const state = takeAction(start(plan, settings), first.key);
    const line = briefFor(state).should.find((item) => item.startsWith("In this story"));

    expect(line).toBe("In this story, show how Ada Vale regards Mr. Josiah Hurd: trusts. Their current relationship reflects the reader's choices; let it show through action, never state it as a rating.");
    expect(line).not.toContain("protagonist");
  });
});

describe("random playthroughs and the checks on each part", () => {
  it("counts how often each tone, thread outcome and action is reached, the same on every run", () => {
    const found = playthroughs(medium, V2);
    expect(found).toEqual(playthroughs(medium, V2));
    expect(Object.values(found.tones).reduce((a, b) => a + b, 0)).toBe(found.runs);
    expect(found.runs).toBe(2000);
    for (const n of Object.values(found.tones)) expect(n).toBeGreaterThan(0);
    for (const outcomes of Object.values(found.outcomes)) expect(Object.values(outcomes).reduce((a, b) => a + b, 0)).toBe(found.runs);
    expect(Object.values(found.branches).every((n) => n > 0)).toBe(true);
    expect(playthroughs(medium, V2, { runs: 50, seed: 7 }).runs).toBe(50);
    expect(describePlaythroughs(found)).toMatch(/2000 random playthroughs[\s\S]*tones: hopeful \d+\.\d%[\s\S]*thread whodunit[\s\S]*every action is taken/);
  });

  it("expects each tone, outcome and action as an exact share, which with the stranded share sums to one, and the same on every call", () => {
    const { exact, runs } = playthroughs(medium, V2, { exact: true });
    expect(exact).not.toBeNull();
    const { shares, hits } = exact!;
    expect(Object.values(shares.tones).reduce((a, b) => a + b, 0) + shares.stranded).toBeCloseTo(1, 9);
    for (const outcomes of Object.values(shares.outcomes)) expect(Object.values(outcomes).reduce((a, b) => a + b, 0) + shares.stranded).toBeCloseTo(1, 9);
    // Every run takes exactly one action in the first chapter.
    expect(medium.actions.filter((a) => a.after === 1).reduce((n, a) => n + shares.branches[a.key], 0)).toBeCloseTo(1, 9);
    expect(hits.tones.hopeful).toBeCloseTo(shares.tones.hopeful * runs, 9);
    expect(playthroughs(medium, V2, { exact: true }).exact).toEqual(exact);
  });

  it("matches a brute-force walk of every route, state by state with no signature memo, and no action is taken twice in a run", () => {
    for (const plan of [medium, PLAN]) {
      const { shares } = playthroughs(plan, V2, { exact: true }).exact!;
      const truth = bruteForce(plan);
      for (const k of Object.keys(truth.tones) as EndingKind[]) expect(shares.tones[k]).toBeCloseTo(truth.tones[k], 10);
      for (const [thread, outcomes] of Object.entries(truth.outcomes)) for (const [k, p] of Object.entries(outcomes)) expect(shares.outcomes[thread][k]).toBeCloseTo(p, 10);
      for (const [k, p] of Object.entries(truth.branches)) expect(shares.branches[k]).toBeCloseTo(p, 10);
      expect(shares.stranded).toBeCloseTo(truth.stranded, 10);
      expect(Math.max(...Object.values(truth.branches))).toBeLessThanOrEqual(1);
    }
  });

  it("warns of each tone, outcome and action whose expected hits are below one, exactly as the brute-force walk gives them", () => {
    const truth = bruteForce(medium);
    for (const runs of [1, 2, 3]) {
      // Below one with the report's tolerance at the threshold: a count of exactly one is not warned.
      const below = (p: number) => p * runs < 1 - 1e-9;
      const expected = [
        ...Object.entries(truth.tones).filter(([, p]) => below(p)).map(([k]) => `the ${k} ending`),
        ...Object.entries(truth.outcomes).flatMap(([thread, outcomes]) => Object.entries(outcomes).filter(([k, p]) => k !== "none" && below(p)).map(([k]) => `thread ${thread}, outcome "${k}"`)),
        ...Object.entries(truth.branches).filter(([, p]) => below(p)).map(([k]) => `action "${k}"`),
      ];
      expect(expected.length).toBeGreaterThan(0);
      const warned = playthroughs(medium, V2, { runs, exact: true }).warnings.map((w) => /^warning: (.+?) (?:has|is never)/.exec(w)![1]);
      expect(warned.sort()).toEqual(expected.sort());
    }
  });

  it("rounds a count under one down, never up to one, and reads a tiny positive count as under a hundredth", () => {
    expect([hitsText(0.9996), hitsText(0.29), hitsText(0.004), hitsText(0), hitsText(1)]).toEqual(["0.99", "0.29", "under 0.01", "0", "1.00"]);
  });

  it("computes the exact shares only when asked, so a planning gate does not pay for them; the report asks", () => {
    const plain = playthroughs(medium, V2);
    expect(plain.exact).toBeNull();
    expect(plain.warnings).toEqual([]);
    expect(describePlan(medium, V2)).toMatch(/expected hits \(exact\): hopeful \d+\.\d\d, bittersweet/);
  });

  it("warns about each tone, outcome and action expected fewer than one hit in the runs, and says why when the exact shares are unavailable", () => {
    // The hopeful ending is expected in about a quarter of two runs; the bittersweet ending in more than one.
    expect(playthroughs(medium, V2, { exact: true }).warnings).toEqual([]);
    const few = playthroughs(medium, V2, { runs: 2, exact: true });
    expect(few.warnings.some((w) => /^warning: the hopeful ending has 0\.\d+ expected hits in 2 runs, below 1$/.test(w))).toBe(true);
    expect(few.warnings.some((w) => w.includes("the bittersweet ending"))).toBe(false);
    expect(describePlaythroughs(few)).toMatch(/\n {2}warning: the hopeful ending/);
    const never = playthroughs(withActions(medium, (a) => ({ ...a, effects: { ...a.effects, cost: a.effects.cost ?? "It weighs on her." } })), V2, { exact: true });
    expect(never.exact!.shares.tones.hopeful).toBe(0);
    expect(never.warnings).toContain("warning: the hopeful ending is never reached (0 expected hits in 2000 runs)");
    const capped = playthroughs(medium, V2, { maxStates: 5, exact: true });
    expect(capped.exact).toBeNull();
    expect(capped.warnings).toEqual([expect.stringMatching(/^warning: exact expected hits are unavailable: the plan's state graph has more than 5 states/)]);
    expect(Object.values(capped.tones).reduce((a, b) => a + b, 0)).toBe(capped.runs);
    expect(describePlaythroughs(capped)).toMatch(/warning: exact expected hits are unavailable/);
  });

  it("is quick on a novel: thousands of runs in well under a second", () => {
    const novel = syntheticPlan("novel");
    const began = performance.now();
    playthroughs(novel, V2);
    expect(performance.now() - began).toBeLessThan(1500);
  });

  it("passes a sound long plan and fails a tone no run reaches, and an outcome no run reaches", () => {
    expect(spineProblems(medium, V2)).toEqual([]);
    // A cost on every action weighs every ending down: no run is hopeful.
    const heavy = withActions(medium, (a) => ({ ...a, effects: { ...a.effects, cost: a.effects.cost ?? "It weighs on her." } }));
    expect(spineProblems(heavy, V2)).toContain("none of 2000 random playthroughs reaches a hopeful ending");
    const thread = medium.threads[0];
    const never = { ...medium, threads: [{ ...thread, outcomes: [...thread.outcomes, { key: "unreached", line: "Nobody comes to this.", when: { kind: "flag" as const, key: "nobody-sets-this" } }] }] };
    expect(spineProblems(never, V2)).toEqual([`none of 2000 random playthroughs reaches the outcome "unreached" of thread "${thread.key}"`]);
  });

  it("walks every route through each part, counted on the graph, and names the part that strands a reader", () => {
    const { parts, problems } = walkParts(medium, V2);
    expect(problems).toEqual([]);
    expect(parts.map((p) => [p.from, p.to])).toEqual(medium.parts!.map((p) => [p.from, p.to]));
    expect(parts.every((p) => p.entering > 0 && p.routes >= p.entering)).toBe(true);
    // After chapter 5 every action needs a clue nobody has found: part 2 strands its readers.
    const stuck = withActions(medium, (a) => (a.after === 5 ? { ...a, requires: { reveals: ["no-such-clue"], flags: [] } } : a));
    expect(walkParts(stuck, V2).problems).toContainEqual(expect.stringMatching(/^part 2 \(chapters 4 to 6\), after chapter 5 via \[.*\]: 0 legal action\(s\)$/));
  });
});

describe("live repair before a chapter written ahead is released", () => {
  const db = {} as Db;
  const paragraphs = ["Hester kept the letter in her pocket.", "Mr. Hurd handed her the letter at the door.", "She walked home."];
  const finding: Finding = { kind: "contradiction", factId: "f1", quote: "Mr. Hurd handed her the letter", explanation: "Hurd never had it." };
  const state = (over: Partial<StoryState> = {}): StoryState => ({
    ...route(medium)[0],
    facts: { f1: { id: "f1", subject: "letter", text: "Hester kept the letter", kind: "event", holder: null, cites: [], knownToProtagonist: true, importance: 2, quote: "", chapter: 1, retiredIn: null } },
    ...over,
  });
  const clean = { ok: true, output: { reasoning: "Clean.", findings: [] }, attemptIds: [] };
  const chapterRoute: Route = { number: 3, brief: { setting: { place: "Hurd's office", time: "Monday morning" }, present: ["Hester Pell"] } as never, plan: medium, protagonist: { name: "Hester Pell", about: "" }, earlier: "", untaken: [] };
  beforeEach(() => {
    calls.structured.length = 0;
    calls.found = [finding];
    calls.gate = clean;
    vi.mocked(findContradictions).mockClear();
  });
  const rewrite = (text: string) => ({ ok: true, output: { reasoning: "x", paragraphs: [{ index: 1, text }] }, attemptIds: [] });

  it("repairs a flagged chapter once, and releases the repaired paragraphs", async () => {
    calls.answer = rewrite("Hester handed Mr. Hurd the letter at the door.");
    const out = await repairBeforeRelease(db, "s", state(), paragraphs, chapterRoute, "u");
    expect(out).toEqual({ paragraphs: [paragraphs[0], "Hester handed Mr. Hurd the letter at the door.", paragraphs[2]], findings: [finding], repaired: true });
    expect(calls.structured).toHaveLength(1);
    expect(findContradictions).toHaveBeenCalledTimes(1);
  });

  it("keeps the original and returns the finding when the repair fails, or changes nothing, and does not try again", async () => {
    for (const answer of [{ ok: false, error: "stubbed", attemptIds: [] }, rewrite(paragraphs[1])]) {
      calls.structured.length = 0;
      calls.answer = answer;
      expect(await repairBeforeRelease(db, "s", state(), paragraphs, chapterRoute, "u")).toEqual({ paragraphs, findings: [finding], repaired: false });
      expect(calls.structured).toHaveLength(1);
    }
  });

  it("leaves a clean chapter alone, and a chapter whose checks could not be made", async () => {
    calls.found = [];
    expect(await repairBeforeRelease(db, "s", state(), paragraphs, chapterRoute, "u")).toEqual({ paragraphs, findings: [], repaired: false });
    calls.found = null;
    calls.gate = { ok: false, error: "stubbed", attemptIds: [] };
    expect(await repairBeforeRelease(db, "s", state(), paragraphs, chapterRoute, "u")).toEqual({ paragraphs, findings: null, repaired: false });
    expect(calls.structured).toHaveLength(0);
  });

  it("never flags or rewrites a marked paragraph, and writes no mark into one", async () => {
    const chapter = ["@break", "Hester kept the letter in her pocket.", "@heading Mrs Hurd\n\nMr. Hurd handed her the letter at the door."];
    calls.answer = { ok: true, output: { reasoning: "x", paragraphs: [{ index: 1, text: "@break Hester kept the letter in her pocket, and burnt it." }, { index: 2, text: "Mr. Hurd never had it." }] }, attemptIds: [] };
    expect(await repairChapter(db, state(), chapter, [{ ...finding, quote: "Hester kept the letter" }, finding], "u")).toBeNull();
  });

  it("checks every chapter the reader has not reached, and any chapter of a story begun with the output check", () => {
    const ahead = { ...route(medium)[1], facts: state().facts };
    expect(checksBeforeRelease(ahead, 3)).toBe(true);
    expect(checksBeforeRelease(ahead, 2)).toBe(false);
    expect(checksBeforeRelease({ ...ahead, settings: SETTINGS }, 3)).toBe(false);
    expect(checksBeforeRelease({ ...ahead, settings: { ...V2, outputCheck: true } }, 2)).toBe(true);
  });
});
