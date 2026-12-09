import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { briefFor } from "@/src/story/director";
import { allRoutes, castSheetProblems, failedEndingProblems, validatePlan } from "@/src/story/headless";
import { checkPlan, StoryPlan } from "@/src/story/plan";
import { repeatProblems, summarise, surname } from "@/src/story/recent";
import { emptyStory, replayStory, StoryOperationRejected, takeAction, type StoryOperation, type StoryOperationBody } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

const started = () => ({ ...emptyStory(), plan: PLAN, settings: SETTINGS });
const ops = (...bodies: StoryOperationBody[]): StoryOperation[] => bodies.map((body, i) => ({ id: randomUUID(), seq: i + 1, body, actor: "test" }));
const offer = (after: number, actions: string[]): StoryOperationBody => ({
  kind: "choice.offer",
  after,
  choices: actions.map((action) => ({ action, label: action, risk: "a risk", told: action, changed: "a change", title: "A title" })),
});

describe("story plan", () => {
  it("the fixture is a valid plan whose every route ends within three chapters, solvable and losable", () => {
    expect(StoryPlan.parse(PLAN)).toBeTruthy();
    expect(validatePlan(PLAN, SETTINGS)).toEqual([]);
    const { routes } = allRoutes(PLAN, SETTINGS);
    expect(new Set(routes.map((r) => r.ending))).toEqual(new Set(["solved", "unproven", "wrong", "escaped", "caught"]));
    expect(routes.filter((r) => r.actions.join() === "follow-ned,accuse-hurd").map((r) => r.ending)).toEqual(["solved"]);
    expect(routes.filter((r) => r.actions.join() === "ask-lisle,accuse-hurd").map((r) => r.ending)).toEqual(["unproven"]);
  });

  it("rejects a plan that cannot be solved fairly or whose clues cannot be found", () => {
    const unfair: StoryPlan = { ...PLAN, actions: PLAN.actions.filter((a) => a.accuses !== "hurd") };
    expect(checkPlan(unfair)).toContain("no action accuses the culprit");
    const hidden: StoryPlan = { ...PLAN, actions: PLAN.actions.map((a) => ({ ...a, effects: { ...a.effects, clues: a.effects.clues.filter((c) => c !== "debt-letter") } })) };
    expect(checkPlan(hidden)).toContain('clue "debt-letter" can never be found');
    const weak: StoryPlan = { ...PLAN, proofNeeded: 3 };
    expect(validatePlan(weak, SETTINGS)).toContain("no route solves the mystery: it is not fair");
  });

  it("rejects a plan whose early chapters would hand the writer a fixed secret", () => {
    const leaky: StoryPlan = { ...PLAN, acts: [{ ...PLAN.acts[0], mustNot: [PLAN.secrets.truth] }, PLAN.acts[1], PLAN.acts[2]] };
    expect(validatePlan(leaky, SETTINGS).some((p) => p.startsWith("the brief for chapter 1 repeats a fixed secret"))).toBe(true);
    const short: StoryPlan = { ...PLAN, secrets: { ...PLAN.secrets, motive: "Hurd did it to repay debts" }, acts: [{ ...PLAN.acts[0], mustNot: ["Hurd did it to repay debts."] }, PLAN.acts[1], PLAN.acts[2]] };
    expect(validatePlan(short, SETTINGS)).toContain('the brief for chapter 1 repeats a fixed secret: "hurd did it to repay debts"');
    const broken: StoryPlan = { ...short, acts: [{ ...PLAN.acts[0], mustNot: ["Hurd did it\nto repay debts."] }, PLAN.acts[1], PLAN.acts[2]] };
    expect(validatePlan(broken, SETTINGS)).toContain('the brief for chapter 1 repeats a fixed secret: "hurd did it to repay debts"');
    expect(() => replayStory(ops({ kind: "story.start", plan: leaky, settings: SETTINGS }))).toThrow(/fails its checks/);
  });

  it("rejects a plan whose failed ending tells the truth, without refusing stored plans that did", () => {
    expect(failedEndingProblems(PLAN, SETTINGS)).toEqual([]);
    const told: StoryPlan = { ...PLAN, endings: { ...PLAN.endings, caught: `Hester is dismissed. ${PLAN.secrets.truth}` } };
    expect(failedEndingProblems(told, SETTINGS)[0]).toMatch(/^in a story the protagonist fails, the brief for chapter \d repeats a fixed secret/);
    expect(validatePlan(told, SETTINGS)).toEqual([]);
  });

  it("rejects a cast sheet that copies a secret, and reads a stored plan that has no signature", () => {
    expect(castSheetProblems(PLAN)).toEqual([]);
    const sheet: StoryPlan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 2 ? { ...c, sheet: `${c.sheet} ${PLAN.secrets.truth}` } : c)) };
    expect(castSheetProblems(sheet)[0]).toMatch(/^a cast sheet or an action.s label or risk repeats a fixed secret/);
    const risky: StoryPlan = { ...PLAN, actions: PLAN.actions.map((a, i) => (i === 0 ? { ...a, risk: `${a.risk} ${PLAN.secrets.truth}` } : a)) };
    expect(castSheetProblems(risky)[0]).toMatch(/^a cast sheet or an action's label or risk repeats/);
    const { signature, ...stored } = PLAN;
    expect(signature).not.toBeNull();
    expect(StoryPlan.parse(stored).signature).toBeNull();
  });

  it("rejects a plan that reuses an invented surname or the same kind of wrong as a recent plan", () => {
    expect(surname("Mrs. Eliza Pike")).toBe("pike");
    expect(surname("Mr. Hurd's")).toBe("hurd");
    const recent = [summarise({ ...PLAN, title: "The Lost Deed", signature: { crime: "forgery", hiding: "on-a-person" } }), summarise({ ...PLAN, title: "The Old Drawer", signature: null })];
    // Hurd, Lisle and Ned Kettle are invented in the fixture, so every one of them is a repeat; Holmes and Watson are the world's own.
    const problems = repeatProblems(PLAN, recent);
    expect(problems.filter((p) => p.startsWith("the invented character")).length).toBe(PLAN.cast.filter((c) => c.worldName === null).length);
    expect(problems.some((p) => p.includes("Holmes"))).toBe(false);
    const fresh = { ...PLAN, cast: PLAN.cast.map((c, i) => (c.worldName === null ? { ...c, name: `Mr. Unused${"abcdefgh"[i]}` } : c)) };
    expect(repeatProblems(fresh, recent)).toEqual([]);
    expect(repeatProblems({ ...fresh, signature: { crime: "forgery", hiding: "on-a-person" } }, recent)[0]).toMatch(/repeats the recent plan "The Lost Deed"/);
    expect(repeatProblems({ ...fresh, signature: { crime: "forgery", hiding: "outdoors" } }, recent)[0]).toMatch(/same kind of wrong \(forgery\) as the latest plan/);
  });
});

