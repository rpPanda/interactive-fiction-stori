// A cross-process lock for work that must not run twice at once. Server code only.
import { sql } from "kysely";
import type { Db } from "@/src/db";

/**
 * Runs `work` while holding the advisory lock for `key`; null if `wait` is false and another holder has it. The lock is
 * a transaction-level one, held by a transaction opened on a connection of its own and ended after the work, so it also
 * goes if the process dies, and it is safe behind a transaction-mode pooler (Hyperdrive), where a session-level lock
 * could be unlocked on another connection and leak. The transaction does nothing but hold the lock: `work` uses the
 * ordinary db, so what it writes commits at once, whatever becomes of the work; work that must read and write atomically
 * with the lock, or that must not need a second connection while waiters hold the pool's, uses the transaction it is
 * given instead (committed when the work returns, rolled back if it throws). If it throws, the lock is released and the
 * error passes on.
 */
export async function withAdvisoryLock<T>(db: Db, key: string, options: { wait: true }, work: (trx: Db) => Promise<T>): Promise<T>;
export async function withAdvisoryLock<T>(db: Db, key: string, options: { wait: boolean }, work: (trx: Db) => Promise<T>): Promise<T | null>;
export async function withAdvisoryLock<T>(db: Db, key: string, { wait }: { wait: boolean }, work: (trx: Db) => Promise<T>): Promise<T | null> {
  return db.transaction().execute(async (trx) => {
    if (wait) await sql`select pg_advisory_xact_lock(hashtext(${key}))`.execute(trx);
    else if (!(await sql<{ ok: boolean }>`select pg_try_advisory_xact_lock(hashtext(${key})) as ok`.execute(trx)).rows[0]?.ok) return null;
    return work(trx);
  });
}
