// Deletes reading observations older than the retention (RETENTION_DAYS, M1 step 4) and prints only how many it removed. The
// operator runs it weekly. It reads DATABASE_URL (the local database when that is unset). Before it deletes anything it prints the
// target to stderr as host:port/database. With DATABASE_URL unset it needs no flag. Any DATABASE_URL that is set, even one on this
// machine (a tunnel to the cloud, say), and any other database, need --confirm-host naming its host exactly.
//   npm run prune:milestones
//   bash -c 'source scripts/cloud/env.sh && DATABASE_URL="${CLOUD_DATABASE_URL:?CLOUD_DATABASE_URL is not set}" npm run prune:milestones -- --confirm-host <host of CLOUD_DATABASE_URL>'
import pg from "pg";
import { createDb, DEFAULT_DATABASE_URL } from "@/src/db";
import { assertLocalDatabase } from "@/src/db/local-only";
import { pruneMilestones } from "@/src/story/milestones";
import { RETENTION_DAYS } from "@/src/story/reading-report";

const USAGE = "prune:milestones takes only --confirm-host <host>";

export type PruneDecision = { ok: true; target: string } | { ok: false; target: string | null; message: string };

/**
 * Whether the prune may run on `url` with these arguments. It reads the URL and the environment and connects to nothing. With no
 * --confirm-host it runs only on the built-in default database while DATABASE_URL is unset: a set one, or any other target, needs
 * the flag, however local it is. "Local" is the rule of src/db/local-only.ts, so a database that is also CLOUD_DATABASE_URL (a
 * tunnel on this machine, say) is not local.
 */
export function pruneTarget(url: string, args: string[], env: Record<string, string | undefined> = process.env): PruneDecision {
  const endpoint = endpointOf(url);
  if (!endpoint) return { ok: false, target: null, message: "DATABASE_URL is not a postgres:// URL" };
  const target = `${endpoint.host}:${endpoint.port}/${endpoint.database}`;
  const confirmed = confirmedHost(args);
  if (confirmed === undefined) return { ok: false, target, message: USAGE };
  if (confirmed !== null && confirmed !== endpoint.host) return { ok: false, target, message: "--confirm-host does not match the target host" };
  if (confirmed === null && env.DATABASE_URL !== undefined) return { ok: false, target, message: `DATABASE_URL is set: rerun with --confirm-host ${endpoint.host}` };
  if (confirmed === null && url !== DEFAULT_DATABASE_URL) return { ok: false, target, message: `the target is not the default database: rerun with --confirm-host ${endpoint.host}` };
  if (confirmed === null && !isLocal(url, env)) return { ok: false, target, message: `the target is not local: rerun with --confirm-host ${endpoint.host}` };
  return { ok: true, target };
}

/** The host --confirm-host names: null when there is no flag, undefined when the arguments are anything else. */
function confirmedHost(args: string[]): string | null | undefined {
  if (args.length === 0) return null;
  return args.length === 2 && args[0] === "--confirm-host" && args[1] !== "" ? args[1] : undefined;
}

function isLocal(url: string, env: Record<string, string | undefined>): boolean {
  try {
    assertLocalDatabase(url, env.CLOUD_DATABASE_URL ?? "", { env });
    return true;
  } catch {
    return false;
  }
}

/** Where the driver would connect, read without connecting; null for anything that is not a postgres:// URL. */
function endpointOf(url: string): { host: string; port: number; database: string } | null {
  if (!/^postgres(ql)?:\/\//i.test(url)) return null;
  try {
    const client = new pg.Client({ connectionString: url });
    return { host: String(client.host), port: Number(client.port), database: String(client.database) };
  } catch {
    return null;
  }
}

async function main() {
  const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const decision = pruneTarget(url, process.argv.slice(2));
  console.error(`prune:milestones target ${decision.target ?? "(none)"}`);
  if (!decision.ok) throw new Error(decision.message);
  const db = createDb(url);
  try {
    console.log(await pruneMilestones(db, { olderThanDays: RETENTION_DAYS }));
  } finally {
    await db.destroy();
  }
}

// Only when run as the script: the tests import pruneTarget (the arrangement of scripts/prose-stats.ts).
if (process.argv[1]?.endsWith("prune-milestones.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
