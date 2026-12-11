import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import { confirmFixtureBook } from "./rights-fixture";
import type { Db } from "@/src/db";
import { applyEdits } from "@/src/world/edits";
import { appendOperations } from "@/src/world/log";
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
  await confirmFixtureBook(db, workId);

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
    { kind: "seat.set", seatId: randomUUID(), role: "lodger", at: part(1), text: "A room is wanted for a night", meets: [id.agnes], passages: [para(1, 1)] },
    { kind: "world.rule.set", ruleId: randomUUID(), text: "Nobody answers a knock after dark", binding: "lore", passages: [para(1, 1)] },
    { kind: "world.invariant.set", invariantId: randomUUID(), text: "Agnes Pell keeps the lamps", confirmed: true, passages: [para(1, 1)] },
  ];
  const second = await applyEdits(db, worldId, records, actor);
  expect(second.rejected).toEqual([]);

  return { worldId, id, seq: second.applied[second.applied.length - 1].seq, actor };
}

export const SALT = "the-salt-road";

/**
 * A book whose first chapter has two sections, "Morning" (1.1) and "Evening" (1.2): two parts that share one viewer
 * column. Chapter two holds `filler` paragraphs that match every word of "ferry letter noon".
 */
export async function buildSaltRoad(db: Db, filler = 0) {
  const raw = `# The Salt Road

## One

### Morning

Ana left the cottage at dawn and walked to the ferry. The ferry girl waved.

Her brother Bo waited at the ferry with the letter, and Stranger stood by the rail.

### Evening

By evening Ana knew the letter was forged and said nothing to Bo. The far bank called her Annie and the cottage Saltings.

## Two

The ferry crossed at noon and Bo stayed behind.

${Array.from({ length: filler }, (_, i) => `The ferry carried the letter at noon, trip ${i + 1}.`).join("\n\n")}
`;
  const { workId } = await ingestBook(db, { raw, format: "markdown", rightsBasis: "public_domain_us", title: "The Salt Road" });
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Salt" }).execute();
  await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  await confirmFixtureBook(db, workId);
  const id = {
    ana: randomUUID(),
    bo: randomUUID(),
    ferry: randomUUID(),
    fMorning: randomUUID(),
    fSplit: randomUUID(),
    fEvening: randomUUID(),
    fChapter: randomUUID(),
    fBare: randomUUID(),
    eMorning: randomUUID(),
    eEvening: randomUUID(),
    invariant: randomUUID(),
    rule: randomUUID(),
    tension: randomUUID(),
    stranger: randomUUID(),
    girl: randomUUID(),
    fStranger: randomUUID(),
    fGirl: randomUUID(),
    fStay: randomUUID(),
    uncited: randomUUID(),
    uncitedRule: randomUUID(),
    cottage: randomUUID(),
    weir: randomUUID(),
    fCottage: randomUUID(),
  };
  const [m, e, one, two] = [`${SALT}/1.1`, `${SALT}/1.2`, `${SALT}/1`, `${SALT}/2`];
  const fact = (factId: string, subjectId: string, link: string, objectId: string, at: string, passages: string[], quote: string, until: string | null = null): OperationBody => ({
    kind: "fact.state",
    factId,
    subjectId,
    link,
    objectId,
    at,
    until,
    says: null,
    certainty: "stated",
    status: "accepted",
    note: "",
    passages,
    quote,
  });
  const event = (eventId: string, summary: string, at: string, passages: string[]): OperationBody => ({ kind: "event.add", eventId, at, summary, participants: [id.ana], placeId: id.ferry, told: "now", after: null, placed: false, passages, quote: "" });
  const made = await applyEdits(
    db,
    worldId,
    [
      { kind: "entity.add", entityId: id.ana, entityKind: "character", name: "Ana", description: "Ana, who forges nothing but betrays Bo in the end.", aliases: ["Annie", "Nell"], sourceDivisions: [m] },
      { kind: "entity.add", entityId: id.stranger, entityKind: "character", name: "Stranger", description: "A man in a grey coat.", aliases: [], sourceDivisions: [] },
      { kind: "entity.add", entityId: id.cottage, entityKind: "place", name: "the cottage", description: "Where Ana lives.", aliases: [], sourceDivisions: [m] },
      { kind: "entity.add", entityId: id.weir, entityKind: "place", name: "the weir", description: "A place the book never names.", aliases: [], sourceDivisions: [] },
      { kind: "entity.add", entityId: id.girl, entityKind: "character", name: "The ferry girl", description: "A girl at the landing.", aliases: [], sourceDivisions: [m] },
      { kind: "entity.add", entityId: id.bo, entityKind: "character", name: "Bo", description: "Ana's brother.", aliases: [], sourceDivisions: [e] },
      { kind: "entity.add", entityId: id.ferry, entityKind: "place", name: "the ferry", description: "A crossing.", aliases: [], sourceDivisions: [m] },
      { kind: "sheet.set", entityId: id.ana, field: "summary", text: "She walks to the ferry.", passages: [`${m}/p1`] },
      { kind: "sheet.set", entityId: id.ana, field: "status", text: "knows the letter was forged", passages: [`${e}/p1`] },
      { kind: "sheet.set", entityId: id.ana, field: "age", text: "thirty", passages: [] },
      fact(id.fMorning, id.ana, "located_at", id.ferry, m, [`${m}/p1`], "walked to the ferry"),
      fact(id.fSplit, id.ana, "knows", id.bo, m, [`${m}/p2`, `${e}/p1`], "Her brother Bo waited"),
      fact(id.fEvening, id.bo, "employed_by", id.ana, e, [`${e}/p1`], "said nothing to Bo"),
      fact(id.fChapter, id.ana, "owns", id.ferry, one, [`${e}/p1`], ""),
      fact(id.fBare, id.ana, "parent_of", id.bo, one, [], ""),
      fact(id.fCottage, id.ana, "lives_at", id.cottage, m, [`${m}/p1`], ""),
      fact(id.fStranger, id.stranger, "knows", id.ana, m, [`${m}/p2`], ""),
      fact(id.fGirl, id.girl, "knows", id.bo, m, [`${m}/p2`], ""),
      fact(id.fStay, id.bo, "located_at", id.ferry, m, [`${m}/p2`], "", two),
      event(id.eMorning, "Ana walks to the ferry", m, [`${m}/p1`]),
      event(id.eEvening, "Ana learns the letter is forged", e, [`${e}/p1`]),
      { kind: "world.invariant.set", invariantId: id.invariant, text: "Ana never speaks of the letter", confirmed: true, passages: [`${e}/p1`] },
      { kind: "world.rule.set", ruleId: id.rule, text: "The ferry runs at noon", binding: "lore", passages: [`${two}/p1`] },
      { kind: "tension.set", tensionId: id.tension, nature: "secret", parties: [id.ana, id.bo], stake: "the forged letter", trigger: "Bo asks", from: e, passages: [] },
    ],
    actor,
  );
  expect(made.rejected).toEqual([]);
  // Who the stranger is, and that the ferry girl is Ana, are the author's findings: the log gives no part of the book for either.
  const found = await applyEdits(db, worldId, [{ kind: "entity.persona", personaId: id.stranger, wearerId: id.bo }, { kind: "entity.merge", fromId: id.girl, intoId: id.ana }, { kind: "entity.rename", entityId: id.cottage, name: "Saltings" }], actor);
  expect(found.rejected).toEqual([]);
  // A confirmed fixed fact that cites nothing: an edit cannot make one, an old or extracted record can.
  const loose = await appendOperations(db, worldId, [
    { body: { kind: "world.invariant.set", invariantId: id.uncited, text: "Bo is never named at dusk", confirmed: true, passages: [] }, layer: "extracted", actor },
    { body: { kind: "world.rule.set", ruleId: id.uncitedRule, text: "The ferry never runs at night", binding: "lore", passages: [] }, layer: "extracted", actor },
  ]);
  expect(loose.rejected).toEqual([]);
  return { worldId, id, seq: loose.applied[loose.applied.length - 1].seq, actor, parts: { morning: m, evening: e, one, two } };
}