describe("story state", () => {
  const log = ops({ kind: "story.start", plan: PLAN, settings: SETTINGS }, offer(1, ["follow-ned", "ask-lisle"]), { kind: "choice.make", after: 1, action: "follow-ned" });

  it("only offered, legal choices can be made, and replay gives the same state", () => {
    const state = replayStory(log);
    expect(state).toEqual(replayStory(log));
    expect(state.chapter).toBe(2);
    expect(state.clues.sort()).toEqual(["green-ink", "unbolted-door"]);
    expect(() => replayStory(ops(...log.map((o) => o.body), offer(2, ["accuse-hurd", "search-room"])))).toThrow(StoryOperationRejected);
    expect(() => replayStory(ops(log[0].body, offer(1, ["follow-ned", "ask-lisle"]), { kind: "choice.make", after: 1, action: "search-room" }))).toThrow(/not offered/);
    expect(() => replayStory(ops(log[0].body, offer(1, ["follow-ned", "ask-lisle"]), offer(1, ["search-room", "ask-lisle"])))).toThrow(/already offered/);
    expect(() => replayStory(ops(log[0].body, offer(1, ["green-ink-to-holmes", "ask-lisle"])))).toThrow(/not a legal action/);
  });

  it("never offers a menu that hides the way to solve it, or leaves the culprit the only one to accuse", () => {
    // Having only asked Lisle, nothing can solve it any more, so the menu need not keep an accusation of the culprit.
    const viaLisle = [log[0].body, offer(1, ["ask-lisle", "follow-ned"]), { kind: "choice.make", after: 1, action: "ask-lisle" } as StoryOperationBody];
    expect(replayStory(ops(...viaLisle, offer(2, ["accuse-lisle", "wait-holmes"]))).offered[2]).toHaveLength(2);
    const toTwo = [...log.map((o) => o.body)];
    expect(() => replayStory(ops(...toTwo, offer(2, ["accuse-lisle", "wait-holmes"])))).toThrow(/leaves out every way to solve/);
    expect(() => replayStory(ops(...toTwo, offer(2, ["accuse-hurd", "wait-holmes"])))).toThrow(/the only one to accuse/);
    expect(replayStory(ops(...toTwo, offer(2, ["green-ink-to-holmes", "accuse-ned", "wait-holmes"]))).offered[2]).toHaveLength(3);
  });
});

