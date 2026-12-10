import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BOOK, buildEvalWorld, EVAL_WORLD_NAME } from "@/eval/golden/agent.casting/world";
import { ChroniclerCase, playCase } from "@/eval/golden/agent.chronicler/target";
import { buildCaseWorld } from "@/eval/golden/builder.situations/world";
import { cleaningUp, cleanEval, createEvalWorld, deleteWorks, deleteWorlds, markEvalWork } from "@/eval/runner/clean";
import { loadGoldenSet } from "@/eval/runner/golden";
import type { Target } from "@/eval/runner/run";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";
import { buildSaltRoad } from "./world-fixture";

// An eval run builds a small world for every case-run and used to leave it in the database, so the author's Worlds list
// filled with "Lantern Keepers (eval)". A run takes its worlds away, and `npm run eval:clean` the ones a killed run left: and
// only the ones a run made, which carry its mark. Nothing is removed by its name.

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

const count = async (table: "world" | "entity" | "story" | "story_chapter" | "reader_world" | "operation" | "work") => Number((await db.selectFrom(table).select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
const state = async () => ({ worlds: await count("world"), entities: await count("entity"), stories: await count("story"), chapters: await count("story_chapter"), readerWorlds: await count("reader_world"), operations: await count("operation") });
const worldNamed = (name: string) => db.selectFrom("world").select(["id", "eval_run"]).where("name", "=", name).execute();
const marked = async () => ({ worlds: (await db.selectFrom("world").select("id").where("eval_run", "is not", null).execute()).length, works: (await db.selectFrom("work").select("id").where("eval_run", "is not", null).execute()).length });

/** A world called like a fixture, and a book with the slug of a case's own, that no run made: no mark on either. */
async function lookalikes() {
  const world = crypto.randomUUID();
  await db.insertInto("world").values({ id: world, name: EVAL_WORLD_NAME }).execute();
  const other = crypto.randomUUID();
  await db.insertInto("world").values({ id: other, name: "Somebody's Case (eval)" }).execute();
  // The slug is the one a case's own book has (eval-, eight hex digits), and no run made the book.
  const { workId } = await ingestBook(db, { raw: "# A Twin\n\n## One\n\nAnn met Bo at the mill.\n", format: "markdown", rightsBasis: "public_domain_us", slug: `eval-${crypto.randomUUID().slice(0, 8)}` });
  return { world, other, workId };
}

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

  it("is made with the mark of the run, and a world called like a fixture that the run did not make is never removed", async () => {
    const twin = await lookalikes();
    const before = await state();
    let seen = "";
    const run = cleaningUp(db, {
      id: "t",
      prompts: () => [],
      async run() {
        const world = await buildEvalWorld(db);
        seen = (await db.selectFrom("world").select("eval_run").where("id", "=", world.worldId).executeTakeFirstOrThrow()).eval_run ?? "";
        return { ok: true, output: null, costUsd: 0 };
      },
    });
    await run.run(null, { unit: "eval/mark/t/c/1" });
    expect(seen).toBe("eval/mark/t/c/1");
    // The run's own world, with the same name as the twin, is gone; the twin and its namesake are there, unmarked.
    expect(await worldNamed(EVAL_WORLD_NAME)).toEqual([{ id: twin.world, eval_run: null }]);
    expect(await state()).toEqual(before);
    // The book of the twin has the slug of a case's own, and no mark: not removed by the run's removal of books, nor by its id.
    await deleteWorks(db, [twin.workId]);
    expect(await db.selectFrom("work").select("id").where("id", "=", twin.workId).execute()).toHaveLength(1);
    await deleteWorlds(db, [twin.world, twin.other]);
    expect(await db.selectFrom("world").select("id").where("id", "in", [twin.world, twin.other]).execute()).toHaveLength(2);
  });

  it("is never removed by the run of another: only the ids a run made are its to remove", async () => {
    let first = "";
    await cleaningUp(db, { id: "a", prompts: () => [], run: async () => ((first = await createEvalWorld(db, "A run's world")), { ok: true, output: null, costUsd: 0 }) }).run(null, { unit: "eval/a/t/c/1" }).catch(() => undefined);
    expect(await db.selectFrom("world").select("id").where("id", "=", first).execute()).toHaveLength(0);
    // A world made outside any run carries the mark "unscoped"; a run that ends does not remove it.
    const loose = await createEvalWorld(db, "Made by a script");
    await cleaningUp(db, { id: "b", prompts: () => [], run: async () => ({ ok: true, output: null, costUsd: 0 }) }).run(null, { unit: "eval/b/t/c/1" });
    expect(await db.selectFrom("world").select("eval_run").where("id", "=", loose).execute()).toEqual([{ eval_run: "unscoped" }]);
    expect(await cleanEval(db)).toMatchObject({ worlds: expect.any(Number) });
    expect(await db.selectFrom("world").select("id").where("id", "=", loose).execute()).toHaveLength(0);
  });
});

