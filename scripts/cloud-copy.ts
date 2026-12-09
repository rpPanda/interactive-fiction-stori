// Usage: CLOUD_DATABASE_URL=postgres://... tsx scripts/cloud-copy.ts --yes [--allow-local]
// Replaces the data of the cloud database with the local one's: migrates the target, truncates it, loads a data-only dump, counts both sides.
// The dump comes from the Compose container's own pg_dump (the host's is older than the server), so the source is always the local default.
import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { migrateToLatest } from "@/src/db/migrate";

const CONTAINER = "edition-of-one-db-1";
const KEPT_TABLES = ["kysely_migration", "kysely_migration_lock"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
// pg_dump 18 brackets its output with these psql 18 commands; older psql rejects them.
const RESTRICT_LINE = /^\\(un)?restrict(\s|$)/;

function endpoint(url: string) {
  const { hostname, port, pathname } = new URL(url);
  const host = hostname === "localhost" ? "127.0.0.1" : hostname;
  return { host, port: port || "5432", database: decodeURIComponent(pathname.slice(1)) };
}

function sameDatabase(a: string, b: string) {
  const [x, y] = [endpoint(a), endpoint(b)];
  return x.host === y.host && x.port === y.port && x.database === y.database;
}

function describe(url: string) {
  return `${new URL(url).hostname}/${endpoint(url).database}`;
}

// The URL reaches psql through the environment, not its command line.
function psqlEnv(url: string): NodeJS.ProcessEnv {
  const u = new URL(url);
  // Nothing inherited may route psql elsewhere than the URL checked above: no PG* variable, no service file.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("PG"))) as NodeJS.ProcessEnv;
  Object.assign(env, {
    PGHOST: u.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
  });
  const sslmode = u.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  const channelBinding = u.searchParams.get("channel_binding");
  if (channelBinding) env.PGCHANNELBINDING = channelBinding;
  const options = u.searchParams.get("options");
  if (options) env.PGOPTIONS = options;
  return env;
}

async function* withoutRestrictLines(chunks: AsyncIterable<Buffer>) {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  for await (const chunk of chunks) {
    const lines = (rest + decoder.write(chunk)).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) if (!RESTRICT_LINE.test(line)) yield `${line}\n`;
  }
  rest += decoder.end();
  if (rest && !RESTRICT_LINE.test(rest)) yield rest;
}

function finished(child: ReturnType<typeof spawn>, secrets: string[]) {
  let stderr = "";
  child.stderr?.on("data", (chunk) => (stderr += chunk));
  return new Promise<{ code: number | null; stderr: string }>((resolve) => {
    const clean = () => secrets.reduce((text, secret) => (secret ? text.split(secret).join("***") : text), stderr).trim();
    child.on("error", (error) => resolve({ code: -1, stderr: error.message }));
    child.on("close", (code) => resolve({ code, stderr: clean() }));
  });
}

async function publicTables(db: Db) {
  const { rows } = await sql<{ table_name: string }>`
    select table_name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`.execute(db);
  return rows.map((r) => r.table_name);
}

async function appliedMigrations(db: Db) {
  const { rows } = await sql<{ name: string }>`select name from kysely_migration order by name`.execute(db);
  return rows.map((r) => r.name);
}

async function countRows(db: Db, table: string) {
  const { rows } = await sql<{ n: string }>`select count(*)::text as n from ${sql.id("public", table)}`.execute(db);
  return rows[0].n;
}

// What a table owner can do without superuser: drop the foreign keys and the user triggers (the append-only guards reject TRUNCATE) around the load, then put them back.
async function loadPlan(db: Db, tables: string[]) {
  const foreignKeys = await sql<{ drop: string; add: string }>`
    select format('alter table %I.%I drop constraint %I', n.nspname, c.relname, k.conname) as drop,
           format('alter table %I.%I add constraint %I %s', n.nspname, c.relname, k.conname, pg_get_constraintdef(k.oid)) as add
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where k.contype = 'f' and k.conparentid = 0 and n.nspname = 'public' and c.relname = any(${tables})
    order by c.relname, k.conname`.execute(db);
  const triggered = await sql<{ table: string }>`
    select format('%I.%I', n.nspname, c.relname) as table
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = any(${tables})
      and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal)
    order by c.relname`.execute(db);
  const each = (rows: string[]) => rows.map((statement) => `${statement};\n`).join("");
  const toggle = (action: string) => each(triggered.rows.map((r) => `alter table ${r.table} ${action} trigger user`));
  const quoted = tables.map((t) => `"${t.replaceAll('"', '""')}"`).join(", ");
  return {
    before: `${each(foreignKeys.rows.map((r) => r.drop))}${toggle("disable")}truncate table ${quoted} restart identity cascade;\n`,
    // The dump empties search_path, and constraint definitions name their tables unqualified.
    after: `set local search_path = public;\n${toggle("enable")}${each(foreignKeys.rows.map((r) => r.add))}`,
  };
}

