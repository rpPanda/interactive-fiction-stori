import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { EventRow } from "@/src/viewer/facts";
import { storyOrder } from "@/src/viewer/facts";
import { bookGroups, eventCorrection, memoryCounts, storyGroups, UNPLACED } from "@/src/viewer/story";
import type { EventSnapshot } from "@/src/world/operations";
import { apply, diffStates, replay, type WorldState } from "@/src/world/reducer";

const row = (id: string, column: number, told = "now", after: string | null = null, placed = told === "recalled"): EventRow => ({
  id,
  column,
  summary: id,
  participants: [],
  place: null,
  told,
  after,
  placed,
  passages: [],
  quote: "",
});

describe("the story page's grouping", () => {
  // Told in book order: parts 0 to 2. "boyhood" and "visit" are told after the fact; "rumour" is told later but not placed.
  const told = [
    row("arrive", 0),
    row("boyhood", 1, "recalled", null),
    row("letter", 1),
    row("visit", 2, "recalled", "arrive"),
    row("rumour", 2, "recalled", null, false),
    row("leave", 2),
  ];

  it("puts memories where they happen: before the book begins, or with the part of the event they follow", () => {
    expect(storyGroups(told).map((g) => [g.column, g.events.map((e) => e.id)])).toEqual([
      [null, ["boyhood"]],
      [0, ["arrive", "visit"]],
      [1, ["letter"]],
      [2, ["rumour", "leave"]],
    ]);
  });

  it("keeps the book's own order and counts how many memories are placed", () => {
    expect(bookGroups(told).map((g) => [g.column, g.events.map((e) => e.id)])).toEqual([
      [0, ["arrive"]],
      [1, ["boyhood", "letter"]],
      [2, ["visit", "rumour", "leave"]],
    ]);
    expect(memoryCounts(told)).toEqual({ placed: 2, unplaced: 1 });
  });

  it("keeps a memory placed after another memory with the part that one follows", () => {
    const chain = [row("arrive", 0), row("first", 1, "recalled", "arrive"), row("second", 2, "recalled", "first")];
    expect(storyGroups(chain).map((g) => [g.column, g.events.map((e) => e.id)])).toEqual([[0, ["arrive", "first", "second"]]]);
  });
});

describe("moving an event in story order", () => {
  const ids = { arrive: randomUUID(), memory: randomUUID(), leave: randomUUID() };
  const at = (seq: number) => ({ id: randomUUID(), seq, layer: "curator" as const, actor: "t", proposalId: null });
  const snapshot = (summary: string, told: "now" | "recalled", after: string | null, placed: boolean): EventSnapshot => ({
    at: "w/1",
    summary,
    participants: [],
    placeId: null,
    told,
    after,
    placed,
    passages: [],
    quote: "",
  });
  const start = replay([
    { ...at(1), layer: "extracted", body: { kind: "event.add", eventId: ids.arrive, ...snapshot("They arrive.", "now", null, false) } },
    { ...at(2), layer: "extracted", body: { kind: "event.add", eventId: ids.memory, ...snapshot("They remember a summer.", "recalled", null, true) } },
    { ...at(3), layer: "extracted", body: { kind: "event.add", eventId: ids.leave, ...snapshot("They leave.", "now", null, false) } },
  ]);
  const order = (state: WorldState) => storyOrder(Object.entries(state.events).map(([id, e]) => ({ ...row(id, 0, e.told, e.after, e.placed), summary: e.summary }))).map((e) => e.summary);

  it("revises the event's place and the generic undo puts it back", () => {
    expect(order(start)).toEqual(["They remember a summer.", "They arrive.", "They leave."]);
    const moved = apply(start, { ...at(4), body: eventCorrection(start, ids.memory, "They remember a summer.", ids.arrive) });
    expect(order(moved)).toEqual(["They arrive.", "They remember a summer.", "They leave."]);

    const undone = apply(moved, { ...at(5), body: { kind: "undo", seq: 4, changes: diffStates(start, moved) } });
    expect(diffStates(start, undone)).toEqual([]);
  });

  it("leaves a memory unplaced on request, and ignores a place for an event that is not told after the fact", () => {
    expect(eventCorrection(start, ids.memory, "They remember a summer.", UNPLACED)).toMatchObject({ after: null, placed: false });
    expect(eventCorrection(start, ids.arrive, "They get here.", ids.leave)).toMatchObject({ summary: "They get here.", after: null, placed: false });
  });

  it("refuses a place that would make events follow each other in a loop", () => {
    const second = randomUUID();
    const two = apply(start, { ...at(4), body: { kind: "event.add", eventId: second, ...snapshot("They remember a winter.", "recalled", ids.memory, true) } });
    expect(() => apply(two, { ...at(5), body: eventCorrection(two, ids.memory, "They remember a summer.", second) })).toThrow(/loop/);
  });
});