describe("a builder eval case's own world and book", () => {
  const spec = { title: "A Small Case", chapters: [["Ann met Bo at the mill.", "They spoke of the ferry."]], people: [{ name: "Ann", aliases: [], kind: "character" as const }, { name: "Bo", aliases: [], kind: "character" as const }] };

  it("is removed when its run ends, the book with it, and by eval:clean when a run was killed", async () => {
    const twin = await lookalikes();
    const before = await state();
    const works = async () => Number((await db.selectFrom("work").select((eb) => eb.fn.countAll().as("n")).where("eval_run", "is not", null).executeTakeFirstOrThrow()).n);
    const books = await works();
    await cleaningUp(db, { id: "t", prompts: () => [], run: async () => (await buildCaseWorld(db, spec), { ok: true, output: null, costUsd: 0 }) }).run(null, { unit: "eval/x/t/c/1" });
    expect(await state()).toEqual(before);
    expect(await works()).toBe(books);

    await buildCaseWorld(db, spec);
    await buildCaseWorld(db, spec);
    expect(await works()).toBe(books + 2);
    expect(await cleanEval(db)).toMatchObject({ worlds: 2 });
    expect(await state()).toEqual(before);
    expect(await works()).toBe(books);
    // The twins, unmarked, are as they were.
    expect(await db.selectFrom("world").select("id").where("id", "in", [twin.world, twin.other]).execute()).toHaveLength(2);
    expect(await db.selectFrom("work").select("id").where("id", "=", twin.workId).execute()).toHaveLength(1);
  });
});

describe("eval:clean", () => {
  it("removes the worlds a killed run left, with their stories and reader worlds, and the fixture book once no world reads it, and leaves any other world", async () => {
    const twin = await lookalikes();
    const other = await buildSaltRoad(db);
    const before = await state();
    await buildEvalWorld(db);
    await playCase(db, input);
    await playCase(db, input);
    expect((await state()).worlds).toBe(before.worlds + 3);
    expect((await state()).stories).toBe(before.stories + 2);
    expect(await marked()).toMatchObject({ worlds: 3, works: 1 });

    expect(await cleanEval(db)).toEqual({ worlds: 3, works: 1 });
    expect(await state()).toEqual(before);
    expect(await marked()).toEqual({ worlds: 0, works: 0 });
    expect(await db.selectFrom("world").select("id").where("id", "in", [other.worldId, twin.world, twin.other]).execute()).toHaveLength(3);
    expect(await db.selectFrom("work").select("id").where("slug", "=", BOOK).execute()).toHaveLength(0);
    // Nothing left to remove the second time.
    expect(await cleanEval(db)).toEqual({ worlds: 0, works: 0 });
  });

  it("keeps the fixture book while a world that is not an eval world reads it, and a book it did not make", async () => {
    const built = await buildEvalWorld(db);
    const { workId } = await db.selectFrom("world_source").select("work_id as workId").where("world_id", "=", built.worldId).executeTakeFirstOrThrow();
    const kept = crypto.randomUUID();
    await db.insertInto("world").values({ id: kept, name: "Someone's world" }).execute();
    await db.insertInto("world_source").values({ world_id: kept, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    expect(await cleanEval(db)).toEqual({ worlds: 1, works: 0 });
    expect(await db.selectFrom("work").select("id").where("id", "=", workId).execute()).toHaveLength(1);

    // The fixture book as an author's own ingest left it: there before any run, so no run marks it, and none removes it.
    await db.deleteFrom("world_source").where("world_id", "=", kept).execute();
    await db.updateTable("work").set({ eval_run: null }).where("id", "=", workId).execute();
    await buildEvalWorld(db);
    expect(await db.selectFrom("work").select("eval_run").where("id", "=", workId).executeTakeFirstOrThrow()).toEqual({ eval_run: null });
    expect(await cleanEval(db)).toMatchObject({ worlds: 1, works: 0 });
    expect(await db.selectFrom("work").select("id").where("id", "=", workId).execute()).toHaveLength(1);
    await markEvalWork(db, workId, { own: false });
    expect(await cleanEval(db)).toEqual({ worlds: 0, works: 1 });
  });
});
