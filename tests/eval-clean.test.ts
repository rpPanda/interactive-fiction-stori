import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BOOK, BOOK_FILE, buildEvalWorld } from "@/eval/golden/agent.casting/world";
import { ChroniclerCase, playCase } from "@/eval/golden/agent.chronicler/target";
import { assertLocalDatabase, cleaningUp, cleanEval } from "@/eval/runner/clean";
import { loadGoldenSet } from "@/eval/runner/golden";
import type { Target } from "@/eval/runner/run";
import { buildCaseWorld } from "@/eval/golden/builder.situations/world";
import { sha256 } from "@/src/corpus/parse";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";
import { buildSaltRoad } from "./world-fixture";

// An eval run builds a small world for every case-run and used to leave it in the database, so the author's Worlds list
// filled with "Lantern Keepers (eval)". A run now takes its worlds away, and `npm run eval:clean` the ones a killed run left.

let db: Db;
let drop: () => Promise<void>;
let input: ChroniclerCase;
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  const set = await loadGoldenSet(path.join(process.cwd(), "eval", "golden"), "agent.chronicler");
  input = ChroniclerCase.parse(set.cases[0].input);
});
afterAll(async () => {
  await drop();
});

const fixture = { slug: BOOK, fileSha256: sha256(readFileSync(BOOK_FILE, "utf8")) };
const count = async (table: "world" | "entity" | "story" | "story_chapter" | "reader_world" | "operation" | "work") => Number((await db.selectFrom(table).select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
const state = async () => ({ worlds: await count("world"), entities: await count("entity"), stories: await count("story"), chapters: await count("story_chapter"), readerWorlds: await count("reader_world"), operations: await count("operation") });

describe("a world an eval target builds", () => {
  it("is taken away with all it holds when the run ends, however it ends, and runs side by side do not collide on the book", async () => {
    const other = await buildSaltRoad(db);
    const before = await state();
    const target: Target = {
      id: "test",
      prompts: () => [],
      async run(raw) {
        await playCase(db, input);
        if (raw === "throws") throw new Error("the target threw");
        return { ok: true, output: null, costUsd: 0 };
      },
    };
    const run = cleaningUp(db, target);
    const results = await Promise.allSettled(["a", "b", "c", "throws", "d"].map((c) => run.run(c, { unit: `eval/x/test/${c}/1` })));
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected", "fulfilled"]);
    expect(await state()).toEqual(before);
    // The real world and the book it is made over stay.
    expect(await db.selectFrom("world").select("id").where("id", "=", other.worldId).execute()).toHaveLength(1);
    expect(await db.selectFrom("work").select("id").where("slug", "=", BOOK).execute()).toHaveLength(1);
  });
});

describe("a builder eval case's own world and book", () => {
  const spec = { title: "A Small Case", chapters: [["Ann met Bo at the mill.", "They spoke of the ferry."]], people: [{ name: "Ann", aliases: [], kind: "character" as const }, { name: "Bo", aliases: [], kind: "character" as const }] };

  it("is removed when its run ends, the book with it, and by eval:clean when a run was killed", async () => {
    const before = await state();
    const works = async () => Number((await db.selectFrom("work").select((eb) => eb.fn.countAll().as("n")).where("slug", "like", "eval-%").executeTakeFirstOrThrow()).n);
    const books = await works();
    expect(books).toBe(0);
    await cleaningUp(db, { id: "t", prompts: () => [], run: async () => (await buildCaseWorld(db, spec), { ok: true, output: null, costUsd: 0 }) }).run(null, { unit: "eval/x/t/c/1" });
    expect(await state()).toEqual(before);
    expect(await works()).toBe(books);

    await buildCaseWorld(db, spec);
    await buildCaseWorld(db, spec);
    expect(await works()).toBe(books + 2);
    expect(await cleanEval(db, fixture)).toMatchObject({ worlds: 2 });
    expect(await state()).toEqual(before);
    expect(await works()).toBe(books);
  });
});

describe("eval:clean", () => {
  it("removes the worlds a killed run left, with their stories and reader worlds, and the fixture book, and leaves any other world", async () => {
    const other = await buildSaltRoad(db);
    const before = await state();
    await buildEvalWorld(db);
    await playCase(db, input);
    await playCase(db, input);
    expect((await state()).worlds).toBe(before.worlds + 3);
    expect((await state()).stories).toBe(before.stories + 2);

    expect(await cleanEval(db, fixture)).toEqual({ worlds: 3, works: 1 });
    expect(await state()).toEqual(before);
    expect(await db.selectFrom("world").select("id").where("id", "=", other.worldId).execute()).toHaveLength(1);
    expect(await db.selectFrom("work").select("id").where("slug", "=", BOOK).execute()).toHaveLength(0);
    // Nothing left to remove the second time.
    expect(await cleanEval(db, fixture)).toEqual({ worlds: 0, works: 0 });
  });

  it("keeps the fixture book while a world that is not an eval world reads it", async () => {
    const built = await buildEvalWorld(db);
    const { workId } = await db.selectFrom("world_source").select("work_id as workId").where("world_id", "=", built.worldId).executeTakeFirstOrThrow();
    const kept = crypto.randomUUID();
    await db.insertInto("world").values({ id: kept, name: "Someone's world" }).execute();
    await db.insertInto("world_source").values({ world_id: kept, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    expect(await cleanEval(db, fixture)).toEqual({ worlds: 1, works: 0 });
    expect(await db.selectFrom("work").select("id").where("id", "=", workId).execute()).toHaveLength(1);
  });

  it("refuses the cloud database, and any database that is not on this machine", () => {
    const local = "postgres://eoo:eoo@localhost:54391/eoo";
    expect(() => assertLocalDatabase(local, undefined)).not.toThrow();
    expect(() => assertLocalDatabase("postgres://u:p@127.0.0.1:5432/x", "")).not.toThrow();
    expect(() => assertLocalDatabase("postgres://u:p@ep-cool-12345.neon.tech/neondb", undefined)).toThrow(/refusing to run against ep-cool-12345\.neon\.tech/);
    expect(() => assertLocalDatabase("postgres://u:p@10.0.0.7:5432/eoo", undefined)).toThrow(/refusing/);
    // The cloud database is refused even when it is reached through this machine (a tunnel to the same port and name).
    expect(() => assertLocalDatabase(local, local)).toThrow(/CLOUD_DATABASE_URL/);
    expect(() => assertLocalDatabase("postgres://other:pw@localhost:54391/eoo", local)).toThrow(/CLOUD_DATABASE_URL/);
    expect(() => assertLocalDatabase("not a url", undefined)).toThrow(/not a URL/);
  });
});
