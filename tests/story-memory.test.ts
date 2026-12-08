import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { acceptFact, acceptFinding } from "@/src/story/memory/record";
import { currentFacts, replayStory, StoryOperationRejected, type Fact, type StoryOperation, type StoryOperationBody } from "@/src/story/state";

const ops = (...bodies: StoryOperationBody[]): StoryOperation[] => bodies.map((body, i) => ({ id: randomUUID(), seq: i + 1, body, actor: "test" }));
const start: StoryOperationBody = { kind: "story.start", plan: PLAN, settings: SETTINGS };
const fact = (id: string, over: Partial<Fact> = {}): Fact => ({
  id,
  subject: "Mr. Josiah Hurd",
  text: "Keeps his day-book in green ink.",
  kind: "detail",
  holder: null,
  cites: [],
  knownToProtagonist: true,
  importance: 2,
  ...over,
});

describe("the ledger", () => {
  it("records each chapter once, retires facts that stop being true, and keeps beliefs tied to their facts", () => {
    const state = replayStory(
      ops(
        start,
        { kind: "fact.record", chapter: 1, facts: [fact("f1"), fact("f2", { subject: "Ned Kettle", text: "Works at Hurd's.", kind: "status" })] },
        { kind: "fact.retire", chapter: 2, id: "f2", by: null },
        { kind: "fact.record", chapter: 2, facts: [fact("f3", { kind: "belief", holder: "Hester Dunn", text: "Ned let the thief in.", cites: ["f1"] })] },
        { kind: "finding.record", chapter: 2, findings: [] },
      ),
    );
    expect(currentFacts(state).map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(state.facts.f2.retiredIn).toBe(2);
    expect(state.recorded).toEqual([1, 2]);
    expect(state.findings[2]).toEqual([]);

    const again = () => replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [] }, { kind: "fact.record", chapter: 1, facts: [] }));
    expect(again).toThrow(/already recorded/);
    const looseBelief = () => replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [fact("f1", { kind: "belief", holder: "Hester Dunn" })] }));
    expect(looseBelief).toThrow(StoryOperationRejected);
    const badCite = () => replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [fact("f1", { cites: ["f9"] })] }));
    expect(badCite).toThrow(/unknown f9/);
  });
});

describe("code's checks on what the recorder and checker propose", () => {
  const names = [SETTINGS.protagonist.name, ...PLAN.cast.map((c) => c.name)];
  const chapter = "Hurd closed the day-book. Outside, the lamplighter Tom Pike went by.";
  const proposed = { subject: "Hurd", text: "Closed his day-book at six.", kind: "event" as const, holder: null, cites: ["f1", "f99"], knownToProtagonist: true, importance: 5 };

  it("keeps facts about people the story or the chapter names, with real citations only", () => {
    expect(acceptFact(proposed, "f2", new Set(["f1"]), names, chapter)).toEqual({ ...fact("f2"), subject: "Hurd", text: "Closed his day-book at six.", kind: "event", cites: ["f1"], importance: 3 });
    expect(acceptFact({ ...proposed, subject: "Tom Pike" }, "f2", new Set(), names, chapter)?.subject).toBe("Tom Pike");
    expect(acceptFact({ ...proposed, subject: "Lady Vane" }, "f2", new Set(), names, chapter)).toBeNull();
    expect(acceptFact({ ...proposed, kind: "belief", holder: "Hester Dunn", cites: ["f99"] }, "f2", new Set(["f1"]), names, chapter)).toBeNull();
  });

  it("keeps a contradiction only when its fact is current and its quote is in the chapter", () => {
    const state = replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [fact("f1")] }));
    const found = { factId: "f1", quote: "Hurd closed the day-book.", explanation: "x" };
    expect(acceptFinding(found, state, chapter)).toEqual({ kind: "contradiction", ...found });
    expect(acceptFinding({ ...found, quote: "Hurd wrote in blue." }, state, chapter)).toBeNull();
    expect(acceptFinding({ ...found, factId: "f7" }, state, chapter)).toBeNull();
  });
});
