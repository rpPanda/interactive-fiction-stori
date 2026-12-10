import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import { assertLocalDatabase, DEFAULT_DATABASE_URL, LOCK_ENV } from "./local-only";
import type { DB } from "./types";

export { DEFAULT_DATABASE_URL };

export type Db = Kysely<DB>;

export function createDb(url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL, pool: Omit<pg.PoolConfig, "connectionString"> = {}): Db {
  // A developer tool that locked the process to the local database (local-only.ts) opens no other, whichever module opens it.
  if (process.env[LOCK_ENV] === "1") assertLocalDatabase(url, process.env.CLOUD_DATABASE_URL, { pool });
  // A Worker may not reuse an I/O object created in another request, so there a connection serves one use (Hyperdrive pools).
  const workerd = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
  const connections = new pg.Pool({ connectionString: url, max: 10, ...(workerd ? { maxUses: 1 } : {}), ...pool });
  // An idle connection the database drops (a restart) is reported here; unhandled, it would end the process.
  connections.on("error", (error) => console.error("database connection lost:", error.message));
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool: connections }) });
}
