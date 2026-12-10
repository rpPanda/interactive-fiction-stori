// The world the agent.casting set casts from: the Lantern Keepers, a small world over the synthetic book
// (fixtures/books/synthetic-small.txt), built from operations only. It is the world tests/world-fixture.ts builds, written
// here without vitest's expect so a run outside the test runner can build it: Captain Harrow, Agnes Pell, Abe and, from
// the third chapter, Cole; one entry seat (a lodger, at the first chapter, who meets Agnes). Synthetic, no real book text.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { createEvalWorld, markEvalWork } from "@/eval/runner/clean";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";

export const BOOK = "the-lantern-keepers";
/** The file the book is ingested from; eval:clean knows the book by its hash. */
export const BOOK_FILE = "fixtures/books/synthetic-small.txt";
/** The name every world built here has: eval:clean removes the worlds that end in it. */
export const EVAL_WORLD_NAME = "Lantern Keepers (eval)";
const part = (n: number) => `${BOOK}/${n}`;
const para = (n: number, i: number) => `${BOOK}/${n}/p${i}`;
const actor = "author:eval";

export interface EvalWorld {
  worldId: string;
  /** Entity IDs by name. */
  people: Record<string, string>;
}

export async function buildEvalWorld(db: Db): Promise<EvalWorld> {
  // Runs side by side all find the book absent and ingest it: the one that loses the race to its slug finds it there on its second try.
  const ingest = () => ingestBook(db, { raw: readFileSync(BOOK_FILE, "utf8"), rightsBasis: "public_domain_us" });
  const book = await ingest().catch((e: { code?: string }) => (e.code === "23505" ? ingest() : Promise.reject(e)));
  const { workId } = book;
  // The run that made the book marks it; a book that was there already (made by another run, or by anyone) is not this run's to mark.
  if (book.status === "created") await markEvalWork(db, workId, { own: false });
  const worldId = await createEvalWorld(db, EVAL_WORLD_NAME);
  await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();

  const id = { harrow: randomUUID(), agnes: randomUUID(), lantern: randomUUID(), quell: randomUUID(), gull: randomUUID(), cole: randomUUID(), abe: randomUUID() };
  const add = (entityId: string, entityKind: "character" | "place" | "item", name: string, description: string, aliases: string[] = [], sourceDivisions: string[] = []): OperationBody => ({
    kind: "entity.add",
    entityId,
    entityKind,
    name,
    description,
    aliases,
    sourceDivisions,
  });
  const fact = (subjectId: string, link: string, objectId: string, at: number, passage: [number, number], quote: string): OperationBody => ({
    kind: "fact.state",
    factId: randomUUID(),
    subjectId,
    link,
    objectId,
    at: part(at),
    until: null,
    says: null,
    certainty: "stated",
    status: "accepted",
    note: "",
    passages: [para(...passage)],
    quote,
  });
  const moment = (fromId: string, towardId: string, at: number, standings: { axis: "trust" | "respect" | "fear"; word: string }[], summary: string, passage: [number, number], quote: string): OperationBody =>
    ({ kind: "relationship.interact", interactionId: randomUUID(), fromId, towardId, at: part(at), summary, standings, passages: [para(...passage)], quote, certainty: "stated" }) as OperationBody;
  const sheet = (entityId: string, field: string, text: string, passage: [number, number] | null): OperationBody => ({ kind: "sheet.set", entityId, field, text, passages: passage ? [para(...passage)] : [] }) as OperationBody;

  const first = await applyEdits(
    db,
    worldId,
    [
      add(id.harrow, "character", "Captain Harrow", "A captain who comes ashore at dusk.", ["Harrow"], [part(1)]),
      add(id.agnes, "character", "Agnes Pell", "Keeper of the Blue Lantern.", ["Mrs. Pell", "Agnes"], [part(1)]),
      add(id.lantern, "place", "Blue Lantern", "An inn on the harbour steps."),
      add(id.quell, "place", "Quell", "The port the Gull sails from."),
      add(id.gull, "item", "Gull", "A ship."),
      add(id.cole, "character", "Cole", "A deckhand who appears only at the end.", [], [part(3)]),
      add(id.abe, "character", "Abe", "Tall and quiet."),
      { kind: "world.profile.set", field: "period", text: "A harbour town in the 1890s", passages: [] },
      { kind: "world.voice.set", aspect: "tense", text: "Past, close on one person", passages: [para(1, 1)] },
      { kind: "world.rating.set", rating: "teens" },
    ],
    actor,
  );
  if (first.rejected.length) throw new Error(`the eval world was refused: ${JSON.stringify(first.rejected)}`);

  const second = await applyEdits(
    db,
    worldId,
    [
      sheet(id.harrow, "summary", "A captain home from the sea.", [1, 1]),
      sheet(id.harrow, "age", "about fifty", null),
      sheet(id.harrow, "status", "sails away at the end", [3, 2]),
      sheet(id.agnes, "summary", "Keeps the ledgers and the lamps; watches everyone who comes in.", [1, 1]),
      sheet(id.agnes, "wants", "to know who brought the ledger", [2, 3]),
      fact(id.harrow, "located_at", id.lantern, 1, [1, 1], "knocked twice at the door of the Blue Lantern"),
      fact(id.agnes, "lives_at", id.lantern, 1, [1, 1], "Agnes Pell kept the ledgers and the lamps"),
      fact(id.agnes, "knows", id.harrow, 2, [2, 3], "Agnes watched him read"),
      fact(id.cole, "knows", id.harrow, 3, [3, 2], ""),
      moment(id.agnes, id.harrow, 1, [{ axis: "trust", word: "unsure" }], "She lets him in without a word", [1, 2], "You are late, Harrow"),
      moment(id.agnes, id.harrow, 2, [{ axis: "trust", word: "doubts" }, { axis: "fear", word: "uneasy" }], "She watches him read and says nothing", [2, 3], ""),
      moment(id.harrow, id.agnes, 2, [{ axis: "respect", word: "respects" }], "He reads on under her eye", [2, 1], ""),
      moment(id.agnes, id.harrow, 3, [{ axis: "trust", word: "trusts" }], "She sees him off", [3, 2], ""),
      { kind: "tension.set", tensionId: randomUUID(), nature: "secret", parties: [id.agnes, id.harrow], stake: "who left the ledger", trigger: "Harrow asks", from: part(2), passages: [] },
      { kind: "tension.set", tensionId: randomUUID(), nature: "grievance", parties: [id.harrow, id.cole], stake: "a missing wage", trigger: "the Gull sails", from: part(3), passages: [] },
      { kind: "seat.set", seatId: randomUUID(), role: "lodger", at: part(1), text: "A room is wanted for a night", meets: [id.agnes], passages: [para(1, 1)] },
    ],
    actor,
  );
  if (second.rejected.length) throw new Error(`the eval world was refused: ${JSON.stringify(second.rejected)}`);
  return { worldId, people: { "Captain Harrow": id.harrow, "Agnes Pell": id.agnes, Cole: id.cole, Abe: id.abe } };
}
