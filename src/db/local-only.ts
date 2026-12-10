// The developer tools that make paid calls, build fixtures and delete them (npm run eval, eval:clean, botrun, bot-run, optimize,
// villain, material, stress, bench, spike:llm) work on the local development database and nowhere else: they open DATABASE_URL,
// which a shell that sources scripts/cloud/env.sh (docs/DEPLOY.md) may have pointed at the cloud, and a golden eval target
// deletes the fixture data it built. So each of them calls `lockToLocalDatabase()` first, before an argument is read or a pool is
// opened. It refuses a URL that names another machine, one equal to CLOUD_DATABASE_URL, and one that names a known managed
// database anywhere in it; and it locks the process: every pool opened after (`createDb`, the service layer's and the auth and
// viewer pools included) is held to the same rule, so no module can open a second pool somewhere else.
// The tools that are meant for the cloud (db:migrate, auth:grant, cloud:copy) do not call it, and neither do the tests, which make
// their own databases on this machine (tests/test-db.ts).

export const DEFAULT_DATABASE_URL = "postgres://eoo:eoo@localhost:54391/eoo";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
/** Domains of managed databases: a URL that has one anywhere in it is refused, whatever host it seems to name. */
const CLOUD_HOSTS = [
  "neon.tech",
  "neon.build",
  "supabase.co",
  "supabase.com",
  "amazonaws.com",
  "azure.com",
  "planetscale.com",
  "psdb.cloud",
  "cockroachlabs.cloud",
  "aivencloud.com",
  "render.com",
  "railway.app",
  "digitalocean.com",
  "ondigitalocean.com",
  "xata.sh",
  "timescale.com",
  "tsdb.cloud",
  "cloudflare.com",
  "hyperdrive",
];
/** Set by `lockToLocalDatabase`: from then on `createDb` opens a local database only. */
export const LOCK_ENV = "EOO_LOCAL_DATABASE_ONLY";

const placeOf = (url: URL) => `${url.hostname}:${url.port || "5432"}${url.pathname}`;
const isLocalHost = (host: string) => LOCAL_HOSTS.has(host.toLowerCase());

/** Refuses a database that is not on this machine: the cloud database, another host, or a managed database named anywhere in the URL. */
export function assertLocalDatabase(url: string, cloudUrl = process.env.CLOUD_DATABASE_URL): void {
  const refuse = (why: string): never => {
    throw new Error(`refusing to use ${why}: this tool works on the local development database only`);
  };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return refuse("a database URL that is not a URL");
  }
  if (cloudUrl) {
    let cloud: URL | null = null;
    try {
      cloud = new URL(cloudUrl);
    } catch {
      // A cloud URL that does not parse still may not be the one in use.
    }
    if (cloudUrl === url || (cloud && placeOf(cloud) === placeOf(parsed))) return refuse("CLOUD_DATABASE_URL");
  }
  const text = url.toLowerCase();
  const known = CLOUD_HOSTS.find((h) => text.includes(h));
  if (known) return refuse(`a database at ${known}`);
  if (!isLocalHost(parsed.hostname)) return refuse(`${parsed.hostname || "a database with no host"}`);
  // The driver reads ?host= and ?hostaddr= over the host of the URL: a local-looking URL may still connect elsewhere.
  for (const key of ["host", "hostaddr"]) {
    const value = parsed.searchParams.get(key);
    if (value && !isLocalHost(value) && !value.startsWith("/")) return refuse(`${value} (the ${key} of the URL)`);
  }
}

/** The database URL a developer tool uses, DATABASE_URL or the local default, checked. Throws before anything is opened. */
export function localDatabaseUrl(url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL, cloudUrl = process.env.CLOUD_DATABASE_URL): string {
  assertLocalDatabase(url, cloudUrl);
  return url;
}

/**
 * The first call of a developer tool: checks the URL (`localDatabaseUrl`), makes it the process's DATABASE_URL, and locks the
 * process to local databases, so that a pool opened anywhere below (the service layer's `storyDb`, a script's own) cannot be
 * opened on another.
 */
export function lockToLocalDatabase(): string {
  const url = localDatabaseUrl();
  process.env.DATABASE_URL = url;
  process.env[LOCK_ENV] = "1";
  return url;
}
