import type { Kysely, Transaction } from "kysely";
import type { DB } from "@/src/db/types";

// STUB until the BYOK branch lands: its src/keys/store.ts replaces this file at merge (same signatures).
export async function hasReaderKey(db: Kysely<DB>, readerId: string): Promise<boolean> {
  void [db, readerId];
  return false;
}

export async function moveReaderKeys(trx: Transaction<DB>, fromReaderId: string, toReaderId: string): Promise<void> {
  void [trx, fromReaderId, toReaderId];
}
