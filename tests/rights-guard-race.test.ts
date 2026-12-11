// The rights guard under two connections at once (migration 0039): a book joining a world while an old writer changes the world's
// visibility. Each side runs on its own Postgres connection, outside the pool, so each transaction's locks and snapshots are its own.
// The interleavings are forced, not raced: a side is started only once the other is blocked on the world row's lock.
import { readFileSync } from "node:fs";
import pg from "pg";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";

describe("a book joining a world while its visibility is changed, on two connections", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let url: string;
  let workId: string;

  beforeAll(async () => {
    ({ db, drop, url } = await createTestDb());
    ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "racing-book", rightsBasis: "uploader_confirmed" }));
  });
  afterAll(async () => drop());

  const connect = async () => {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    return client;
  };

  /** Resolves once some backend in this database is waiting on a lock: the other connection has reached the row lock. Bounded. */
  async function waitUntilBlocked(): Promise<void> {
    for (let attempt = 0; attempt < 400; attempt++) {
      const row = await sql<{ n: string }>`select count(*)::text as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(db);
      if (Number(row.rows[0].n) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("the second connection never waited on a lock: the interleaving did not happen");
  }

  const newPrivateWorld = async () => {
    const id = crypto.randomUUID();
    await db.insertInto("world").values({ id, name: `Race ${id.slice(0, 6)}` }).execute();
    return id;
  };
  const visibilityOf = async (id: string) => (await db.selectFrom("world").select("visibility").where("id", "=", id).executeTakeFirstOrThrow()).visibility;
  const sourcesOf = async (id: string) => (await db.selectFrom("world_source").select("work_id").where("world_id", "=", id).execute()).length;

  it("a visibility change that starts before the book's insert commits cannot open the world past that book", async () => {
    const world = await newPrivateWorld();
    const joiner = await connect();
    const writer = await connect();
    try {
      // The book's insert holds the world's shared lock (world_source_rights_guard) until it commits. It is still private, so it is allowed.
      await joiner.query("begin");
      await joiner.query("insert into world_source (world_id, work_id, publication_order, in_world_order) values ($1, $2, 1, 1)", [world, workId]);

      // The old writer's change, autocommit as an old app would send it, must wait for that insert: it cannot look past it.
      const change = writer.query("update world set visibility = 'public' where id = $1", [world]).then(
        () => "opened",
        (error: Error) => error.message,
      );
      await waitUntilBlocked();
      await joiner.query("commit");
      const outcome = await change;

      expect(outcome).toMatch(/rights to every book/);
      expect(await visibilityOf(world)).toBe("private");
      expect(await sourcesOf(world)).toBe(1);
    } finally {
      await joiner.end();
      await writer.end();
    }
  });

  // A REPEATABLE READ transaction keeps the snapshot it began with, so the guard's check cannot see a book that committed after it.
  it("a REPEATABLE READ visibility change cannot open a world past a book that committed after its snapshot", async () => {
    const world = await newPrivateWorld();
    const writer = await connect();
    const joiner = await connect();
    try {
      await writer.query("begin isolation level repeatable read");
      await writer.query("select visibility from world where id = $1", [world]);
      await joiner.query("insert into world_source (world_id, work_id, publication_order, in_world_order) values ($1, $2, 1, 1)", [world, workId]);
      // The premise: this transaction's snapshot predates the book, so its own check could not see it.
      expect((await writer.query("select count(*)::int as n from world_source where world_id = $1", [world])).rows[0].n).toBe(0);

      let outcome = "opened";
      try {
        await writer.query("update world set visibility = 'public' where id = $1", [world]);
        await writer.query("commit");
      } catch (error) {
        outcome = (error as Error).message;
        await writer.query("rollback");
      }
      expect(outcome).toMatch(/could not serialize access due to concurrent update/);
      expect(await visibilityOf(world)).toBe("private");
      expect(await sourcesOf(world)).toBe(1);
    } finally {
      await writer.end();
      await joiner.end();
    }
  });

  it("a REPEATABLE READ book insert cannot join a world that a visibility change opened after its snapshot", async () => {
    // The book is unconfirmed: the join is refused for the snapshot, not for a confirmation that exists.
    expect((await db.selectFrom("work").select("rights_confirmed_at").where("id", "=", workId).executeTakeFirstOrThrow()).rights_confirmed_at).toBeNull();
    const world = await newPrivateWorld();
    const joiner = await connect();
    const writer = await connect();
    try {
      await joiner.query("begin isolation level repeatable read");
      await joiner.query("select visibility from world where id = $1", [world]);
      await writer.query("update world set visibility = 'unlisted' where id = $1", [world]);
      // The premise: this transaction's snapshot predates the change, so it still sees the world private.
      expect((await joiner.query("select visibility from world where id = $1", [world])).rows[0].visibility).toBe("private");

      let outcome = "joined";
      try {
        await joiner.query("insert into world_source (world_id, work_id, publication_order, in_world_order) values ($1, $2, 1, 1)", [world, workId]);
        await joiner.query("commit");
      } catch (error) {
        outcome = (error as Error).message;
        await joiner.query("rollback");
      }
      expect(outcome).toMatch(/could not serialize access due to concurrent update/);
      expect(await visibilityOf(world)).toBe("unlisted");
      expect(await sourcesOf(world)).toBe(0);
    } finally {
      await joiner.end();
      await writer.end();
    }
  });

  it("a visibility change that commits first makes the later book's insert wait, then refuse it", async () => {
    const world = await newPrivateWorld();
    const writer = await connect();
    const joiner = await connect();
    try {
      await writer.query("begin");
      await writer.query("update world set visibility = 'unlisted' where id = $1", [world]);
      const join = joiner.query("insert into world_source (world_id, work_id, publication_order, in_world_order) values ($1, $2, 1, 1)", [world, workId]).then(
        () => "joined",
        (error: Error) => error.message,
      );
      await waitUntilBlocked();
      await writer.query("commit");
      const outcome = await join;

      expect(outcome).toMatch(/not confirmed/);
      expect(await visibilityOf(world)).toBe("unlisted");
      expect(await sourcesOf(world)).toBe(0);
    } finally {
      await writer.end();
      await joiner.end();
    }
  });
});
