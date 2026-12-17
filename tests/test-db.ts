import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import pg from "pg";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { migrateToLatest } from "@/src/db/migrate";

/** A fresh, migrated database for one test file. Needs the Compose database running (npm run db:up). */
export async function createTestDb(): Promise<{ db: Db; url: string; drop: () => Promise<void> }> {
  const baseUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const name = `eoo_test_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  const db = createDb(url.toString());
  await migrateToLatest(db);

  return {
    db,
    url: url.toString(),
    drop: async () => {
      await db.destroy();
      const client = new pg.Client({ connectionString: baseUrl });
      await client.connect();
      await client.query(`drop database if exists ${name} with (force)`);
      await client.end();
    },
  };
}

/**
 * The database's clock, for a test's "now": listings are stamped by the database, and a Node clock a few milliseconds
 * behind it would hide the last title written.
 */
export async function databaseNow(db: Db): Promise<Date> {
  const { rows } = await sql<{ now: Date }>`select now() as now`.execute(db);
  return rows[0].now;
}