async function copyData(db: Db, target: string, tables: string[]) {
  const plan = await loadPlan(db, tables);
  const dump = spawn(
    "docker",
    ["exec", CONTAINER, "pg_dump", "-U", "eoo", "-d", "eoo", "--data-only", "--no-owner", "--no-privileges", ...KEPT_TABLES.map((t) => `--exclude-table=${t}`)],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const { PGPASSWORD } = psqlEnv(target);
  const psql = spawn("psql", ["-X", "-v", "ON_ERROR_STOP=1", "--single-transaction", "--quiet", "-f", "-"], {
    env: psqlEnv(target),
    stdio: ["pipe", "ignore", "pipe"],
  });
  const dumped = finished(dump, []);
  const loaded = finished(psql, [PGPASSWORD ?? ""]);
  psql.stdin.on("error", () => {});
  async function* script(chunks: AsyncIterable<Buffer>) {
    yield plan.before;
    yield* withoutRestrictLines(chunks);
    // psql commits what it has when its input ends, so a failed dump must kill it instead.
    if ((await dumped).code !== 0) return void psql.kill("SIGKILL");
    yield plan.after;
  }
  await pipeline(dump.stdout!, script, psql.stdin).catch(() => {});
  const [d, l] = await Promise.all([dumped, loaded]);
  if (l.code !== 0 && l.stderr) throw new Error(`psql load failed (${l.code}): ${l.stderr}`);
  if (d.code !== 0) throw new Error(`pg_dump in ${CONTAINER} failed (${d.code}): ${d.stderr}`);
  if (l.code !== 0) throw new Error(`psql load failed (${l.code})`);
}

async function main() {
  const { values } = parseArgs({ options: { yes: { type: "boolean" }, "allow-local": { type: "boolean" } } });
  const sourceUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const targetUrl = process.env.CLOUD_DATABASE_URL;
  if (!targetUrl) throw new Error("CLOUD_DATABASE_URL is required");
  if (sourceUrl !== DEFAULT_DATABASE_URL) throw new Error(`the source must be the local default database: the dump is taken inside ${CONTAINER}`);
  if (sameDatabase(sourceUrl, targetUrl)) throw new Error("the target is the source");
  if (LOCAL_HOSTS.includes(new URL(targetUrl).hostname) && !values["allow-local"]) throw new Error("the target is a local database; pass --allow-local to use it");
  if (!values.yes) throw new Error(`this replaces all data in ${describe(targetUrl)}; pass --yes to go ahead`);

  const source = createDb(sourceUrl);
  const target = createDb(targetUrl);
  try {
    console.log(`copying ${describe(sourceUrl)} -> ${describe(targetUrl)}`);
    const applied = await migrateToLatest(target);
    console.log(applied.length ? `applied to target: ${applied.join(", ")}` : "target migrations were up to date");

    const sourceMigrations = await appliedMigrations(source);
    const targetMigrations = await appliedMigrations(target);
    if (sourceMigrations.join() !== targetMigrations.join()) {
      throw new Error(`migrations differ before the copy: source has ${sourceMigrations.length}, target has ${targetMigrations.length}`);
    }

    const targetTables = (await publicTables(target)).filter((t) => !KEPT_TABLES.includes(t));
    await copyData(target, targetUrl, targetTables);

    const sourceTables = (await publicTables(source)).filter((t) => !KEPT_TABLES.includes(t));
    const names = [...new Set([...sourceTables, ...targetTables])].sort();
    const rows = [];
    for (const name of names) {
      const from = sourceTables.includes(name) ? await countRows(source, name) : "-";
      const to = targetTables.includes(name) ? await countRows(target, name) : "-";
      rows.push({ name, from, to, ok: from === to });
    }
    const width = Math.max(5, ...rows.map((r) => r.name.length));
    const num = Math.max(6, ...rows.flatMap((r) => [r.from.length, r.to.length]));
    console.log(`${"table".padEnd(width)}  ${"source".padStart(num)}  ${"target".padStart(num)}  ok`);
    for (const r of rows) console.log(`${r.name.padEnd(width)}  ${r.from.padStart(num)}  ${r.to.padStart(num)}  ${r.ok ? "ok" : "MISMATCH"}`);

    const finalMigrations = await appliedMigrations(target);
    const migrationsOk = sourceMigrations.join() === finalMigrations.join();
    console.log(`migrations: source ${sourceMigrations.length}, target ${finalMigrations.length} ${migrationsOk ? "ok" : "MISMATCH"}`);
    if (!migrationsOk || rows.some((r) => !r.ok)) throw new Error("the target does not match the source");
    console.log(`copied ${rows.length} tables`);
  } finally {
    await source.destroy();
    await target.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
