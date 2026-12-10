// What an eval run leaves behind, and its removal. The agent targets build a small world (and the chronicler plays a story in
// it) for every case-run, in the database the run is recorded in, and the builder targets a book of their own. Every such world
// and book is created with a mark (world.eval_run and work.eval_run, the unit of the run that made it), and only rows that carry
// the mark are ever removed: by the run that made them, when it ends, and by the one-off `npm run eval:clean` for the ones a run
// that was killed left. Nothing is removed by its name or its slug, so a world called like a fixture that no run made is never
// touched. Both tools open the local development database only (src/db/local-only.ts).
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { sql, type RawBuilder } from "kysely";
import type { Db } from "@/src/db";
import type { Target } from "./run";

interface ForeignKey {
  child: string;
  parent: string;
  childColumns: string[];
  parentColumns: string[];
}

async function foreignKeys(db: Pick<Db, "executeQuery">): Promise<ForeignKey[]> {
  const columns = (table: string, numbers: string) => sql`(select array_agg(format('%I', a.attname) order by k.ord) from unnest(${sql.raw(numbers)}) with ordinality as k(num, ord) join pg_attribute a on a.attrelid = ${sql.raw(table)} and a.attnum = k.num)`;
  const { rows } = await sql<{ child: string; parent: string; child_columns: string[]; parent_columns: string[] }>`
    select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent,
      ${columns("c.conrelid", "c.conkey")} as child_columns, ${columns("c.confrelid", "c.confkey")} as parent_columns
    from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`.execute(db as Db);
  return rows.map((r) => ({ child: r.child, parent: r.parent, childColumns: r.child_columns, parentColumns: r.parent_columns }));
}

/**
 * Deletes the rows of `table` where `where` holds, and first every row of any table that refers to them, by the foreign keys the database declares.
 * The one exception is the record of what a model call cost: a builder stage's calls refer to the run (builder_run) that made them, and the run goes
 * with the world, but the calls are what a cost report and an audit read, so they are kept, with the reference taken off.
 */
async function removeRows(db: Db, keys: ForeignKey[], table: string, where: RawBuilder<unknown>, path: string[] = []): Promise<void> {
  for (const key of keys.filter((k) => k.parent === table && k.child !== table && !path.includes(k.child))) {
    const refers = sql`(${sql.raw(key.childColumns.join(", "))}) in (select ${sql.raw(key.parentColumns.join(", "))} from ${sql.raw(table)} where ${where})`;
    if (key.child === "model_call") {
      await sql`update model_call set ${sql.raw(key.childColumns.map((c) => `${c} = null`).join(", "))} where ${refers}`.execute(db);
      continue;
    }
    await removeRows(db, keys, key.child, refers, [...path, table]);
  }
  await sql`delete from ${sql.raw(table)} where ${where}`.execute(db);
}

/**
 * Removes the rows of `table` where `where` holds, and what depends on them. The logs of a world and a story refuse a
 * delete by a trigger (they are append-only); this is the one place that takes them away, so the triggers that guard a
 * delete are off for this transaction (the tables are locked until it ends, so nothing else writes meanwhile).
 */
async function removeAll(db: Db, table: string, where: RawBuilder<unknown>): Promise<void> {
  const keys = await foreignKeys(db);
  await db.transaction().execute(async (trx) => {
    const { rows: guards } = await sql<{ table: string; name: string }>`
      select tgrelid::regclass::text as "table", format('%I', tgname) as name from pg_trigger
      where not tgisinternal and (tgtype & 8) <> 0 and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)`.execute(trx);
    for (const g of guards) await sql`alter table ${sql.raw(g.table)} disable trigger ${sql.raw(g.name)}`.execute(trx);
    await removeRows(trx, keys, table, where);
    for (const g of guards) await sql`alter table ${sql.raw(g.table)} enable trigger ${sql.raw(g.name)}`.execute(trx);
  });
}

/** A work no world reads. */
const unreferenced = sql<boolean>`not exists (select 1 from world_source ws where ws.work_id = work.id)`;

/**
 * Removes worlds, and everything that depends on them (entities, facts, operations, stories, reader worlds), if they carry an eval
 * mark: a world without one is not removed whatever its id or name. The model_call rows of a run are kept.
 */
export async function deleteWorlds(db: Db, worldIds: string[]): Promise<void> {
  if (worldIds.length) await removeAll(db, "world", sql`id = any(${worldIds}::uuid[]) and eval_run is not null`);
}

/** Removes books, if they carry an eval mark and no world reads them: a book without one is not removed, nor one a world still reads. */
export async function deleteWorks(db: Db, workIds: string[]): Promise<void> {
  if (workIds.length) await removeAll(db, "work", sql`id = any(${workIds}::uuid[]) and eval_run is not null and ${unreferenced}`);
}

const runs = new AsyncLocalStorage<{ run: string; worlds: Set<string>; works: Set<string> }>();

/** The mark the fixtures built now carry: the unit of the run that builds them, or "unscoped" outside a run (a test, a script). */
export const evalRunMark = () => runs.getStore()?.run ?? "unscoped";

/** A world an eval target builds: made with the run's mark, and noted so that the run removes it when it ends. */
export async function createEvalWorld(db: Db, name: string): Promise<string> {
  const id = randomUUID();
  await db.insertInto("world").values({ id, name, eval_run: evalRunMark() }).execute();
  runs.getStore()?.worlds.add(id);
  return id;
}

/**
 * Marks a book an eval target has just ingested, so that only a book a run made is ever removed. `own` is for a book that is the
 * run's alone (a case's, under a slug of its own): the run removes it when it ends. The shared fixture book is marked by the run
 * that created it and removed only by eval:clean, once no world reads it. A book that was there before is not touched.
 */
export async function markEvalWork(db: Db, workId: string, { own }: { own: boolean }): Promise<void> {
  await db.updateTable("work").set({ eval_run: evalRunMark() }).where("id", "=", workId).where("eval_run", "is", null).execute();
  if (own) runs.getStore()?.works.add(workId);
}

/** The target, with every world it builds in a run taken away when the run ends, passed, failed or threw. Each run has its own set, so runs side by side do not touch each other's. */
export function cleaningUp(db: Db, target: Target): Target {
  return {
    ...target,
    async run(input, env) {
      const made = { run: env.unit, worlds: new Set<string>(), works: new Set<string>() };
      try {
        return await runs.run(made, () => target.run(input, env));
      } finally {
        await deleteWorlds(db, [...made.worlds]).catch((e) => console.error(`eval: could not remove the worlds of ${env.unit}:`, e instanceof Error ? e.message : e));
        await deleteWorks(db, [...made.works]).catch((e) => console.error(`eval: could not remove the books of ${env.unit}:`, e instanceof Error ? e.message : e));
      }
    },
  };
}

/** Removes every world and book that carries an eval mark (a run that was killed left them), the books once no world reads them. Returns what it removed. */
export async function cleanEval(db: Db): Promise<{ worlds: number; works: number }> {
  const worlds = await db.selectFrom("world").select("id").where("eval_run", "is not", null).execute();
  await deleteWorlds(db, worlds.map((w) => w.id));
  const works = await db.selectFrom("work").select("id").where("eval_run", "is not", null).where(unreferenced).execute();
  await deleteWorks(db, works.map((w) => w.id));
  return { worlds: worlds.length, works: works.length };
}
