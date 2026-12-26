import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "@/src/db";
import { assertLocalDatabase, canonicalHost, localDatabaseUrl, LOCK_ENV, lockToLocalDatabase } from "@/src/db/local-only";

// The developer tools that make paid calls, build fixtures and delete them open the local development database only: a shell
// that sourced scripts/cloud/env.sh has DATABASE_URL (and CLOUD_DATABASE_URL) pointing at the cloud, and a golden eval target
// deletes the fixture data it built. Each tool's first act is to check the URL, before an argument is read or a pool is opened.

const LOCAL = "postgres://eoo:eoo@localhost:54391/eoo";
const CLOUD = "postgres://owner:secret@ep-cool-darkness-123456.eu-central-1.aws.neon.tech/neondb";

/** Nothing in the environment that the driver or libpq would read. */
const CLEAN: Record<string, string | undefined> = {};

describe("which database a developer tool may open", () => {
  it("is one on this machine, by any name for it", () => {
    for (const url of [
      LOCAL,
      "postgres://u:p@127.0.0.1:5432/x",
      "postgres://u:p@[::1]:5432/x",
      "postgresql://localhost/x?sslmode=disable",
      "postgres://u:p@localhost/x?host=/var/run/postgresql",
      "postgres://u:p@localhost/x?host=%2Ftmp",
      "postgres://%2Fvar%2Frun%2Fpostgresql/x",
      "postgres://u:p@localhost/x?hostaddr=127.0.0.1&sslmode=disable&application_name=a",
      "postgres://u:p@localhost:5432/x?host=localhost&port=54391",
    ]) {
      expect(() => assertLocalDatabase(url, undefined, { env: CLEAN }), url).not.toThrow();
      expect(localDatabaseUrl(url, undefined)).toBe(url);
    }
    // The environment that names this machine is no change of endpoint.
    expect(() => assertLocalDatabase(LOCAL, undefined, { env: { PGHOST: "localhost", PGHOSTADDR: "127.0.0.1" } })).not.toThrow();
  });

  it("reads the URL as the driver does: the effective host, port and database, the last of a repeated parameter among them", () => {
    // The premise of the checks below: the driver takes the LAST host of a URL that gives it twice, over the host of the URL.
    const driver = (url: string) => new pg.Client({ connectionString: url }).host;
    expect(driver("postgres://u@localhost/db?host=a.example&host=cloud.example")).toBe("cloud.example");
    expect(driver("postgres://u@localhost/db?host=cloud.example&host=localhost")).toBe("localhost");
    expect(driver("postgres://u@localhost/db?host=cloud.example")).toBe("cloud.example");
    // An empty host is the driver's default, this machine.
    expect(driver("postgres:///eoo")).toBe("localhost");
    expect(() => assertLocalDatabase("postgres:///eoo", undefined, { env: CLEAN })).not.toThrow();
  });

  it("is never the cloud's: another host, a managed database named anywhere in the URL, or CLOUD_DATABASE_URL", () => {
    const refused = (url: string, why: RegExp, cloud: string | undefined = undefined, env = CLEAN) => expect(() => assertLocalDatabase(url, cloud, { env }), url).toThrow(why);
    refused(CLOUD, /refusing to use a database at neon\.tech/);
    refused("postgres://u:p@10.0.0.7:5432/eoo", /refusing to use 10\.0\.0\.7/);
    refused("postgres://u:p@db.example.com/eoo", /refusing to use db\.example\.com/);
    refused("postgres://u:p@db.supabase.co:5432/postgres", /supabase\.co/);
    // The host of the URL is the user's: "localhost@evil" is evil.
    refused("postgres://localhost@db.example.com/eoo", /db\.example\.com/);
    // Equal to CLOUD_DATABASE_URL: the same string, or the same place with other credentials, even if it is on this machine (a tunnel).
    refused(LOCAL, /CLOUD_DATABASE_URL/, LOCAL);
    refused("postgres://other:pw@localhost:54391/eoo", /CLOUD_DATABASE_URL/, LOCAL);
    refused(CLOUD, /CLOUD_DATABASE_URL/, CLOUD);
    refused("not a url", /not a URL/);
    // The secret in the URL is never in the message.
    expect(() => assertLocalDatabase(CLOUD, undefined, { env: CLEAN })).not.toThrow(/secret/);
  });

  it("is never sent elsewhere by a host given twice, in either order, or another way to name the server", () => {
    const refused = (url: string, why: RegExp, env = CLEAN) => expect(() => assertLocalDatabase(url, undefined, { env }), url).toThrow(why);
    // The reviewer's: the first host is local and the last, which the driver uses, is not; and the other way round.
    refused("postgres://u@localhost/db?host=a&host=cloud.example", /gives host twice/);
    refused("postgres://u@localhost/db?host=localhost&host=cloud.example", /gives host twice/);
    refused("postgres://u@localhost/db?host=cloud.example&host=localhost", /gives host twice/);
    refused("postgres://u@localhost/db?port=1&port=2", /gives port twice/);
    refused("postgres://u@localhost/db?hostaddr=127.0.0.1&hostaddr=203.0.113.9", /gives hostaddr twice/);
    refused("postgres://u@localhost/db?dbname=a&dbname=b", /gives dbname twice/);
    refused("postgres://u@localhost/db?sslmode=disable&sslmode=require", /gives sslmode twice/);
    // A parameter that moves the connection by itself.
    refused("postgres://u@localhost/db?host=cloud.example", /the host the driver would use|cloud\.example/);
    refused("postgres://u@localhost/db?host=db.example.com", /db\.example\.com/);
    refused("postgres://u@localhost/db?host=ep-x.neon.tech", /neon\.tech/);
    refused("postgres://u@localhost/db?hostaddr=203.0.113.9", /hostaddr/);
    refused("postgres://u@localhost/db?service=cloud", /service/);
    // Several hosts: in the URL, or in the parameter.
    refused("postgres://localhost,db.example.com/db", /list of hosts|db\.example\.com/);
    refused("postgres://u@localhost,localhost/db", /list of hosts/);
    refused("postgres://u@localhost/db?host=localhost,db.example.com", /list of hosts/);
    // A socket outside the local server's directories, or one that climbs out of them.
    refused("postgres://u@localhost/db?host=/mnt/forwarded", /\/mnt\/forwarded/);
    refused("postgres://u@localhost/db?host=/tmp/../mnt/forwarded", /\.\./);
    refused("postgres://u@localhost/db?host=/tmpx", /\/tmpx/);
  });

  it("is never sent elsewhere by the environment: PGHOST, PGHOSTADDR, PGSERVICE", () => {
    const refused = (env: Record<string, string>, why: RegExp, url = LOCAL) => expect(() => assertLocalDatabase(url, undefined, { env }), JSON.stringify(env)).toThrow(why);
    refused({ PGHOST: "db.example.com" }, /PGHOST/);
    refused({ PGHOST: "ep-x.eu.aws.neon.tech" }, /PGHOST/);
    refused({ PGHOSTADDR: "203.0.113.9" }, /PGHOSTADDR/);
    refused({ PGSERVICE: "cloud" }, /PGSERVICE/);
    refused({ PGSERVICEFILE: "/home/me/.pg_service.conf" }, /PGSERVICEFILE/);
    // A URL with no host takes the driver's from PGHOST; the check sees the same host the driver would.
    const saved = process.env.PGHOST;
    try {
      process.env.PGHOST = "db.example.com";
      expect(() => assertLocalDatabase("postgres:///eoo", undefined, { env: CLEAN })).toThrow(/db\.example\.com/);
      expect(() => assertLocalDatabase("postgres:///eoo", undefined)).toThrow(/PGHOST/);
    } finally {
      if (saved === undefined) delete process.env.PGHOST;
      else process.env.PGHOST = saved;
    }
  });

  it("reads the process's own DATABASE_URL, CLOUD_DATABASE_URL and environment by default", () => {
    const saved = { db: process.env.DATABASE_URL, cloud: process.env.CLOUD_DATABASE_URL };
    try {
      process.env.DATABASE_URL = CLOUD;
      expect(() => localDatabaseUrl()).toThrow(/refusing/);
      process.env.DATABASE_URL = LOCAL;
      process.env.CLOUD_DATABASE_URL = LOCAL;
      expect(() => localDatabaseUrl()).toThrow(/CLOUD_DATABASE_URL/);
    } finally {
      for (const [name, value] of [["DATABASE_URL", saved.db], ["CLOUD_DATABASE_URL", saved.cloud]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

/** Every way of writing this machine, which the resolver and the driver take for it. */
const LOOPBACK_ALIASES = [
  "localhost",
  "LOCALHOST",
  "localhost.",
  "127.0.0.1",
  "127.0.0.2",
  "127.255.255.254",
  "127.1",
  "0x7f.0.0.1",
  "0177.0.0.1",
  "2130706433",
  "0.0.0.0",
  "[::1]",
  "[::]",
  "[0:0:0:0:0:0:0:1]",
  "[0000::0001]",
  "[::ffff:127.0.0.1]",
  "[::ffff:7f00:1]",
  "[::ffff:127.9.9.9]",
  "[::ffff:0.0.0.0]",
  "[0:0:0:0:0:ffff:7f00:1]",
];

describe("a tunnel to the cloud, written any way this machine can be", () => {
  const refusedAs = (candidate: string, cloud: string) => expect(() => assertLocalDatabase(candidate, cloud, { env: CLEAN }), `${candidate} against ${cloud}`).toThrow(/refusing to use CLOUD_DATABASE_URL/);
  const passes = (candidate: string, cloud: string) => expect(() => assertLocalDatabase(candidate, cloud, { env: CLEAN }), `${candidate} against ${cloud}`).not.toThrow();

  it("has one form for every alias of this machine, and another for anything else", () => {
    for (const host of LOOPBACK_ALIASES) expect(canonicalHost(host), host).toEqual({ kind: "loopback", value: "loopback" });
    for (const host of ["128.0.0.1", "126.255.255.255", "10.0.0.1", "[::2]", "[::ffff:128.0.0.1]", "127.0.0.1.example.com", "localhost.example.com", "0.0.0.5", "db.example.com", "08.0.0.1"]) {
      expect(canonicalHost(host).kind, host).toBe("name");
    }
    // An address of another machine has one form too, however it is written.
    const same = ["203.0.113.9", "0xcb.0.0x71.9", "[::ffff:203.0.113.9]", "[::ffff:cb00:7109]", "203.0.113.9."].map((h) => canonicalHost(h));
    for (const c of same) expect(c).toEqual({ kind: "name", value: "203.0.113.9" });
    expect(canonicalHost("DB.Example.COM.")).toEqual({ kind: "name", value: "db.example.com" });
    expect(canonicalHost("/tmp")).toEqual({ kind: "socket", value: "/tmp" });
    expect(canonicalHost("[2001:db8::1]")).toEqual({ kind: "name", value: "2001:db8:0:0:0:0:0:1" });
  });

  it("is the cloud's however the candidate is written, when the cloud's URL says localhost (and the other way round)", () => {
    const cloud = "postgres://owner:pw@localhost:5433/neondb";
    for (const host of LOOPBACK_ALIASES) refusedAs(`postgres://u:p@${host}:5433/neondb`, cloud);
    // In the parameters, which the driver reads over the URL's host and port.
    refusedAs("postgres://u@localhost/neondb?host=127.0.0.5&port=5433", cloud);
    refusedAs("postgres://u@db/neondb?host=%5B::1%5D&port=5433", cloud);
    for (const host of LOOPBACK_ALIASES) refusedAs("postgres://u:p@localhost:5433/neondb", `postgres://owner:pw@${host}:5433/neondb`);
    // Aliases on both sides.
    refusedAs("postgres://u@[::ffff:127.0.0.1]:5433/neondb", "postgres://o@0.0.0.0:5433/neondb");
    // The database's name is compared without regard to case: the safe side.
    refusedAs("postgres://u@127.0.0.1:5433/NeonDB", cloud);
  });

  it("is the cloud's when the cloud's URL gives no port: the default, and the environment's PGPORT, are the same", () => {
    const cloud = "postgres://owner:pw@localhost/neondb";
    refusedAs("postgres://u@127.0.0.1:5432/neondb", cloud);
    refusedAs("postgres://u@[::1]/neondb", cloud);
    refusedAs("postgres://u@0.0.0.0/neondb?port=5432", cloud);
    passes("postgres://u@127.0.0.1:5433/neondb", cloud);
    const saved = process.env.PGPORT;
    try {
      process.env.PGPORT = "5433";
      // The cloud's URL, read here, says 5433; read where PGPORT is not set it says 5432: both are the cloud's.
      refusedAs("postgres://u@127.0.0.1:5432/neondb", cloud);
      refusedAs("postgres://u@127.0.0.1:5433/neondb", cloud);
      passes("postgres://u@127.0.0.1:5434/neondb", cloud);
    } finally {
      if (saved === undefined) delete process.env.PGPORT;
      else process.env.PGPORT = saved;
    }
  });

  it("is conservative when the cloud's URL is on this machine: any endpoint on this machine with its port and database is taken for it, a socket as well", () => {
    const cloud = "postgres://owner:pw@localhost:5433/neondb";
    refusedAs("postgres://u@localhost/neondb?host=/tmp&port=5433", cloud);
    refusedAs("postgres://u@localhost:5433/neondb?host=/var/run/postgresql", cloud);
    refusedAs("postgres://u@127.0.0.1:5433/neondb", "postgres://o@localhost/neondb?host=/tmp&port=5433");
    // A cloud URL with a list of hosts is every one of them.
    refusedAs("postgres://u@127.0.0.1:5433/neondb", "postgres://o@localhost/neondb?host=db.example.com,localhost&port=5433");
  });

  it("is not the cloud when the port or the database is another, whatever the host", () => {
    const cloud = "postgres://owner:pw@localhost:5433/neondb";
    for (const host of LOOPBACK_ALIASES) {
      passes(`postgres://u:p@${host}:54391/neondb`, cloud);
      passes(`postgres://u:p@${host}:5433/eoo`, cloud);
      passes(`postgres://u:p@${host}:54391/eoo`, cloud);
    }
    // The development database as it is, against a tunnel on its own machine's other port.
    passes(LOCAL, "postgres://owner:pw@127.0.0.1:5433/neondb");
    // A cloud on another machine is not the loopback's, nor the loopback its.
    passes(LOCAL, "postgres://owner:pw@db.example.com:54391/eoo");
    // And the very URL is the cloud's when it is the cloud's, as ever.
    refusedAs(LOCAL, LOCAL);
  });
});

describe("a process that locked itself to the local database", () => {
  const saved = { db: process.env.DATABASE_URL, cloud: process.env.CLOUD_DATABASE_URL, lock: process.env[LOCK_ENV] };
  afterEach(() => {
    for (const [name, value] of [["DATABASE_URL", saved.db], ["CLOUD_DATABASE_URL", saved.cloud], [LOCK_ENV, saved.lock]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("opens no pool on another database, wherever the pool is opened: the service layer's and any script's own", async () => {
    delete process.env.CLOUD_DATABASE_URL;
    process.env.DATABASE_URL = LOCAL;
    expect(lockToLocalDatabase()).toBe(LOCAL);
    expect(process.env[LOCK_ENV]).toBe("1");
    expect(() => createDb(CLOUD)).toThrow(/refusing to use a database at neon\.tech/);
    expect(() => createDb("postgres://u:p@db.example.com/eoo")).toThrow(/refusing/);
    await createDb(LOCAL).destroy();
    // A host given twice is refused here as everywhere.
    expect(() => createDb("postgres://u@localhost/db?host=a&host=cloud.example")).toThrow(/gives host twice/);
    // A pool opened from the process's own DATABASE_URL (storyDb, the auth and viewer pools) is the one that was checked.
    process.env.DATABASE_URL = CLOUD;
    expect(() => createDb()).toThrow(/refusing/);
  });

  it("is not a process that did not lock itself: the tests and the cloud tools (db:migrate, auth:grant) open what they are given", async () => {
    delete process.env[LOCK_ENV];
    await createDb(LOCAL).destroy();
    expect(() => createDb("postgres://u:p@localhost:1/none")).not.toThrow();
  });

  it("refuses where it begins: a cloud-looking DATABASE_URL, and a DATABASE_URL equal to CLOUD_DATABASE_URL", () => {
    process.env.DATABASE_URL = CLOUD;
    delete process.env.CLOUD_DATABASE_URL;
    expect(() => lockToLocalDatabase()).toThrow(/refusing/);
    expect(process.env[LOCK_ENV]).toBe(saved.lock);
    process.env.DATABASE_URL = LOCAL;
    process.env.CLOUD_DATABASE_URL = LOCAL;
    expect(() => lockToLocalDatabase()).toThrow(/CLOUD_DATABASE_URL/);
  });
});

// Every script that opens a pool, but the cloud's. A script is found by what it imports, so a new one is held to the rule without
// being added to a list; the cloud's are named, each with the reason it may open the cloud (docs/DEPLOY.md).
const OPENS_A_POOL = /createDb|new Pool|from "pg"|storyDb|viewerDb|lookDb|authDb|@\/src\/story\/service|@\/src\/work|@\/src\/auth\/server|migrateToLatest/;
const CLOUD_TOOLS: Record<string, string> = {
  migrate: "db:migrate is run against the cloud with DATABASE_URL=$CLOUD_DATABASE_URL",
  "auth-grant": "auth:grant is run against the cloud",
  "auth-password": "auth:password is run against the cloud",
  "auth-user": "auth:user makes accounts, in the cloud as well",
  "cloud-copy": "cloud:copy is given its own source and target",
  "spike-report": "spike:report reads the cloud's heartbeats, read-only, from CLOUD_DATABASE_URL",
  "report-reading": "report:reading reads the cloud's reading milestones, read-only, from DATABASE_URL",
  "report-style": "report:style reads the cloud's reading milestones and the kits they were pinned to, read-only, from DATABASE_URL",
  "report-cost": "report:cost reads the cloud's model-call ledger, read-only, from DATABASE_URL",
  "delete-account": "delete-account erases one account on request (docs/AUTH.md), from DATABASE_URL; any target it cannot prove local needs --confirm-host",
  "prune-milestones": "prune:milestones deletes the cloud's reading observations older than the retention (docs/MEASUREMENT.md), from DATABASE_URL",
  "restate-shelf-leads": "restate-shelf-leads is a deliberate operator tool, not a bypass: a dry run by default; --apply or --rollback write only with --confirm-host set to the host:port/database they act on; it loads no cloud credentials itself (DATABASE_URL comes from the operator's shell, and its default is local)",
  "dress-shelf": "dress-shelf is a deliberate, spend-limited operator tool: a dry run by default; --apply and --rollback write only with --confirm-host naming the exact host:port/database; it loads no cloud credentials itself",
  "backfill-tags": "backfill-tags is a deliberate, spend-limited operator tool: dry run by default; --run writes only with --confirm-host naming the exact host:port/database; it loads no cloud credentials itself (DATABASE_URL comes from the operator's shell, and its default is local)",
};
const scripts = readdirSync("scripts").filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3));
const TOOLS = scripts.filter((name) => !(name in CLOUD_TOOLS) && OPENS_A_POOL.test(readFileSync(`scripts/${name}.ts`, "utf8")));

describe("every developer tool that opens a pool", () => {
  it("is found, and is all of them but the cloud's: record-agent, eval-run, botrun, optimize, villain, material, ingest and the rest", () => {
    expect(TOOLS).toEqual(expect.arrayContaining(["eval-run", "eval-clean", "botrun", "bot-run", "optimize", "villain", "material", "spike-llm", "stress", "bench", "record-agent", "ingest", "shelve", "plan-pool", "play"]));
    expect(TOOLS.length).toBeGreaterThan(40);
    for (const cloud of Object.keys(CLOUD_TOOLS)) expect(scripts, cloud).toContain(cloud);
  });

  it("begins with the check: lockToLocalDatabase() is the first statement of its main", () => {
    for (const name of TOOLS) {
      const text = readFileSync(`scripts/${name}.ts`, "utf8");
      const body = text.match(/async function main\(\)(?:\s*:\s*[^{}]+)?\s*\{([\s\S]*)/)?.[1] ?? "";
      const first = body.replace(/^(?:[ \t]*\/\/.*\n|[ \t]*\n)*/, "").split("\n")[0];
      expect(first, name).toMatch(/^  (?:const url = )?lockToLocalDatabase\(\);$/);
    }
  });
});

// Each tool as it is run: the script starts, and its first act is the check. Before it reads an argument, so no argument is needed,
// and before a pool is opened, so what it prints is the refusal and not a connection error.
function run(script: string, env: Record<string, string>): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    execFile("npx", ["tsx", `scripts/${script}.ts`], { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env, NODE_ENV: "test" }, timeout: 90_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

/** Runs the tools a few at a time, so the machine is not made to compile fifty scripts at once. */
async function inBatches<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(work))));
  return out;
}

describe("each developer tool's entry", () => {
  it("refuses a cloud-looking DATABASE_URL before it reads an argument or opens a pool", async () => {
    const results = await inBatches(TOOLS, 16, async (tool) => [tool, await run(tool, { DATABASE_URL: CLOUD })] as const);
    for (const [tool, { code, out }] of results) {
      expect(code, `${tool}: ${out}`).toBe(1);
      expect(out, tool).toMatch(/refusing to use a database at neon\.tech/);
      expect(out, tool).not.toMatch(/ENOTFOUND|ECONNREFUSED|secret/);
    }
  }, 300_000);

  it("refuses a DATABASE_URL that is equal to CLOUD_DATABASE_URL, though it is on this machine", async () => {
    const results = await inBatches(TOOLS, 16, async (tool) => [tool, await run(tool, { DATABASE_URL: LOCAL, CLOUD_DATABASE_URL: LOCAL })] as const);
    for (const [tool, { code, out }] of results) {
      expect(code, `${tool}: ${out}`).toBe(1);
      expect(out, tool).toMatch(/refusing to use CLOUD_DATABASE_URL/);
    }
  }, 300_000);

  it("refuses a host given twice and a PGHOST that names another machine, though DATABASE_URL looks local", async () => {
    const twice = "postgres://u@localhost/db?host=a&host=cloud.example";
    const results = await inBatches(["record-agent", "eval-run", "botrun", "ingest"], 4, async (tool) => [tool, await run(tool, { DATABASE_URL: twice }), await run(tool, { DATABASE_URL: LOCAL, PGHOST: "db.example.com" })] as const);
    for (const [tool, byUrl, byEnv] of results) {
      expect(byUrl.code, `${tool}: ${byUrl.out}`).toBe(1);
      expect(byUrl.out, tool).toMatch(/gives host twice/);
      expect(byEnv.code, `${tool}: ${byEnv.out}`).toBe(1);
      expect(byEnv.out, tool).toMatch(/PGHOST/);
    }
  }, 300_000);
});
