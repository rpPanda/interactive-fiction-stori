import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { mineNames } from "@/src/builder/names/mine";
import { mineWorldNames } from "@/src/builder/names/run";
import { describeOperation } from "@/src/world/describe";
import { currentState } from "@/src/world/edits";
import { appendOperations } from "@/src/world/log";
import { writeProjections } from "@/src/world/projection";
import { apply, emptyWorld, OperationRejected, stateHash } from "@/src/world/reducer";
import { createTestDb } from "./test-db";

// A small Regency cast, with the honorifics the book gives them.
const cast: { name: string; aliases: string[] }[] = [
  { name: "Elizabeth Bennet", aliases: ["Miss Bennet", "Miss Elizabeth", "Lizzy"] },
  { name: "Fitzwilliam Darcy", aliases: ["Mr. Darcy"] },
  { name: "Colonel Fitzwilliam", aliases: [] },
  { name: "Mrs. Bennet", aliases: [] },
  { name: "Lady Catherine de Bourgh", aliases: ["Lady Catherine"] },
  { name: "Sir William Lucas", aliases: ["Sir William"] },
  { name: "Lady Lucas", aliases: [] },
  { name: "John Hamish Watson", aliases: ["Dr. Watson", "Dr. John Watson", "Watson", "J. H. Watson"] },
  { name: "Harold Pell Jr.", aliases: [] },
  // Not names: a title and a place, a possessive, one word with nothing to say which kind it is.
  { name: "the Duke of Omnium", aliases: [] },
  { name: "Mr. Darcy's friend", aliases: [] },
  { name: "Lord Hartley", aliases: [] },
];

describe("name lists", () => {
  it("splits given names from surnames after an honorific, sorts given names by what the book shows, and leaves out what it cannot read", () => {
    expect(mineNames(cast)).toEqual({
      given: { masculine: ["Fitzwilliam", "William"], feminine: ["Catherine", "Elizabeth"], unmarked: ["Hamish", "Harold", "John"] },
      // Colonel Fitzwilliam's surname is also Darcy's given name: both lists have it. Particles stay with the surname.
      surnames: ["Bennet", "Darcy", "Fitzwilliam", "Lucas", "Pell", "Watson", "de Bourgh"],
    });
    expect(mineNames([])).toEqual({ given: { masculine: [], feminine: [], unmarked: [] }, surnames: [] });
  });

  it("is set by an operation that replaces the lists whole, refuses a repeat, and leaves a world without it hashed as before", () => {
    const op = (seq: number, surnames: string[]) => ({ id: randomUUID(), seq, layer: "extracted" as const, actor: "names", proposalId: null, body: { kind: "world.names.set" as const, given: { masculine: ["Tom", "Ann"], feminine: [], unmarked: [] }, surnames } });
    const world = emptyWorld();
    expect(Object.hasOwn(world, "names")).toBe(false);
    const set = apply(world, op(1, ["Gray", "Gray", "Ash"]));
    expect(set.names).toEqual({ given: { masculine: ["Ann", "Tom"], feminine: [], unmarked: [] }, surnames: ["Ash", "Gray"] });
    expect(stateHash(set)).not.toBe(stateHash(world));
    expect(() => apply(set, op(2, ["Ash", "Gray"]))).toThrow(OperationRejected);
    expect(apply(set, op(2, ["Ash"])).names?.surnames).toEqual(["Ash"]);
    expect(describeOperation(op(1, ["Ash"]).body, {})).toBe("Set the name lists: 2 given names and 1 surnames");
  });
});

describe("mining a world's names", () => {
  let db: Db;
  let drop: () => Promise<void>;
  const worldId = randomUUID();

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    await db.insertInto("world").values({ id: worldId, name: "names" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await appendOperations(
      db,
      worldId,
      [...cast, { name: "Netherfield", aliases: [] }].map((c) => ({
        body: { kind: "entity.add" as const, entityId: randomUUID(), entityKind: c.name === "Netherfield" ? ("place" as const) : ("character" as const), name: c.name, description: "", aliases: c.aliases, sourceDivisions: [] },
        layer: "extracted" as const,
        actor: "survey",
      })),
    );
    await writeProjections(db, worldId);
  });
  afterAll(async () => drop());

  const stored = async () => (await db.selectFrom("world_profile").select("names").where("world_id", "=", worldId).executeTakeFirstOrThrow()).names;

  it("stores the lists on the world's profile row, reads only characters, writes nothing for a dry run, and does not store the same lists twice", async () => {
    expect(await stored()).toEqual({});
    const dry = await mineWorldNames(db, { worldId, dryRun: true });
    expect(dry.stored).toBe(false);
    expect(await stored()).toEqual({});
    const first = await mineWorldNames(db, { worldId });
    expect(first).toMatchObject({ characters: cast.length, stored: true, lists: mineNames(cast) });
    expect(await stored()).toEqual(mineNames(cast));
    expect((await mineWorldNames(db, { worldId })).stored).toBe(false);
    expect((await currentState(db, worldId)).names).toEqual(mineNames(cast));
  });
});
