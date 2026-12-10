// The developer tools (every script of scripts/ that opens a pool but the cloud's: npm run eval, eval:clean, botrun, optimize,
// villain, material, ingest, shelve, record-agent and the rest) work on the local development database and nowhere else: they open
// DATABASE_URL, which a shell that sources scripts/cloud/env.sh (docs/DEPLOY.md) may have pointed at the cloud, and a golden eval
// target deletes the fixture data it built. So each of them calls `lockToLocalDatabase()` first, before an argument is read or a
// pool is opened. It refuses a URL that names another machine, one equal to CLOUD_DATABASE_URL, one that names a known managed
// database anywhere in it, and one the driver would send elsewhere than it reads (the check asks the driver's own parser where it
// would connect, and refuses a parameter given twice, a list of hosts, a service, a hostaddr, a socket outside the local ones, and
// PGHOST, PGHOSTADDR or PGSERVICE in the environment); and it locks the process: every pool opened after (`createDb`, the service
// layer's and the auth and viewer pools included) is held to the same rule, so no module can open a second pool somewhere else.
// The tools that are meant for the cloud (db:migrate, auth:user, auth:grant, auth:password, cloud:copy, spike:report) do not call
// it, and neither do the tests, which make their own databases on this machine (tests/test-db.ts).
import pg from "pg";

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

/** Directories of the Unix sockets a local server listens on, the only ones allowed: a socket anywhere else may be a forwarded one. */
const SOCKET_DIRS = ["/tmp", "/private/tmp", "/var/run/postgresql", "/run/postgresql", "/var/pgsql_socket", "/private/var/run/postgresql"];

const isLocalHost = (host: string) => LOCAL_HOSTS.has(host.toLowerCase());
const isLocalSocket = (host: string) => host.startsWith("/") && !host.split("/").includes("..") && SOCKET_DIRS.some((dir) => host === dir || host.startsWith(`${dir}/`));
/** One host the driver may connect to: this machine by name, or a socket of a local server. A list of hosts is none. */
const isLocal = (host: string) => isLocalHost(host) || isLocalSocket(host);

/** Environment variables of libpq (and so of the tools that read it) that name the server or another place to find it. */
const ENDPOINT_ENV = ["PGHOST", "PGHOSTADDR"] as const;
const SERVICE_ENV = ["PGSERVICE", "PGSERVICEFILE"] as const;

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * Where the driver would connect: the host, port and database of `new pg.Client` for this URL and pool options, which is the
 * parser and the fallbacks (PGHOST, PGPORT, the pool's own host) the pool of `createDb` uses, so the check cannot see one thing
 * and the connection another. (The parser reads every ?name=value of the URL into the configuration, a later one over an earlier,
 * and a ?host= or ?port= over the URL's own.)
 */
function endpointOf(url: string, pool: Omit<pg.PoolConfig, "connectionString"> = {}): { host: string; port: number; database: string } {
  const client = new pg.Client({ connectionString: url, ...pool });
  return { host: String(client.host ?? ""), port: client.port, database: client.database ?? "" };
}
const placeOf = (e: { host: string; port: number; database: string }) => `${e.host.toLowerCase()}:${e.port}/${e.database}`;

export interface LocalCheckOptions {
  /** The environment the driver would read; the process's. */
  env?: Record<string, string | undefined>;
  /** The options the pool is made with besides the URL. */
  pool?: Omit<pg.PoolConfig, "connectionString">;
}

/**
 * Refuses a database that is not on this machine: the cloud database, another host, a managed database named anywhere in the URL,
 * and any way to be sent elsewhere that the URL or the environment has (a host or port given twice, a list of hosts, a service, a
 * `hostaddr`, PGHOST, PGHOSTADDR, PGSERVICE), however local the rest of it looks.
 */
export function assertLocalDatabase(url: string, cloudUrl = process.env.CLOUD_DATABASE_URL, { env = process.env, pool }: LocalCheckOptions = {}): void {
  const refuse = (why: string): never => {
    throw new Error(`refusing to use ${why}: this tool works on the local development database only`);
  };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return refuse("a database URL that is not a URL");
  }
  // A parameter given twice: the URL parser a reader of the URL uses takes the first, the driver's the last.
  for (const key of new Set(parsed.searchParams.keys())) {
    if (parsed.searchParams.getAll(key).length > 1) return refuse(`a URL that gives ${key} twice`);
  }
  if (parsed.searchParams.has("service")) return refuse("a URL with a service, which names the server elsewhere");
  const hostaddr = parsed.searchParams.get("hostaddr");
  if (hostaddr && !isLocal(hostaddr)) return refuse(`${hostaddr} (the hostaddr of the URL)`);
  for (const name of SERVICE_ENV) if (env[name]) return refuse(`a process with ${name} set, which names the server elsewhere`);
  for (const name of ENDPOINT_ENV) if (env[name] && !isLocal(env[name]!)) return refuse(`${env[name]} (${name} of the environment)`);

  let where: ReturnType<typeof endpointOf>;
  try {
    where = endpointOf(url, pool);
  } catch {
    return refuse("a database URL that the driver cannot read");
  }
  if (cloudUrl) {
    let cloud: string | null = null;
    try {
      cloud = placeOf(endpointOf(cloudUrl));
    } catch {
      // A cloud URL that does not read still may not be the one in use.
    }
    if (cloudUrl === url || (cloud !== null && cloud === placeOf(where))) return refuse("CLOUD_DATABASE_URL");
  }
  const text = url.toLowerCase();
  const known = CLOUD_HOSTS.find((h) => text.includes(h));
  if (known) return refuse(`a database at ${known}`);
  const named = CLOUD_HOSTS.find((h) => where.host.toLowerCase().includes(h));
  if (named) return refuse(`a database at ${named}`);
  if (where.host.includes(",")) return refuse("a list of hosts");
  if (!isLocal(where.host)) return refuse(`${where.host || "a database with no host"} (the host the driver would use)`);
  // The host of the URL itself, which the driver ignores when a ?host= is given, is not another place either.
  const inUrl = decoded(parsed.hostname).replace(/^\[(.+)\]$/, "$1");
  if (inUrl && !isLocal(inUrl)) return refuse(`${inUrl} (the host of the URL)`);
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
