import type { Kysely, Transaction } from "kysely";
import type { DB } from "@/src/db/types";

// STUB until the BYOK branch lands: its src/keys/store.ts replaces this file at merge (same signatures).
export async function hasReaderKey(_db: Kysely<DB>, _readerId: string): Promise<boolean> {
  return false;
}

export async function moveReaderKeys(_trx: Transaction<DB>, _fromReaderId: string, _toReaderId: string): Promise<void> {}
