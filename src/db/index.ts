import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "./types";

export const DEFAULT_DATABASE_URL = "postgres://eoo:eoo@localhost:54391/eoo";

export type Db = Kysely<DB>;

export function createDb(url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL, pool: Omit<pg.PoolConfig, "connectionString"> = {}): Db {
  // A Worker may not reuse an I/O object created in another request, so there a connection serves one use (Hyperdrive pools).
  const workerd = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
  const connections = new pg.Pool({ connectionString: url, max: 10, ...(workerd ? { maxUses: 1 } : {}), ...pool });
  // An idle connection the database drops (a restart) is reported here; unhandled, it would end the process.
  connections.on("error", (error) => console.error("database connection lost:", error.message));
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool: connections }) });
}
