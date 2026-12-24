import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { plannerPrompt } from "@/src/story/planner";
import { AUDIENCE } from "@/src/story/world";
import { voiceProfile } from "@/src/story/telling/context";
import { briefFor, EPILOGUE_MARK } from "@/src/story/director";
import { emptyStory, replayStory, takeAction, type StoryOperationBody } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick, namesPlainly, offerProblem, unmetNames, withoutUnmet, wordChoices } from "@/src/story/telling/choices";
import { warns } from "@/src/story/plan";
import { BuildHalt } from "@/src/llm/budget";
import { claim, fenced, wholeParagraphs, writeChapter } from "@/src/story/telling/write";
import { acceptRewrite, releasable } from "@/src/story/telling/polish";
import { findStockPhrases } from "@/src/story/telling/stock-phrases";
import { makeChoice, prepare } from "@/src/story/play";
import { sql } from "kysely";
import { storyView } from "@/src/story/view";
import { freePlans, PROTAGONIST } from "@/src/story/pool";
import { recentPlans } from "@/src/story/recent";
import { createTestDb } from "./test-db";

// The choice-wording model answers what a test sets, or fails so that code words the choices.
const model = vi.hoisted(() => ({ choices: null as unknown }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async () => (model.choices ? { ok: true, output: model.choices, attemptIds: [] } : { ok: false, error: "stubbed", attemptIds: [] })),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}), namedChoice: () => ({}) }));

// The model is never reached: a writer's stream is stopped by a reader's limit, and recall finds nothing.
vi.mock("@/src/story/telling/stream", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/stream")>()),
  streamProse: vi.fn(async () => {
    throw new BuildHalt("cap", "the cap would be passed");
  }),
}));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));

const started = () => ({ ...emptyStory(), plan: PLAN, settings: SETTINGS });
const ops = (...bodies: StoryOperationBody[]) => bodies.map((body, i) => ({ id: randomUUID(), seq: i + 1, body, actor: "test" }));
const offer = (after: number, actions: string[]): StoryOperationBody => ({ kind: "choice.offer", after, choices: actions.map((action) => ({ action, label: action, told: action, title: "A title" })) });
const worded = (action: string) => ({ action, label: `Do ${action}`, told: `Hester did ${action}.`, title: `After ${action}` });

describe("who stories are for", () => {
  const world = { id: "w", name: "Holmes", rating: null, profile: [], voice: [], characters: [], places: [] };
  it("tells the planner and the writer in one line each when the world has a rating, and nothing when it has none", () => {
    expect(voiceProfile(world)).not.toContain("readers");
    expect(voiceProfile({ ...world, rating: "teens" })).toContain(AUDIENCE.teens.models);
    expect(plannerPrompt.render({ world: { ...world, rating: "adults" }, settings: SETTINGS })).toContain(AUDIENCE.adults.models);
    expect(plannerPrompt.render({ world, settings: SETTINGS })).not.toContain("<audience>");
  });
});

describe("stock phrases", () => {
  it("finds none in the vetted stories, which the live writer wrote", () => {
    const dirs = ["docs/stories-to-vet", "docs/stories-to-vet/novel-first", "docs/stories-to-vet/s3", "docs/stories-to-vet/quality"];
    const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".md")).map((f) => `${d}/${f}`));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const f of files) expect(findStockPhrases(readFileSync(f, "utf8")), f).toEqual([]);
  });

  it("holds back the first flagged paragraph and all after it, and stores a clean chapter whole", () => {
    const clean = "The cab stopped at the corner.";
    const flagged = "A wave of relief washed over him.";
    expect(releasable([clean, clean, flagged, clean])).toBe(2);
    expect(releasable([flagged, clean])).toBe(0);
    expect(releasable([clean, clean])).toBe(2);
  });

  it("accepts a rewrite only if it is clean, about as long, and keeps long speech word for word", () => {
    const original = "“I never saw the note before tonight,” said Varley, and a wave of relief washed over him as he sat.";
    expect(acceptRewrite(original, "“I never saw the note before tonight,” said Varley, and he sat down heavily.")).toBe(true);
    expect(acceptRewrite(original, "“I never saw the note before tonight,” said Varley, and a wave of relief took him.")).toBe(false);
    expect(acceptRewrite(original, "“I never saw that note until tonight,” said Varley, and he sat down heavily.")).toBe(false);
    expect(acceptRewrite(original, "“I never saw the note before tonight,” said Varley.")).toBe(false);
    // Only the flagged sentence may change: moving the key from one pocket to another is refused.
    const keyed = "Ada kept the key in her pocket. A wave of relief washed over her as she sat down. Ben stood by the door.";
    expect(acceptRewrite(keyed, "Ada kept the key in her pocket. She sat down, easier. Ben stood by the door.")).toBe(true);
    expect(acceptRewrite(keyed, "“Ada kept the key in her pocket.” “That is a lie,” said Ben. She sat down, easier. Ben stood by the door.")).toBe(false);
    expect(acceptRewrite(keyed, "Ben kept the key in his pocket. She sat down, easier. Ada stood by the door.")).toBe(false);
  });
});

