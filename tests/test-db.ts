import { randomUUID } from "node:crypto";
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
