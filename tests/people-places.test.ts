import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import type { EventRow, FactRow } from "@/src/viewer/facts";
import { checkedEntities, mainPeople, peopleChecked, savedLine, sheetLines } from "@/src/viewer/people";
import { gatherFoundThere, numberRanges, ownersOf, placeLinks, possiblySame, type PlaceBrief } from "@/src/viewer/places";
import { describeOperation } from "@/src/world/describe";
import { applyEdits, editHistory, undoBody } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { SHEET_FIELDS, type OperationBody } from "@/src/world/operations";
import { apply, diffStates, OperationRejected, replay, stateHash } from "@/src/world/reducer";
import { createTestDb } from "./test-db";

const actor = "author:test";
const [ann, ben, cass, hall, yard]: string[] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const add = (entityId: string, entityKind: "character" | "place", name: string): OperationBody => ({ kind: "entity.add", entityId, entityKind, name, description: "", aliases: [], sourceDivisions: [] });
const sheet = (entityId: string, field: string, text: string): OperationBody => ({ kind: "sheet.set", entityId, field, text, passages: [] });

describe("checking a page", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  const state = async () => replay(await loadOperations(db, worldId));

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    const made = await applyEdits(
      db,
      worldId,
      [add(ann, "character", "Ann"), add(ben, "character", "Ben"), add(cass, "character", "Cass"), add(hall, "place", "The Hall"), sheet(ann, "summary", "A lamplighter."), sheet(ben, "summary", "A ferryman.")],
      actor,
    );
    expect(made.rejected).toEqual([]);
  });
  afterAll(async () => drop());

  it("is a curator edit, refused twice and for an entity that is not there, and leaves a world without checks as it was", async () => {
    const before = await state();
    expect(before.checked).toBeUndefined();
    const withCheck = apply(before, { id: "x", seq: before.seq + 1, layer: "curator", actor, proposalId: null, body: { kind: "entity.check", entityId: ann } });
    expect(withCheck.checked).toEqual({ [ann]: true });
    expect(stateHash(withCheck)).not.toBe(stateHash(before));
    expect(() => apply(withCheck, { id: "y", seq: withCheck.seq + 1, layer: "curator", actor, proposalId: null, body: { kind: "entity.check", entityId: ann } })).toThrow(/nothing changed/);
    expect(() => apply(before, { id: "z", seq: before.seq + 1, layer: "curator", actor, proposalId: null, body: { kind: "entity.check", entityId: randomUUID() } })).toThrow(OperationRejected);
    const undone = apply(withCheck, { id: "u", seq: withCheck.seq + 1, layer: "curator", actor, proposalId: null, body: { kind: "undo", seq: withCheck.seq, changes: diffStates(before, withCheck) } });
    expect("checked" in undone).toBe(false);
    expect(describeOperation({ kind: "entity.check", entityId: ann }, { [ann]: "Ann" })).toBe("Checked the page of Ann");
  });

  it("is undone by the generic undo, and the cheap read agrees with a replay at every step", async () => {
    const agrees = async () => expect([...(await checkedEntities(db, worldId))].sort()).toEqual(Object.keys((await state()).checked ?? {}).sort());
    const first = await applyEdits(db, worldId, [{ kind: "entity.check", entityId: ann }], actor);
    await applyEdits(db, worldId, [{ kind: "entity.check", entityId: ben }], actor);
    await agrees();
    expect(await checkedEntities(db, worldId)).toEqual(new Set([ann, ben]));

    const undone = await applyEdits(db, worldId, [await undoBody(db, worldId, first.applied[0].seq)], actor);
    expect(undone.rejected).toEqual([]);
    expect(await checkedEntities(db, worldId)).toEqual(new Set([ben]));
    await agrees();

    await applyEdits(db, worldId, [{ kind: "entity.check", entityId: ann }], actor);
    await agrees();
    expect((await editHistory(db, worldId)).entries[0]).toMatchObject({ op: { body: { kind: "entity.check", entityId: ann } }, blocked: null });
  });

  it("gives \"Not quite\" the saved text of a line, read from the world and not from the page", async () => {
    expect(await savedLine(db, worldId, ann, "summary")).toBe("A lamplighter.");
    expect(await savedLine(db, worldId, ann, "fears")).toBeNull();
    expect(await savedLine(db, worldId, ann, "constructor")).toBeNull();
  });

  it("counts a check against the main people: the characters the build wrote a sheet for", async () => {
    const people = await mainPeople(db, worldId);
    expect(people.map((p) => p.name)).toEqual(expect.arrayContaining(["Ann", "Ben"]));
    expect(people.map((p) => p.name)).not.toContain("Cass");
    expect(people.map((p) => p.name)).not.toContain("The Hall");
    // Cass has no sheet, so checking her is no check of a main person.
    await applyEdits(db, worldId, [{ kind: "entity.check", entityId: cass }], actor);
    expect(await peopleChecked(db, worldId)).toEqual({ checked: 2, total: 2 });
  });
});

