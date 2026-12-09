import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "./types";

export const DEFAULT_DATABASE_URL = "postgres://eoo:eoo@localhost:54391/eoo";

export type Db = Kysely<DB>;

export function createDb(url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL, pool: Omit<pg.PoolConfig, "connectionString"> = {}): Db {
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 10, ...pool }) }),
  });
}