describe("director", () => {
  const secretTexts = [PLAN.secrets.truth, PLAN.secrets.motive, PLAN.secrets.means, ...PLAN.clues.map((c) => c.meaning)];

  it("keeps the fixed secrets out of every brief before the last chapter", () => {
    const one = started();
    const two = takeAction(one, "follow-ned");
    for (const state of [one, two]) {
      const brief = JSON.stringify(briefFor(state));
      for (const secret of secretTexts) expect(brief).not.toContain(secret);
    }
    expect(briefFor(two).must[0]).toBe(PLAN.actions.find((a) => a.key === "follow-ned")!.outcome);
    expect(briefFor(two).present).toEqual(["Hester Dunn", "Mr. Edmund Lisle", "Ned Kettle"]);
  });

  it("ends early in the chapter the reader is in, not the planned last act", () => {
    const risky: StoryPlan = { ...PLAN, actions: PLAN.actions.map((a) => (a.key === "search-room" ? { ...a, effects: { ...a.effects, danger: 2 } } : a)) };
    const caught = takeAction({ ...started(), plan: risky }, "search-room");
    expect(caught.ending).toBe("caught");
    const brief = briefFor(caught);
    expect(brief.chapter).toEqual({ number: 2, of: 2 });
    expect(brief.setting).toEqual({ place: risky.actions[0].place, time: PLAN.acts[1].time });
    expect(brief.must[0]).toBe(risky.actions[0].outcome);
    expect(brief.must).not.toContain(PLAN.acts[2].beats[0]);
  });

  it("gives the last chapter its ending, the truth and no hook", () => {
    const end = takeAction(takeAction(started(), "ask-lisle"), "accuse-hurd");
    expect(end.ending).toBe("unproven");
    const brief = briefFor(end);
    expect(brief.must.slice(0, 2)).toEqual([PLAN.actions.find((a) => a.key === "accuse-hurd")!.outcome, `Then, because of it: ${PLAN.endings.unproven}`]);
    expect(brief.chapter).toEqual({ number: 3, of: 3 });
  });

  it("tells the truth only when the protagonist solves it, and keeps the failed endings with the protagonist", () => {
    const secrets = [PLAN.secrets.truth, PLAN.secrets.motive, PLAN.secrets.means, ...PLAN.clues.map((c) => c.meaning)];
    const solved = briefFor(takeAction(takeAction(started(), "follow-ned"), "accuse-hurd"));
    expect(solved.must.join(" ")).toContain(PLAN.secrets.truth);
    for (const [first, second] of [["ask-lisle", "accuse-hurd"], ["ask-lisle", "accuse-lisle"], ["ask-lisle", "wait-holmes"], ["search-room", "wait-holmes"]]) {
      const end = takeAction(takeAction(started(), first), second);
      expect(end.ending).not.toBe("solved");
      const brief = briefFor(end);
      for (const secret of secrets) expect(JSON.stringify(brief)).not.toContain(secret);
      expect(brief.must.join(" ")).toContain("does not learn the answer");
      expect(brief.mustNot.join(" ")).toMatch(/never learned/);
      expect(brief.mustNot.join(" ")).toMatch(/out of Hester Dunn's sight/);
    }
  });
});

describe("story store", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
  });
  afterAll(async () => drop());

  it("appends a batch whole or not at all, and keeps the log append-only", async () => {
    const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await expect(appendStoryOperations(db, id, [offer(1, ["follow-ned", "ask-lisle"]), offer(1, ["search-room", "ask-lisle"])], "test")).rejects.toThrow(
      /already offered/,
    );
    expect((await loadStory(db, id)).seq).toBe(1);
    const state = await appendStoryOperations(db, id, [offer(1, ["follow-ned", "ask-lisle"]), { kind: "choice.make", after: 1, action: "ask-lisle" }], "test");
    expect(state.chapter).toBe(2);
    expect(await loadStory(db, id)).toEqual(state);
    await expect(sql`delete from story_operation where story_id = ${id}`.execute(db)).rejects.toThrow(/append-only/);
  });
});