describe("a sheet's order", () => {
  it("reads who they are first and secrets last for a person, and what it is first for a place", () => {
    expect(sheetLines("character").map(([f]) => f)).toEqual(["summary", "age", "traits", "speech", "wants", "fears", "status", "secrets"]);
    expect(sheetLines("place").map(([f]) => f)).toEqual(["summary", "feel", "contents", "connections"]);
    expect(sheetLines("faction")).toEqual([]);
  });

  it("shows only fields a sheet of that kind has", () => {
    for (const kind of ["character", "place"] as const) {
      for (const [field] of sheetLines(kind)) expect(SHEET_FIELDS[kind] as readonly string[]).toContain(field);
    }
  });
});

const fact = (over: Partial<FactRow>): FactRow => ({
  id: randomUUID(),
  subjectId: ann,
  subject: "Ann",
  link: "lives_at",
  label: "lives at",
  objectId: hall,
  object: "The Hall",
  says: null,
  certainty: "stated",
  status: "accepted",
  note: "",
  from: 3,
  until: null,
  passages: [],
  quote: "",
  ...over,
});
const event = (over: Partial<EventRow>): EventRow => ({
  id: randomUUID(),
  column: 5,
  summary: "A dinner.",
  participants: [],
  place: { id: hall, name: "The Hall" },
  told: "now",
  after: null,
  placed: false,
  passages: [],
  quote: "",
  ...over,
});

describe("who is found at a place", () => {
  const people = new Set([ann, ben, cass]);
  const isPerson = (id: string) => people.has(id);

  it("gathers owners, residents and visitors from facts and events, in the order they first appear", () => {
    const facts = [
      fact({}),
      fact({ subjectId: ben, subject: "Ben", link: "owns", from: 1 }),
      fact({ subjectId: cass, subject: "Cass", link: "located_at", from: 8, until: 9 }),
      fact({ subjectId: randomUUID(), subject: "A lantern", link: "located_at", from: 2 }),
      fact({ subjectId: ben, subject: "Ben", link: "lives_at", from: 1, says: { id: ann, name: "Ann" } }),
      fact({ subjectId: yard, subject: "The Yard", link: "located_at", objectId: hall, from: 0 }),
    ];
    const events = [event({ column: 5, participants: [{ id: cass, name: "Cass" }, { id: ann, name: "Ann" }] }), event({ place: { id: yard, name: "The Yard" }, participants: [{ id: ben, name: "Ben" }] })];
    expect(gatherFoundThere(hall, facts, events, isPerson)).toEqual([
      { id: ben, name: "Ben", roles: ["owner"], parts: [1] },
      { id: ann, name: "Ann", roles: ["lives there"], parts: [3, 5] },
      { id: cass, name: "Cass", roles: ["is there"], parts: [5, 8, 9] },
    ]);
  });

  it("leaves out claims and disputed facts, and names ranges of parts as a person would", () => {
    const facts = [fact({ says: { id: ben, name: "Ben" } }), fact({ subjectId: cass, subject: "Cass", status: "disputed" })];
    expect(gatherFoundThere(hall, facts, [], isPerson)).toEqual([]);
    expect(numberRanges([8, 42, 43, 44, 45, 52, 61, 61])).toBe("8, 42–45, 52, 61");
  });

  it("names who a place belongs to, and where it sits, only from what still holds", () => {
    const facts = [
      fact({ subjectId: ben, subject: "Ben", link: "owns", passages: ["w/1/p2"] }),
      fact({ subjectId: cass, subject: "Cass", link: "owns", until: 4 }),
      fact({ subjectId: hall, subject: "The Hall", link: "part_of", objectId: yard, object: "The Yard", from: 2 }),
      fact({ subjectId: yard, subject: "The Yard", link: "part_of", objectId: hall, object: "The Hall", until: 6 }),
    ];
    expect(ownersOf(hall, facts)).toEqual([{ id: ben, name: "Ben", passages: ["w/1/p2"] }]);
    expect(placeLinks(hall, facts)).toEqual({ within: [{ id: yard, name: "The Yard", from: 2, passages: [] }], parts: [] });
  });
});

describe("two entries that may be one place", () => {
  const brief = (over: Partial<PlaceBrief> & { id: string; name: string }): PlaceBrief => ({ aliases: [], mentions: 1, parent: null, owners: [], ...over });

  it("suggests the same name or one going by the other's, and a place within another with the same owner", () => {
    const [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"];
    const places = [
      brief({ id: a, name: "The Mill", mentions: 9 }),
      brief({ id: b, name: "Mill", mentions: 2 }),
      brief({ id: c, name: "Weir House", aliases: ["the old weir"], mentions: 4 }),
      brief({ id: d, name: "Old Weir", mentions: 1 }),
      brief({ id: e, name: "Gate Lane", mentions: 7, owners: ["x"] }),
      brief({ id: f, name: "The Cottage", mentions: 1, owners: ["x"], parent: e }),
    ];
    const found = possiblySame(places).map((p) => [p.a.id, p.b.id]);
    expect(found).toEqual([
      [a, b],
      [c, d],
      [e, f],
    ]);
  });

  it("does not suggest places that only share a larger place or an owner", () => {
    const places = [
      brief({ id: "a", name: "North Field", owners: ["x"] }),
      brief({ id: "b", name: "South Field", owners: ["z"], parent: "p" }),
      brief({ id: "c", name: "Barn", owners: ["x"] }),
      brief({ id: "d", name: "Well", owners: ["y"], parent: "p" }),
    ];
    expect(possiblySame(places)).toEqual([]);
  });
});
