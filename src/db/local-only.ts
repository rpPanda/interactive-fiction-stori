// The developer tools (every script of scripts/ that opens a pool but the cloud's: npm run eval, eval:clean, botrun, optimize,
// villain, material, ingest, shelve, record-agent and the rest) work on the local development database and nowhere else: they open
// DATABASE_URL, which a shell that sources scripts/cloud/env.sh (docs/DEPLOY.md) may have pointed at the cloud, and a golden eval
// target deletes the fixture data it built. So each of them calls `lockToLocalDatabase()` first, before an argument is read or a
// pool is opened. It refuses a URL that names another machine, one equal to CLOUD_DATABASE_URL, one that names a known managed
// database anywhere in it, and one the driver would send elsewhere than it reads (the check asks the driver's own parser where it
// would connect, takes every alias of this machine (localhost, 127.0.0.0/8, ::1, 0.0.0.0, ::ffff:127.x) for one when it compares the endpoint with CLOUD_DATABASE_URL's, and refuses a parameter given twice, a list of hosts, a service, a hostaddr, a socket outside the local ones, and
// PGHOST, PGHOSTADDR or PGSERVICE in the environment); and it locks the process: every pool opened after (`createDb`, the service
// layer's and the auth and viewer pools included) is held to the same rule, so no module can open a second pool somewhere else.
// The tools that are meant for the cloud (db:migrate, auth:user, auth:grant, auth:password, cloud:copy, spike:report, report:reading, report:cost, prune:milestones) do not call
// it, and neither do the tests, which make their own databases on this machine (tests/test-db.ts).
import { isIPv6 } from "node:net";
import pg from "pg";

export const DEFAULT_DATABASE_URL = "postgres://eoo:eoo@localhost:54391/eoo";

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

/**
 * An IPv4 address as the resolver the driver goes through reads it (inet_aton): one to four numbers, in decimal, octal (0…) or
 * hex (0x…), the last one filling the bytes that are left, so 127.0.0.1, 127.1, 0x7f.1, 0177.0.0.1 and 2130706433 are one address.
 */
function ipv4Bytes(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^(?:0x[0-9a-f]+|0[0-7]*|[1-9][0-9]*)$/i.test(part)) return null;
    numbers.push(Number(/^0[0-7]+$/.test(part) ? `0o${part.slice(1)}` : part));
  }
  const last = numbers.pop()!;
  if (numbers.some((n) => n > 255) || last >= 256 ** (4 - numbers.length)) return null;
  const bytes = [...numbers];
  for (let i = 4 - numbers.length - 1; i >= 0; i--) bytes.push(Math.floor(last / 256 ** i) % 256);
  return bytes;
}

/** An IPv6 address as its eight 16-bit groups, with an embedded IPv4 tail and `::` expanded, or null. */
function ipv6Groups(host: string): number[] | null {
  const bare = host.replace(/%.*$/, "");
  if (!isIPv6(bare)) return null;
  let text = bare;
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (tail) {
    const v4 = ipv4Bytes(tail[1]);
    if (!v4) return null;
    text = `${text.slice(0, -tail[1].length)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const [head, rest] = text.split("::");
  const front = head ? head.split(":") : [];
  const back = rest === undefined ? [] : rest ? rest.split(":") : [];
  const fill = rest === undefined ? [] : Array<string>(8 - front.length - back.length).fill("0");
  const groups = [...front, ...fill, ...back].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

/** An address that is this machine whatever it is called: 127.0.0.0/8, 0.0.0.0, and in IPv6 ::, ::1 and the IPv4 ones mapped into it. */
const loopbackV4 = (b: number[]) => b[0] === 127 || b.every((n) => n === 0);

export type Canonical = { kind: "loopback" | "socket" | "name"; value: string };

/**
 * A host the driver may be given, in one form per place it names. Every alias of this machine is the one token `loopback`:
 * localhost, 127.0.0.0/8 in any notation, 0.0.0.0, ::, ::1, ::ffff:127.x. Any other address is written one way (dotted decimal for
 * IPv4 and for IPv4 mapped into IPv6, expanded groups for IPv6), a name in lower case without its final dot, a socket as its path.
 */
export function canonicalHost(host: string): Canonical {
  if (host.startsWith("/")) return { kind: "socket", value: host.replace(/\/+$/, "") };
  const bare = host.replace(/^\[(.+)\]$/, "$1").toLowerCase().replace(/\.$/, "");
  if (["localhost", "ip6-localhost", "ip6-loopback"].includes(bare)) return { kind: "loopback", value: "loopback" };
  const v4 = ipv4Bytes(bare);
  if (v4) return loopbackV4(v4) ? { kind: "loopback", value: "loopback" } : { kind: "name", value: v4.join(".") };
  const g = ipv6Groups(bare);
  if (g) {
    const mapped = g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0);
    const tail = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
    if (g.slice(0, 7).every((n) => n === 0) && g[7] <= 1) return { kind: "loopback", value: "loopback" };
    if (mapped && loopbackV4(tail)) return { kind: "loopback", value: "loopback" };
    if (mapped && g[5] === 0xffff) return { kind: "name", value: tail.join(".") };
    return { kind: "name", value: g.map((n) => n.toString(16)).join(":") };
  }
  return { kind: "name", value: bare };
}

const isLocalHost = (host: string) => canonicalHost(host).kind === "loopback";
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

type Endpoint = ReturnType<typeof endpointOf>;

/**
 * Whether two endpoints are one place. A cloud database reached through a tunnel is written with a host that is this machine
 * (localhost:5433/neondb), and the same tunnel is reached as 127.0.0.1:5433, [::1]:5433, 0.0.0.0:5433 and the rest, so the hosts are
 * compared in their canonical form (`canonicalHost`). And because a tunnel to the cloud may be anything on this machine, when
 * the cloud's endpoint is itself on this machine (an address or a socket), any other endpoint on this machine with the same port
 * and database is taken for it. `ports` is the cloud's port, and 5432 too where its URL gives none.
 */
function samePlace(candidate: Endpoint, cloud: Endpoint, ports: number[]): boolean {
  if (candidate.database.toLowerCase() !== cloud.database.toLowerCase() || !ports.includes(candidate.port)) return false;
  // A list of hosts in the cloud's URL is every one of them.
  return cloud.host.split(",").some((h) => {
    const k = canonicalHost(h.trim());
    const c = canonicalHost(candidate.host);
    return k.kind === "name" ? c.kind === "name" && c.value === k.value : c.kind !== "name";
  });
}

/** The ports a URL may be reached on: the one it gives, and the default where it gives none (the environment's PGPORT may be another). */
function portsOf(url: string, where: Endpoint): number[] {
  let explicit = false;
  try {
    const u = new URL(url);
    explicit = u.port !== "" || u.searchParams.has("port");
  } catch {
    // A URL that does not parse gives no port.
  }
  return explicit ? [where.port] : [...new Set([where.port, 5432])];
}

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
    let same = cloudUrl === url;
    try {
      const cloud = endpointOf(cloudUrl);
      same ||= samePlace(where, cloud, portsOf(cloudUrl, cloud));
    } catch {
      // A cloud URL that does not read still may not be the one in use.
    }
    if (same) return refuse("CLOUD_DATABASE_URL");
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
