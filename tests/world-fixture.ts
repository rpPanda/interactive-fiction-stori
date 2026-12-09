import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";

export const BOOK = "the-lantern-keepers";
export const part = (n: number) => `${BOOK}/${n}`;
export const para = (n: number, i: number) => `${BOOK}/${n}/p${i}`;

const actor = "author:test";

/**
 * A small world over the synthetic book, built from operations only: a cast, facts, events, knowledge, moments and the
 * material around them, in chapters one to three. `later` are operations the test may add afterwards.
 */
export async function buildWorld(db: Db) {
  const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
  await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();

  const id = {
    harrow: randomUUID(),
    agnes: randomUUID(),
    lantern: randomUUID(),
    quell: randomUUID(),
    gull: randomUUID(),
    cole: randomUUID(),
    abe: randomUUID(),
    fHarrowAt: randomUUID(),
    fAgnesLives: randomUUID(),
    fKnows: randomUUID(),
    fClaim: randomUUID(),
    fCole: randomUUID(),
    eArrive: randomUUID(),
    eLedger: randomUUID(),
    eSail: randomUUID(),
    kLearn: randomUUID(),
    kHide: randomUUID(),
    kReveal: randomUUID(),
    kLate: randomUUID(),
    i1: randomUUID(),
    i2: randomUUID(),
    i3: randomUUID(),
    i4: randomUUID(),
  };
  const add = (entityId: string, entityKind: "character" | "place" | "item", name: string, description: string, aliases: string[] = [], sourceDivisions: string[] = []): OperationBody => ({
    kind: "entity.add",
    entityId,
    entityKind,
    name,
    description,
    aliases,
    sourceDivisions,
  });
  const fact = (factId: string, subjectId: string, link: string, objectId: string, at: number, passage: [number, number], quote: string, says: string | null = null): OperationBody => ({
    kind: "fact.state",
    factId,
    subjectId,
    link,
    objectId,
    at: part(at),
    until: null,
    says,
    certainty: "stated",
    status: "accepted",
    note: "",
    passages: [para(...passage)],
    quote,
  });
  const know = (knowledgeId: string, whoId: string, act: "learns" | "reveals" | "conceals", what: string, otherId: string | null, at: number, passage: [number, number]): OperationBody => ({
    kind: "knowledge.record",
    knowledgeId,
    whoId,
    act,
    what,
    otherId,
    at: part(at),
    passages: [para(...passage)],
    quote: "",
    certainty: "stated",
  });
  const event = (eventId: string, summary: string, participants: string[], placeId: string, at: number, passage: [number, number]): OperationBody => ({
    kind: "event.add",
    eventId,
    at: part(at),
    summary,
    participants,
    placeId,
    told: "now",
    after: null,
    placed: false,
    passages: [para(...passage)],
    quote: "",
  });
  const moment = (interactionId: string, fromId: string, towardId: string, at: number, standings: { axis: "trust" | "respect" | "fear"; word: string }[], summary: string, passage: [number, number], quote: string): OperationBody =>
    ({ kind: "relationship.interact", interactionId, fromId, towardId, at: part(at), summary, standings, passages: [para(...passage)], quote, certainty: "stated" }) as OperationBody;

  const cast: OperationBody[] = [
    add(id.harrow, "character", "Captain Harrow", "A captain who comes ashore at dusk.", ["Harrow"], [part(1)]),
    add(id.agnes, "character", "Agnes Pell", "Keeper of the Blue Lantern.", ["Mrs. Pell", "Agnes"], [part(1)]),
    add(id.lantern, "place", "Blue Lantern", "An inn on the harbour steps."),
    add(id.quell, "place", "Quell", "The port the Gull sails from."),
    add(id.gull, "item", "Gull", "A ship."),
    add(id.cole, "character", "Cole", "A deckhand who appears only at the end.", [], [part(3)]),
    add(id.abe, "character", "Abe", "<b>Tall</b> and <script>quiet</script>"),
    { kind: "world.profile.set", field: "period", text: "A harbour town in the 1890s", passages: [] },
    { kind: "world.voice.set", aspect: "tense", text: "Past, close on one person", passages: [para(1, 1)] },
    { kind: "world.rating.set", rating: "teens" },
  ];
  const first = await applyEdits(db, worldId, cast, actor);
  expect(first.rejected).toEqual([]);

  const records: OperationBody[] = [
    { kind: "sheet.set", entityId: id.harrow, field: "summary", text: "A captain home from the sea.", passages: [para(1, 1)] },
    { kind: "sheet.set", entityId: id.harrow, field: "age", text: "about fifty", passages: [] },
    { kind: "sheet.set", entityId: id.harrow, field: "status", text: "sails away at the end", passages: [para(3, 2)] },
    fact(id.fHarrowAt, id.harrow, "located_at", id.lantern, 1, [1, 1], "knocked twice at the door of the Blue Lantern"),
    fact(id.fAgnesLives, id.agnes, "lives_at", id.lantern, 1, [1, 1], "Agnes Pell kept the ledgers and the lamps"),
    fact(id.fKnows, id.agnes, "knows", id.harrow, 2, [2, 3], "Agnes watched him read"),
    fact(id.fClaim, id.harrow, "owns", id.gull, 3, [3, 1], "the Gull had sailed", id.agnes),
    fact(id.fCole, id.cole, "knows", id.harrow, 3, [3, 2], ""),
    event(id.eArrive, "Harrow arrives at the Blue Lantern", [id.harrow, id.agnes], id.lantern, 1, [1, 1]),
    event(id.eLedger, "Harrow finds the ledger entry in his own hand", [id.harrow], id.lantern, 2, [2, 1]),
    event(id.eSail, "The Gull sails from Quell", [id.harrow, id.cole], id.quell, 3, [3, 1]),
    know(id.kReveal, id.agnes, "reveals", "the lamps were never lit", id.harrow, 1, [1, 2]),
    know(id.kLearn, id.harrow, "learns", "the entry was in his own hand", null, 2, [2, 1]),
    know(id.kHide, id.agnes, "conceals", "who brought the ledger in", id.harrow, 2, [2, 3]),
    know(id.kLate, id.harrow, "learns", "the Gull has sailed", null, 3, [3, 1]),
    moment(id.i1, id.agnes, id.harrow, 1, [{ axis: "trust", word: "unsure" }], "She lets him in without a word", [1, 2], "You are late, Harrow"),
    moment(id.i2, id.agnes, id.harrow, 2, [{ axis: "trust", word: "doubts" }, { axis: "fear", word: "uneasy" }], "She watches him read and says nothing", [2, 3], ""),
    moment(id.i3, id.harrow, id.agnes, 2, [{ axis: "respect", word: "respects" }], "He reads on under her eye", [2, 1], ""),
    moment(id.i4, id.agnes, id.harrow, 3, [{ axis: "trust", word: "trusts" }], "She sees him off", [3, 2], ""),
    { kind: "tension.set", tensionId: randomUUID(), nature: "secret", parties: [id.agnes, id.harrow], stake: "who left the ledger", trigger: "Harrow asks", from: part(2), passages: [] },
    { kind: "tension.set", tensionId: randomUUID(), nature: "grievance", parties: [id.harrow, id.cole], stake: "a missing wage", trigger: "the Gull sails", from: part(3), passages: [] },
    { kind: "seat.set", seatId: randomUUID(), role: "lodger", at: part(1), text: "A room is wanted for a night", meets: [id.agnes], passages: [] },
    { kind: "world.rule.set", ruleId: randomUUID(), text: "Nobody answers a knock after dark", binding: "lore", passages: [para(1, 1)] },
    { kind: "world.invariant.set", invariantId: randomUUID(), text: "Agnes Pell keeps the lamps", confirmed: true, passages: [para(1, 1)] },
  ];
  const second = await applyEdits(db, worldId, records, actor);
  expect(second.rejected).toEqual([]);

  return { worldId, id, seq: second.applied[second.applied.length - 1].seq, actor };
}
