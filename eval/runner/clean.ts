// What an eval run leaves behind, and its removal. The agent targets build a small world (and the chronicler plays a story in
// it) for every case-run, in the database the run is recorded in. A run takes its worlds away when it ends, and the one-off
// `npm run eval:clean` takes away what a run that was killed left, from the local development database only.
import { AsyncLocalStorage } from "node:async_hooks";
import { sql, type RawBuilder } from "kysely";
import type { Db } from "@/src/db";
import type { Target } from "./run";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const placeOf = (url: string) => {
  const u = new URL(url);
  return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
};

/** Refuses a database that is not the local development one: the cloud database, or any host that is not this machine. */
export function assertLocalDatabase(url: string, cloudUrl = process.env.CLOUD_DATABASE_URL) {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("the database URL is not a URL: refusing to clean anything");
  }
  if (cloudUrl && (cloudUrl === url || placeOf(cloudUrl) === placeOf(url))) throw new Error("refusing to run against CLOUD_DATABASE_URL: eval worlds are removed from the local development database only");
  if (!LOCAL_HOSTS.has(host)) throw new Error(`refusing to run against ${host}: eval worlds are removed from the local development database only`);
}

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

/** Deletes the rows of `table` where `where` holds, and first every row of any table that refers to them, by the foreign keys the database declares. */
async function removeRows(db: Db, keys: ForeignKey[], table: string, where: RawBuilder<unknown>, path: string[] = []): Promise<void> {
  for (const key of keys.filter((k) => k.parent === table && k.child !== table && !path.includes(k.child))) {
    const refers = sql`(${sql.raw(key.childColumns.join(", "))}) in (select ${sql.raw(key.parentColumns.join(", "))} from ${sql.raw(table)} where ${where})`;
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

/** Removes worlds and everything that depends on them (entities, facts, operations, stories, reader worlds), and nothing else: the model_call rows of a run are kept. */
export async function deleteWorlds(db: Db, worldIds: string[]): Promise<void> {
  if (worldIds.length) await removeAll(db, "world", sql`id = any(${worldIds}::uuid[])`);
}

const built = new AsyncLocalStorage<{ worlds: Set<string>; works: Set<string> }>();

/** Notes a world an eval target built, so that the run it belongs to removes it when it ends. Outside a run it notes nothing. */
export const builtWorld = (worldId: string) => void built.getStore()?.worlds.add(worldId);
/** Notes a book an eval target ingested for itself (a case's own, under a slug of its own), removed with the run. The shared fixture book is not noted. */
export const builtWork = (workId: string) => void built.getStore()?.works.add(workId);

/** The target, with every world it builds in a run taken away when the run ends, passed, failed or threw. Each run has its own set, so runs side by side do not touch each other's. */
export function cleaningUp(db: Db, target: Target): Target {
  return {
    ...target,
    async run(input, env) {
      const made = { worlds: new Set<string>(), works: new Set<string>() };
      try {
        return await built.run(made, () => target.run(input, env));
      } finally {
        await deleteWorlds(db, [...made.worlds]).catch((e) => console.error(`eval: could not remove the worlds of ${env.unit}:`, e instanceof Error ? e.message : e));
        if (made.works.size) await removeAll(db, "work", sql`id = any(${[...made.works]}::uuid[])`).catch((e) => console.error(`eval: could not remove the books of ${env.unit}:`, e instanceof Error ? e.message : e));
      }
    },
  };
}

/** The fixture book the eval worlds are made over: it is shared by every run, so a run does not remove it, and the cleaning does once no world reads it. */
export interface FixtureWork {
  slug: string;
  fileSha256: string;
}

/** Removes every eval world left in the database (a name ending "(eval)"), and the fixture book when no world reads it any more. Returns what it removed. */
export async function cleanEval(db: Db, fixture: FixtureWork): Promise<{ worlds: number; works: number }> {
  const worlds = await db.selectFrom("world").select("id").where("name", "like", "% (eval)").execute();
  await deleteWorlds(db, worlds.map((w) => w.id));
  const unused = await db
    .selectFrom("work")
    .select("id")
    .where("slug", "=", fixture.slug)
    .where("file_sha256", "=", fixture.fileSha256)
    .where((eb) => eb.not(eb.exists(eb.selectFrom("world_source").select("work_id").whereRef("world_source.work_id", "=", "work.id"))))
    .execute();
  // The books a case wrote for itself (buildCaseWorld: eval-, eight hex digits) that no world reads.
  const own = await db
    .selectFrom("work")
    .select("id")
    .where(sql<boolean>`slug ~ '^eval-[0-9a-f]{8}$'`)
    .where((eb) => eb.not(eb.exists(eb.selectFrom("world_source").select("work_id").whereRef("world_source.work_id", "=", "work.id"))))
    .execute();
  const gone = [...unused, ...own];
  if (gone.length) await removeAll(db, "work", sql`id = any(${gone.map((w) => w.id)}::uuid[])`);
  return { worlds: worlds.length, works: gone.length };
}