describe("writing", () => {
  it("hands over only whole paragraphs until the stream ends", () => {
    expect(wholeParagraphs("One.\n\nTwo, half", false)).toEqual(["One."]);
    expect(wholeParagraphs("One.\n\n\"Two,\" she said.", true)).toEqual(["One.", "“Two,” she said."]);
  });
});

describe("choices", () => {
  it("code's own pick is always an offer the checks accept", () => {
    const one = started();
    const two = takeAction(one, "follow-ned");
    for (const state of [one, two, takeAction(one, "ask-lisle")]) {
      const pick = fallbackPick(state).map((a) => a.key);
      expect(pick.length).toBeGreaterThanOrEqual(2);
      expect(pick.length).toBeLessThanOrEqual(4);
      expect(offerProblem(state, pick)).toBeNull();
    }
    expect(offerProblem(two, ["accuse-lisle", "wait-holmes"])).toBe("the offer takes away every way to a hopeful ending");
  });

  it("states no risk or cost in a choice: the model's wording that does is replaced by code's", async () => {
    expect(warns("Hester searches the desk, risking her place")).toBe(true);
    expect(warns("Go to Mr. Farrant, if you are wrong it may cost you")).toBe(true);
    expect(warns("Hester keeps the letter to herself")).toBe(false);
    expect(warns("Follow the clerk into the fog")).toBe(false);
    expect(warns("The Cost: Her Place")).toBe(true);
    const { choices } = await wordChoices(null as never, started(), "test", ["Hester Dunn climbed the stair to Holmes's rooms."], false);
    for (const c of choices) {
      expect(warns(c.label), c.label).toBe(false);
      expect(Object.keys(c).sort()).toEqual(["action", "label", "title", "told"]);
    }
    expect(new Set(choices.map((c) => PLAN.actions.find((a) => a.key === c.action)!.kind))).toEqual(new Set(["deed", "course"]));
  });

  it("names no one and nowhere the reader has not met, in the model's wording or in code's", () => {
    const hero = SETTINGS.protagonist.name;
    // Chapter 1 as read: Holmes and Watson, Baker Street, Hurd's shop and Hester herself; no Ned Kettle, no Lisle, no Bar of Gold.
    const read = ["Hester Dunn climbed the stair to Holmes's rooms, where Watson rose. She worked, she said, for Mr. Hurd's shop in Chancery Lane."];
    const choice = (label: string, told = `${hero} did it.`) => ({ action: "follow-ned", label, told, title: "A Night Walk" });
    expect(unmetNames(PLAN, hero, read, [choice("Follow Ned Kettle when he goes out tonight")])).toEqual(["Ned", "Kettle"]);
    // A choice may name the place it leads to; another choice may not.
    expect(unmetNames(PLAN, hero, read, [choice("Follow the junior clerk", "Hester followed him to the Bar of Gold.")])).toEqual([]);
    expect(unmetNames(PLAN, hero, read, [{ ...choice("Follow the junior clerk", "Hester followed him to the Bar of Gold."), action: "ask-lisle" }])).toEqual(["Bar", "Gold"]);
    expect(unmetNames(PLAN, hero, read, [choice("Follow the junior clerk", "Hester went, though Mr. Hurd and Holmes would not like it.")])).toEqual([]);
    expect(unmetNames(PLAN, hero, [...read, "Ned Kettle left the shop."], [choice("Follow Ned Kettle when he goes out tonight")])).toEqual([]);

    const plain = withoutUnmet("Follow Ned Kettle, the junior clerk, when he goes out tonight", PLAN, hero, read);
    expect(plain).toBe("Follow the junior copying clerk at Hurd's, the junior clerk, when he goes out tonight");
    expect(withoutUnmet("Go to Mr. Lisle at Farrant and Royce and ask who else knew", PLAN, hero, read)).not.toMatch(/Lisle|Farrant|Royce/);
    // A title is in capitals, so a place's word in one is no name; a person's still is. Accented names and shorter names inside longer ones are told apart.
    expect(unmetNames(PLAN, hero, read, [choice("Follow the junior clerk")].map((c) => ({ ...c, title: "Gold and Swandam" })))).toEqual([]);
    expect(unmetNames(PLAN, hero, read, [choice("Follow the junior clerk")].map((c) => ({ ...c, title: "Kettle's Night" })))).toEqual(["Kettle"]);
    expect(unmetNames(PLAN, hero, read, [choice("Follow the junior clerk")].map((c) => ({ ...c, action: "search-room", title: "The Bar of Gold" })))).toEqual(["bar of gold"]);
    expect(unmetNames(PLAN, hero, read, [choice("Follow the junior clerk")].map((c) => ({ ...c, title: "The Bar of Gold" })))).toEqual([]);
    // Code's wording keeps where a choice goes, but not a place that leans on someone unmet ("Farrant and Royce").
    const nedPlace = PLAN.actions.find((a) => a.key === "follow-ned")!.place;
    expect(withoutUnmet("Follow Ned Kettle to the Bar of Gold in Upper Swandam Lane", PLAN, hero, read, nedPlace)).toBe("Follow the junior copying clerk at Hurd's to the Bar of Gold in Upper Swandam Lane");
    expect(withoutUnmet("Go to Farrant and Royce in Lincoln's Inn Fields", PLAN, hero, read, PLAN.actions.find((a) => a.key === "ask-lisle")!.place)).not.toMatch(/Farrant|Royce/);
    expect(withoutUnmet("Go to Farrant and Royce in Lincoln's Inn Fields", PLAN, hero, read, PLAN.actions.find((a) => a.key === "ask-lisle")!.place)).toMatch(/Lincoln's Inn Fields/);
    const accented = { ...PLAN, cast: PLAN.cast.map((c) => (c.key === "ned" ? { ...c, name: "Mr. Étienne Ann" } : c)) };
    expect(withoutUnmet("Follow Étienne Ann home, then Anne", accented, hero, read)).toBe("Follow the junior copying clerk at Hurd's home, then Anne");
    // Only the place's own names, written out whole, are excused: "King's Road" and "Queen's Square" are not "King's Square".
    const roads = { ...PLAN, actions: PLAN.actions.map((a) => (a.key === "follow-ned" ? { ...a, place: "King’s Road, near Queen’s Square" } : a)) };
    expect(unmetNames(roads, hero, read, [choice("Go to King’s Road, near Queen’s Square")])).toEqual([]);
    expect(unmetNames(roads, hero, read, [choice("Go to King’s Square")])).toEqual(["King", "Square"]);
    const york = { ...PLAN, actions: PLAN.actions.map((a) => (a.key === "follow-ned" ? { ...a, place: "York" } : a.key === "ask-lisle" ? { ...a, place: "York-House, Kennington" } : a)) };
    expect(unmetNames(york, hero, read, [choice("Go to York")])).toEqual([]);
    expect(unmetNames(york, hero, read, [{ ...choice("Go to York-House"), action: "follow-ned" }])).toEqual(["York-House"]);
    // Whatever code words, the reader meets no one new in it.
    for (const action of PLAN.actions) {
      const label = withoutUnmet(action.label, PLAN, hero, read);
      expect(unmetNames(PLAN, hero, read, [choice(label)]), action.key).toEqual([]);
    }
  });

  it("allows a title that names the place its choice leads to, whatever its apostrophe: Lincoln's Inn Fields", () => {
    const hero = SETTINGS.protagonist.name;
    const read = ["Hester Dunn climbed the stair to Holmes's rooms, where Watson rose."];
    const asking = (title: string, action = "ask-lisle") => ({ action, label: "Go to Lincoln's Inn Fields and ask the managing clerk who else knew", told: "Hester went and asked who else knew.", title });
    for (const title of ["Lincoln's Inn Fields", "Lincoln’s Inn Fields", "Lincoln's Inn Fields at Four"]) expect(unmetNames(PLAN, hero, read, [asking(title)]), title).toEqual([]);
    // A place the choice does not lead to is still a name the reader has not met, in a title as in a label.
    expect(unmetNames(PLAN, hero, read, [asking("Lincoln's Inn Fields", "search-room")])).toContain("lincoln's inn fields");
    expect(unmetNames(PLAN, hero, read, [asking("Farrant and Royce")])).toEqual(["Farrant"]);
  });

  it("gives the model the offers the story's rules accept to choose one of, where it has more actions than places, and the prompt for them", async () => {
    const { callStructured } = await import("@/src/llm/call");
    const { choicesPromptFor } = await import("@/src/story/telling/choices");
    const read = ["Hester Dunn climbed the stair to Holmes's rooms. Mr. Hurd's shop. Mr. Edmund Lisle. Ned Kettle. Mr. Farrant."];
    const call = vi.mocked(callStructured);
    // After chapter 2 six actions are legal for four places: the model chooses among the offers the story accepts, and each is one it accepts.
    const two = takeAction(started(), "follow-ned");
    await wordChoices(null as never, two, "test", read, true);
    const [, prompt, input] = call.mock.calls.at(-1) as unknown as [unknown, { version: number; system: string; render(i: unknown): string }, { offers?: string[][]; count: number }];
    expect(input.offers!.length).toBeGreaterThan(1);
    for (const offer of input.offers!) {
      expect(offer).toHaveLength(input.count);
      expect(offerProblem(two, offer)).toBeNull();
    }
    expect(prompt.version).toBe(choicesPromptFor("mystery", true, "prose", true).version);
    expect(prompt.version).toBe(19);
    expect(prompt.render(input)).toContain(`<offers>\n1. ${input.offers![0].join(", ")}\n`);
    // After chapter 1 every legal action is offered: nothing to choose among, and the prompt is the one it always was.
    await wordChoices(null as never, started(), "test", read, true);
    const [, plain, first] = call.mock.calls.at(-1) as unknown as [unknown, { version: number; render(i: unknown): string }, { offers?: string[][] }];
    expect(first.offers).toBeUndefined();
    expect(plain.version).toBe(7);
    expect(plain.render(first)).not.toContain("<offers>");
  });

  it("says plainly whom a choice names: a softened label is replaced by code's, in the model's offer or the plan's", async () => {
    expect(namesPlainly("Hester confronts Mr. Hurd with what she has found", "Mr. Josiah Hurd")).toBe(true);
    expect(namesPlainly("Hester names Mr. Lisle to Mr. Farrant as the one who sold it", "Mr. Edmund Lisle")).toBe(true);
    expect(namesPlainly("Thomas accuses Mordaunt to his face", "Mr. Mordaunt")).toBe(true);
    expect(namesPlainly("Hester names the clerk to Mr. Farrant", "", ["the clerk"])).toBe(true);
    // Not softened, not about someone else, not a possessive, not another name.
    expect(namesPlainly("Catherine asks Miss Pritchard to speak again", "Miss Pritchard")).toBe(false);
    expect(namesPlainly("Catherine asks Miss Pritchard to name the writer", "Miss Pritchard")).toBe(false);
    expect(namesPlainly("Elizabeth notices that Mrs. Bennet has gone out", "Mrs. Bennet")).toBe(false);
    expect(namesPlainly("Elizabeth confronts Mrs. Bennet’s maid", "Mrs. Bennet")).toBe(false);
    expect(namesPlainly("Elizabeth accuses Mrs. Bennet", "Mrs. Bennet")).toBe(true);
    expect(namesPlainly("Elizabeth accuses Jane Bennet", "Mr. Bennet")).toBe(false);
    expect(namesPlainly("Elizabeth accuses Mrs. Bennet", "Mr. Bennet")).toBe(false);
    expect(namesPlainly("Elizabeth accuses O’Malley", "Mr. O’Brien")).toBe(false);
    expect(namesPlainly("Elizabeth accuses Mr. O’Brien", "Mr. O’Brien")).toBe(true);

    // The person is the object of the naming, done by the protagonist, and the whole name.
    expect(namesPlainly("Name Mr. Hurd to Mr. Holmes", "Mr. Josiah Hurd")).toBe(true);
    expect(namesPlainly("Take the paper to Mr. Holmes, and name Mr. Hurd to him", "Mr. Josiah Hurd")).toBe(true);
    expect(namesPlainly("Hester names Mr. Hurd Junior", "Mr. Josiah Hurd")).toBe(false);
    // A name may hold a period of its own, and a surname may be two words.
    expect(namesPlainly("Hester accuses Edmund St. Aubyn of taking the ledger", "Edmund St. Aubyn")).toBe(true);
    expect(namesPlainly("Hester names Mr. St. Aubyn to Mr. Farrant", "Mr. Edmund St. Aubyn")).toBe(true);
    expect(namesPlainly("Hester accuses J. H. Lisle", "J. H. Lisle")).toBe(true);
    expect(namesPlainly("Hester accuses Mrs. St. Aubyn", "Mr. Edmund St. Aubyn")).toBe(false);
    expect(namesPlainly("Hester asks Mr. Holmes to accuse Mr. Hurd", "Mr. Josiah Hurd")).toBe(false);

    const two = takeAction(started(), "follow-ned");
    const read = ["Hester Dunn climbed the stair to Holmes's rooms. Mr. Hurd's shop. Mr. Edmund Lisle. Ned Kettle. Mr. Farrant."];
    model.choices = {
      reasoning: "r",
      choices: [
        { action: "accuse-hurd", label: "Hester asks Mr. Hurd about the paper", told: "Hester asked Mr. Hurd about the paper.", title: "The Shop at Nine" },
        { action: "accuse-lisle", label: "Hester names Mr. Lisle to Mr. Farrant as the one who sold it", told: "Hester named Mr. Lisle.", title: "Lincoln's Inn" },
        { action: "green-ink-to-holmes", label: "Take the green-inked paper to Mr. Holmes, and name Mr. Hurd to him", told: "Hester took the paper to Holmes.", title: "Dawn in Baker Street" },
        { action: "wait-holmes", label: "Wait for Mr. Holmes on Thursday", told: "Hester waited.", title: "Thursday" },
      ],
    };
    const { choices } = await wordChoices(null as never, two, "test", read, true);
    model.choices = null;
    const hurd = choices.find((c) => c.action === "accuse-hurd")!;
    expect(hurd).toEqual({
      action: "accuse-hurd",
      label: "Hester confronts Mr. Hurd with what she has found",
      told: "Hester confronts Mr. Hurd with what she has found.",
      title: "The Shop at Nine",
    });
    expect(choices.find((c) => c.action === "accuse-lisle")!.label).toBe("Hester names Mr. Lisle to Mr. Farrant as the one who sold it");
    // A plan whose own label is soft (made before the rule) keeps what the choice does and says whom it names; a course is told as a course.
    const soft = { ...PLAN, actions: PLAN.actions.map((a) => (a.key === "green-ink-to-holmes" ? { ...a, label: "Take the green-inked paper to Mr. Holmes at once" } : a)) };
    const coded = await wordChoices(null as never, { ...two, plan: soft }, "test", read, false);
    const ink = coded.choices.find((c) => c.action === "green-ink-to-holmes")!;
    expect(ink.label).toBe("Take the green-inked paper to Mr. Holmes at once, naming Mr. Josiah Hurd as the one behind it");
    expect(ink.told).toBe("Hester Dunn chose to take the green-inked paper to Mr. Holmes at once, naming Mr. Josiah Hurd as the one behind it.");
    // Someone the reader has not met is called by what they are, never by a description that states a risk.
    const risky = { ...PLAN, cast: PLAN.cast.map((c) => (c.key === "lisle" ? { ...c, part: "a clerk whose word could lose him his place" } : c)) };
    const unmetRisk = await wordChoices(null as never, { ...takeAction({ ...started(), plan: risky }, "ask-lisle"), plan: risky }, "test", ["Hester Dunn climbed the stair to Holmes's rooms."], false);
    for (const c of unmetRisk.choices) expect(warns(c.label), c.label).toBe(false);
  });

  it("offers a reader at least a few routes to hope while any are open, and never takes the last away by wording", async () => {
    const first = started();
    // Asking Lisle and searching the room leave one hopeful route open; the offer needs three, so it needs the third choice.
    expect(offerProblem(first, ["search-room", "ask-lisle"])).toBe("the offer keeps only 1 of 3 routes to a hopeful ending open");
    expect(offerProblem(first, ["search-room", "follow-ned", "ask-lisle"])).toBeNull();
    expect(fallbackPick(first).map((a) => a.key)).toEqual(["search-room", "follow-ned", "ask-lisle"]);
    // Two routes are open once Ned is followed; the offer keeps both and still shows a choice that leads to neither.
    const two = takeAction(first, "follow-ned");
    expect(offerProblem(two, ["accuse-lisle", "wait-holmes"])).toBe("the offer takes away every way to a hopeful ending");
    expect(offerProblem(two, ["accuse-hurd", "accuse-lisle", "wait-holmes", "search-desk"])).toBe("the offer keeps only 1 of 2 routes to a hopeful ending open");
    expect(offerProblem(two, ["accuse-hurd", "green-ink-to-holmes", "accuse-ned", "wait-holmes"])).toBeNull();
    // Offers that keep hope open are numbered apart rather than traded for ones that read better but lose a route.
    const twins = { ...PLAN, cast: PLAN.cast.map((c) => (c.key === "lisle" ? { ...c, part: PLAN.cast.find((n) => n.key === "ned")!.part } : c)), actions: PLAN.actions.map((a) => (a.key === "search-room" ? { ...a, label: "Follow Mr. Edmund Lisle, the junior clerk, when he goes out tonight" } : a)) };
    const { choices } = await wordChoices(null as never, { ...started(), plan: twins }, "test", ["Hester Dunn climbed the stair to Holmes's rooms."], false);
    expect(choices.map((c) => c.action)).toEqual(["search-room", "follow-ned", "ask-lisle"]);
    expect(new Set(choices.map((c) => c.label)).size).toBe(3);
    // A plan made before the rule still replays offers that keep only one route.
    expect(() => replayStory(ops({ kind: "story.start", plan: PLAN, settings: SETTINGS }, offer(1, ["search-room", "ask-lisle"])))).not.toThrow();
  });
});

describe("story view", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("shows the chosen chapters only, choices once a chapter is written, and the ending with its epilogue", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
    const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    const chapter = (number: number, branch: string, paragraphs: string[], complete = true) =>
      db
        .insertInto("story_chapter")
        .values({ story_id: id, number, branch, brief: JSON.stringify({}), title: `T${number}${branch}`, paragraphs: JSON.stringify(paragraphs), complete })
        .execute();
    await appendStoryOperations(db, id, [{ kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map(worded) }], "test");
    await chapter(1, "", ["Fog.", "Holmes."], false);
    let view = (await storyView(db, id))!;
    expect(view.chapters).toHaveLength(1);
    expect(view.chapters[0].choices).toEqual([]);

    await db.updateTable("story_chapter").set({ complete: true }).where("story_id", "=", id).execute();
    await chapter(2, "follow-ned", ["The den."]);
    await chapter(2, "search-room", ["The office."]);
    view = (await storyView(db, id))!;
    expect(view.chapters[0].choices).toEqual([
      { id: "search-room", label: "Do search-room" },
      { id: "follow-ned", label: "Do follow-ned" },
    ]);

    await appendStoryOperations(db, id, [{ kind: "choice.make", after: 1, action: "follow-ned" }], "test");
    await appendStoryOperations(db, id, [{ kind: "choice.offer", after: 2, choices: ["accuse-hurd", "accuse-lisle", "wait-holmes"].map(worded) }], "test");
    await appendStoryOperations(db, id, [{ kind: "choice.make", after: 2, action: "accuse-hurd" }], "test");
    await chapter(3, "accuse-hurd", ["Hurd falls.", EPILOGUE_MARK, "Hester keeps her place."]);
    view = (await storyView(db, id))!;
    expect(view.chapters.map((c) => c.title)).toEqual(["T1", "T2follow-ned", "T3accuse-hurd"]);
    expect(JSON.stringify(view)).not.toContain("The office.");
    expect(view.chapters[0].chosen).toEqual({ id: "follow-ned", told: "Hester did follow-ned." });
    expect(view.chapters[2].last).toBe(true);
    expect(view.chapters[2].paragraphs.map((p) => p.text)).toEqual(["Hurd falls."]);
    expect(view.ending).toEqual({ tone: "hopeful", line: "Hurd is exposed and leaves Chancery Lane.", epilogue: [{ id: "3.e1", text: "Hester keeps her place." }] });
    expect(view.closed).toBe(false);
    expect(JSON.stringify(view)).not.toContain(PLAN_V2.secrets.truth);
    expect(JSON.stringify(view)).not.toMatch(/cost|risk/i);
    expect((await loadStory(db, id)).ending).toBe("hopeful");
    expect(briefFor(await loadStory(db, id)).must.join(" ")).toContain(EPILOGUE_MARK);
  });

  it("fences every write on the lease, so a writer that lost it cannot touch the chapter", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Lease world" }).execute();
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify({}), title: "T" }).execute();
    const k = { storyId, number: 1, branch: "" };
    const first = (await claim(db, k))!;
    expect(first).toBeInstanceOf(Date);
    expect(await claim(db, k)).toBeNull();
    const renewed = (await fenced(db, k, first, { paragraphs: ["One."] }))!;
    expect(renewed).toBeInstanceOf(Date);
    // The lease runs out; a second writer takes over; the first can no longer write or finish.
    await sql`update story_chapter set lease_until = now() - interval '1 second' where story_id = ${storyId}`.execute(db);
    const second = (await claim(db, k))!;
    expect(await fenced(db, k, renewed, { paragraphs: ["Stale."], complete: true })).toBeNull();
    expect(await fenced(db, k, second, { paragraphs: ["One.", "Two."], complete: true })).toBeInstanceOf(Date);
    const row = await db.selectFrom("story_chapter").select(["paragraphs", "complete", "lease_until"]).where("story_id", "=", storyId).executeTakeFirstOrThrow();
    expect(row).toEqual({ paragraphs: ["One.", "Two."], complete: true, lease_until: null });
  });

  it("offers choices only once the chapter is written, worded for what the reader has read", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Offer world" }).execute();
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    expect((await prepare(db, storyId, { models: false })).offered[1]).toBeUndefined();
    await db
      .updateTable("story_chapter")
      .set({ paragraphs: JSON.stringify(["Hester Dunn climbed the stair to Holmes's rooms."]), complete: true })
      .where("story_id", "=", storyId)
      .execute();
    const state = await prepare(db, storyId, { models: false });
    const offered = state.offered[1];
    expect(offered.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(offered)).not.toMatch(/Ned|Kettle|Lisle|Bar of Gold/);
    const planned = await db.selectFrom("story_chapter").select("branch").where("story_id", "=", storyId).where("number", "=", 2).execute();
    expect(planned.map((r) => r.branch).sort()).toEqual(offered.map((c) => c.action).sort());
  });

  it("refuses a choice until the chapter it follows is written", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Choice world" }).execute();
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map(worded) }], "test");
    await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify({}), title: "T" }).execute();
    await expect(makeChoice(db, storyId, "follow-ned")).rejects.toThrow(/not written yet/);
    expect((await loadStory(db, storyId)).chosen).toEqual([]);
  });

  it("refuses a choice when the chapter or branch shown to the reader has moved", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Stale choice world" }).execute();
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map(worded) }], "test");
    await db
      .insertInto("story_chapter")
      .values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify({}), title: "T", paragraphs: JSON.stringify(["The chapter."]), complete: true })
      .execute();

    const seq = (await loadStory(db, storyId)).seq;
    await expect(makeChoice(db, storyId, "follow-ned", { keyOwner: "reader", expectedPosition: { chapter: 2, branch: "" } })).rejects.toThrow(/moved/);
    await expect(makeChoice(db, storyId, "follow-ned", { keyOwner: "reader", expectedPosition: { chapter: 1, branch: "other" } })).rejects.toThrow(/moved/);
    expect((await loadStory(db, storyId)).seq).toBe(seq);
    expect((await db.selectFrom("story").select("key_owner").where("id", "=", storyId).executeTakeFirstOrThrow()).key_owner).toBeNull();

    const accepted = await makeChoice(db, storyId, "follow-ned", {
      models: false,
      keyOwner: "reader",
      expectedPosition: { chapter: 1, branch: "" },
    });
    expect(accepted.chosen.map((choice) => choice.action)).toEqual(["follow-ned"]);
  });
});

