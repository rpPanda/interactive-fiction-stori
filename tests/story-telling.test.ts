import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { plannerPrompt } from "@/src/story/planner";
import { AUDIENCE } from "@/src/story/world";
import { voiceProfile } from "@/src/story/telling/context";
import { briefFor, EPILOGUE_MARK } from "@/src/story/director";
import { emptyStory, takeAction } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick, namesPlainly, offerProblem, unmetNames, withoutUnmet, wordChoices } from "@/src/story/telling/choices";
import { warns } from "@/src/story/plan";
import { claim, fenced, wholeParagraphs } from "@/src/story/telling/write";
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
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}) }));

const started = () => ({ ...emptyStory(), plan: PLAN, settings: SETTINGS });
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
  it("finds none in the eight vetted stories, which the live writer wrote", () => {
    const dirs = ["docs/stories-to-vet", "docs/stories-to-vet/novel-first"];
    const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".md")).map((f) => `${d}/${f}`));
    expect(files).toHaveLength(8);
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
    // Whatever code words, the reader meets no one new in it.
    for (const action of PLAN.actions) {
      const label = withoutUnmet(action.label, PLAN, hero, read);
      expect(unmetNames(PLAN, hero, read, [choice(label)]), action.key).toEqual([]);
    }
  });

  it("says plainly whom a choice names: a softened label is replaced by code's, in the model's offer or the plan's", async () => {
    expect(namesPlainly("Hester confronts Mr. Hurd with what she has found", "Mr. Josiah Hurd")).toBe(true);
    expect(namesPlainly("Hester tells Mr. Farrant that Mr. Lisle sold the settlement", "Mr. Edmund Lisle")).toBe(true);
    expect(namesPlainly("Thomas accuses Mordaunt to his face", "Mr. Mordaunt")).toBe(true);
    expect(namesPlainly("Catherine asks Miss Pritchard to speak again", "Miss Pritchard")).toBe(false);
    expect(namesPlainly("Catherine asks Miss Pritchard to name the writer", "Miss Pritchard")).toBe(false);
    expect(namesPlainly("Hester names the clerk to Mr. Farrant", "", ["the clerk"])).toBe(true);

    const two = takeAction(started(), "follow-ned");
    const read = ["Hester Dunn climbed the stair to Holmes's rooms. Mr. Hurd's shop. Mr. Edmund Lisle. Ned Kettle. Mr. Farrant."];
    model.choices = {
      reasoning: "r",
      choices: [
        { action: "accuse-hurd", label: "Hester asks Mr. Hurd about the paper", told: "Hester asked Mr. Hurd about the paper.", title: "The Shop at Nine" },
        { action: "accuse-lisle", label: "Hester tells Mr. Farrant that Mr. Lisle sold it", told: "Hester told Mr. Farrant.", title: "Lincoln's Inn" },
        { action: "wait-holmes", label: "Wait for Mr. Holmes on Thursday", told: "Hester waited.", title: "Thursday" },
        { action: "search-desk", label: "Hester goes through the desk that night", told: "Hester went through the desk.", title: "By Candle" },
      ],
    };
    const { choices } = await wordChoices(null as never, two, "test", read, true);
    model.choices = null;
    const hurd = choices.find((c) => c.action === "accuse-hurd")!;
    expect(hurd).toEqual({ action: "accuse-hurd", label: "Hester confronts Mr. Hurd with what she has found", told: "Hester confronts Mr. Hurd with what she has found.", title: "The Shop at Nine" });
    expect(choices.find((c) => c.action === "accuse-lisle")!.label).toBe("Hester tells Mr. Farrant that Mr. Lisle sold it");
    // A plan whose own label is soft (made before the rule) gets a plain line from code.
    const soft = { ...PLAN, actions: PLAN.actions.map((a) => (a.key === "accuse-hurd" ? { ...a, label: "Hester asks Mr. Hurd about the paper" } : a)) };
    const coded = await wordChoices(null as never, { ...two, plan: soft }, "test", read, false);
    expect(coded.choices.find((c) => c.action === "accuse-hurd")?.label).toBe("Hester Dunn names Mr. Josiah Hurd as the one behind it");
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
    expect(JSON.stringify(view)).not.toContain(PLAN.secrets.truth);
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
