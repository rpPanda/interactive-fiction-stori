// Server code only. What moves from an anonymous reader to an account on sign-in or sign-up (docs/AUTH.md section 4A).
import type { Transaction } from "kysely";
import type { Db } from "@/src/db";
import type { DB } from "@/src/db/types";
import { moveReaderKeys } from "@/src/keys/store";
import { moveReaderWorlds } from "@/src/world/reader-world";

/**
 * The one list of everything an anonymous reader owns that moves to the account. Every session that gives anonymous
 * readers something server-side appends its mover here (each idempotent: a second run finds nothing to move), so the
 * whole move is one transaction that commits or rolls back together.
 */
export async function mergeAnonymousInto(trx: Transaction<DB>, anonId: string, userId: string): Promise<void> {
  await moveReaderKeys(trx, anonId, userId);
  await moveReaderWorlds(trx, anonId, userId);
}

export type ClaimOutcome = "moved" | "failed";

/**
 * Runs the move in one transaction. Never throws: a failure leaves the account signed in and the anonymous cookie in
 * place for the next sign-in to retry, and is logged by account id and outcome only.
 */
export async function claimAnonymous(db: Db, anonId: string, userId: string): Promise<ClaimOutcome> {
  try {
    await db.transaction().execute((trx) => mergeAnonymousInto(trx, anonId, userId));
    return "moved";
  } catch (error) {
    console.error("anonymous move failed", { user: userId, outcome: "rolled back", error: error instanceof Error ? error.name : "unknown" });
    return "failed";
  }
}