describe("a writer stopped by a reader's limit", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("lets go of its own chapter's claim and keeps the claims other writers hold on the story's other chapters", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-site-0000000000000000");
    try {
      const worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Halt world" }).execute();
      const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
      await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices: ["search-room", "follow-ned"].map(worded) }], "test");
      const brief = JSON.stringify(briefFor(await loadStory(db, storyId)));
      for (const [number, branch] of [[1, ""], [2, "search-room"], [2, "follow-ned"]] as const) {
        await db.insertInto("story_chapter").values({ story_id: storyId, number, branch, brief, title: `T${number}` }).execute();
      }
      // Another writer holds the second branch, and its claim is its own.
      const other = (await claim(db, { storyId, number: 2, branch: "follow-ned" }))!;

      await expect(writeChapter(db, { storyId, number: 1, branch: "" })).rejects.toBeInstanceOf(BuildHalt);
      const leases = await db.selectFrom("story_chapter").select(["number", "branch", "lease_until", "error", "complete"]).where("story_id", "=", storyId).orderBy("number").orderBy("branch").execute();
      expect(leases.map((r) => [r.number, r.branch, r.lease_until?.getTime() ?? null, r.error, r.complete])).toEqual([
        [1, "", null, null, false],
        [2, "follow-ned", other.getTime(), null, false],
        [2, "search-room", null, null, false],
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("plan pool", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("shows the planner the plans a world already has, taken or free, newest first", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Recent world" }).execute();
    expect(await recentPlans(db, worldId)).toEqual([]);
    const pooled = { ...PLAN, title: "In the pool", signature: { crime: "fraud" as const, hiding: "in-plain-sight" as const } };
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ ...PLAN, title: "Older, no signature", signature: null }), created_at: new Date("2026-01-01") }).execute();
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(pooled), created_at: new Date("2026-01-02") }).execute();
    await createStory(db, worldId, { kind: "story.start", plan: { ...PLAN, title: "Played directly" }, settings: SETTINGS }, "test");
    const recent = await recentPlans(db, worldId);
    expect(recent.map((r) => r.title)).toEqual(["Played directly", "In the pool", "Older, no signature"]);
    expect(recent.map((r) => r.crime)).toEqual(["theft", "fraud", null]);
    expect(recent[1].invented).toContain("Mr. Josiah Hurd");
  });

  it("counts only titles: plans under the old rules, or without telling, blurb and stakes, are retired", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Pool world" }).execute();
    const ahead = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
    const add = (plan: unknown) => db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(plan) }).execute();
    await add({ ...ahead, telling: { ...ahead.telling, viewpoints: [{ name: "Agnes Pell", about: "A typist." }] } });
    await add({ ...ahead, endings: { solved: "S.", unproven: "U.", wrong: "W.", escaped: "E.", caught: "C." }, dangerLimit: 2 });
    await add({ ...ahead, telling: null });
    await add({ ...ahead, blurb: null, stakes: null });
    expect(await freePlans(db, worldId)).toBe(1);
  });
});
