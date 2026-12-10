import { execFile } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "@/src/db";
import { assertLocalDatabase, localDatabaseUrl, LOCK_ENV, lockToLocalDatabase } from "@/src/db/local-only";

// The developer tools that make paid calls, build fixtures and delete them open the local development database only: a shell
// that sourced scripts/cloud/env.sh has DATABASE_URL (and CLOUD_DATABASE_URL) pointing at the cloud, and a golden eval target
// deletes the fixture data it built. Each tool's first act is to check the URL, before an argument is read or a pool is opened.

const LOCAL = "postgres://eoo:eoo@localhost:54391/eoo";
const CLOUD = "postgres://owner:secret@ep-cool-darkness-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require";

describe("which database a developer tool may open", () => {
  it("is one on this machine, by any name for it", () => {
    for (const url of [LOCAL, "postgres://u:p@127.0.0.1:5432/x", "postgres://u:p@[::1]:5432/x", "postgresql://localhost/x?sslmode=disable", "postgres://u:p@localhost/x?host=/var/run/postgresql"]) {
      expect(() => assertLocalDatabase(url, undefined), url).not.toThrow();
      expect(localDatabaseUrl(url, undefined)).toBe(url);
    }
  });

  it("is never the cloud's: another host, a managed database named anywhere in the URL, a host the driver would read from the query, or CLOUD_DATABASE_URL", () => {
    expect(() => assertLocalDatabase(CLOUD, undefined)).toThrow(/refusing to use a database at neon\.tech/);
    expect(() => assertLocalDatabase("postgres://u:p@10.0.0.7:5432/eoo", undefined)).toThrow(/refusing to use 10\.0\.0\.7/);
    expect(() => assertLocalDatabase("postgres://u:p@db.example.com/eoo", undefined)).toThrow(/refusing to use db\.example\.com/);
    expect(() => assertLocalDatabase("postgres:///eoo", undefined)).toThrow(/refusing/);
    // The URL says localhost; the driver reads ?host= over it, and the user may be called anything.
    expect(() => assertLocalDatabase("postgres://u:p@localhost/eoo?host=ep-x.neon.tech", undefined)).toThrow(/neon\.tech/);
    expect(() => assertLocalDatabase("postgres://u:p@localhost/eoo?host=db.example.com", undefined)).toThrow(/the host of the URL/);
    expect(() => assertLocalDatabase("postgres://u:p@localhost/eoo?hostaddr=203.0.113.9", undefined)).toThrow(/hostaddr/);
    expect(() => assertLocalDatabase("postgres://u:p@db.supabase.co:5432/postgres", undefined)).toThrow(/supabase\.co/);
    // Equal to CLOUD_DATABASE_URL: the same string, or the same place with other credentials, even if it is on this machine (a tunnel).
    expect(() => assertLocalDatabase(LOCAL, LOCAL)).toThrow(/CLOUD_DATABASE_URL/);
    expect(() => assertLocalDatabase("postgres://other:pw@localhost:54391/eoo", LOCAL)).toThrow(/CLOUD_DATABASE_URL/);
    expect(() => assertLocalDatabase(CLOUD, CLOUD)).toThrow(/CLOUD_DATABASE_URL/);
    expect(() => assertLocalDatabase("not a url", undefined)).toThrow(/not a URL/);
    // The secret in the URL is never in the message.
    expect(() => assertLocalDatabase(CLOUD, undefined)).not.toThrow(/secret/);
    // The check reads the process's own DATABASE_URL and CLOUD_DATABASE_URL by default.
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

// Each tool as it is run: the script starts, and its first act is the check. Before it reads an argument, so no argument is needed,
// and before a pool is opened, so what it prints is the refusal and not a connection error.
const TOOLS = ["eval-run", "eval-clean", "botrun", "bot-run", "optimize", "villain", "material", "spike-llm", "stress", "bench"];

function run(script: string, env: Record<string, string>): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    execFile("npx", ["tsx", `scripts/${script}.ts`], { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env, NODE_ENV: "test" }, timeout: 90_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

describe("each developer tool's entry", () => {
  it("refuses a cloud-looking DATABASE_URL before it reads an argument or opens a pool", async () => {
    const results = await Promise.all(TOOLS.map(async (tool) => [tool, await run(tool, { DATABASE_URL: CLOUD })] as const));
    for (const [tool, { code, out }] of results) {
      expect(code, `${tool}: ${out}`).toBe(1);
      expect(out, tool).toMatch(/refusing to use a database at neon\.tech/);
      expect(out, tool).not.toMatch(/ENOTFOUND|ECONNREFUSED|secret/);
    }
  }, 180_000);

  it("refuses a DATABASE_URL that is equal to CLOUD_DATABASE_URL, though it is on this machine", async () => {
    const results = await Promise.all(TOOLS.map(async (tool) => [tool, await run(tool, { DATABASE_URL: LOCAL, CLOUD_DATABASE_URL: LOCAL })] as const));
    for (const [tool, { code, out }] of results) {
      expect(code, `${tool}: ${out}`).toBe(1);
      expect(out, tool).toMatch(/refusing to use CLOUD_DATABASE_URL/);
    }
  }, 180_000);
});
