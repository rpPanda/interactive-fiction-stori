// Running work as the reader whose key pays for it. The key is opened here and lives only in the scope object the work
// runs inside; it is never returned, queued, logged or put in an error. Server code only.
import type { Db } from "@/src/db";
import { BuildBudget, BuildHalt, withBudget } from "@/src/llm/budget";
import { withKeyScope, withReader } from "@/src/llm/scope";
import { readerMonthSpend } from "@/src/llm/spend";
import { openReaderKey } from "./store";

/** Who is behind a piece of work: the reader whose action began it (whether or not they have a key), and whose own key pays, if one does. */
export interface Who {
  readerId: string | null;
  keyOwner: string | null;
}

export const NOBODY: Who = { readerId: null, keyOwner: null };

export interface Payer {
  /** The reader whose action caused the work, for the site's per-reader limit and for recording; null for work with no reader. */
  readerId: string | null;
  /** True when the work runs on a reader's own key; false for the site's. */
  readerPaid: boolean;
  /** True when the reader's own monthly limit is already reached: nothing more should be started on their key. */
  capReached(): Promise<boolean>;
  /** Runs the work in the key's scope (and under the reader's monthly limit, if they set one); just runs it for the site. */
  run<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * Who pays for work owned by `ownerId`: their saved key when it can be opened, else the site (a key that was deleted
 * or cannot be read puts the work back on the site's keys and budget). `readerId` is the reader whose action caused the
 * work, recorded on every call it makes. `cap: false` leaves the reader's monthly limit to the caller, for work that has
 * a limit of its own.
 */
export async function payerFor(db: Db, ownerId: string | null, { cap = true, readerId = null }: { cap?: boolean; readerId?: string | null } = {}): Promise<Payer> {
  const key = ownerId ? await openReaderKey(db, ownerId) : null;
  if (!ownerId || !key) return { readerId, readerPaid: false, capReached: async () => false, run: (work) => withReader(readerId, work) };
  const capUsd = key.capUsd;
  const spent = () => readerMonthSpend(db, ownerId);
  return {
    readerId,
    readerPaid: true,
    capReached: async () => cap && capUsd !== null && (await spent()) >= capUsd,
    run: (work) => {
      const budget = cap && capUsd !== null ? new BuildBudget({ check: async () => ({ spentUsd: await spent(), capUsd, stopped: false }) }) : null;
      return withKeyScope({ owner: ownerId, provider: key.provider, apiKey: key.apiKey, models: key.models }, () =>
        withReader(readerId, () => (budget ? withBudget(budget, work) : work())),
      );
    },
  };
}

/** Runs `work` as its owner: on their key when they have one that opens, else as the site. */
export async function asOwner<T>(db: Db, ownerId: string | null, work: () => Promise<T>, readerId: string | null = null): Promise<T> {
  return (await payerFor(db, ownerId, { readerId })).run(work);
}

/** True for the stop a reader's monthly limit causes: a BuildHalt, alone or among the failures of work done side by side. */
export const isCapHalt = (e: unknown): boolean => e instanceof BuildHalt || (e instanceof AggregateError && e.errors.some(isCapHalt));
