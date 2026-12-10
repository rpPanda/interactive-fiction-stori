// A reader's own key, set around work with AsyncLocalStorage so the code that makes the calls needs no new parameters.
// The key stays inside this object until a provider constructor takes it; nothing else reads or records it.
import { AsyncLocalStorage } from "node:async_hooks";
import type { ProviderId, Role } from "./catalog";

export interface KeyScope {
  /** The reader id whose key this is; recorded as model_call.key_owner. */
  owner: string;
  provider: ProviderId;
  apiKey: string;
  models: Record<Role, string>;
  /** A reasoning effort for each role in place of the one a call site asks for: an eval runs a model as the site's keys would. */
  efforts?: Partial<Record<Role, string>>;
}

const storage = new AsyncLocalStorage<KeyScope>();

export const currentKeyScope = () => storage.getStore();

const readers = new AsyncLocalStorage<string | null>();

/**
 * The reader whose action caused the model calls made inside `work`, whoever's key pays; recorded as model_call.reader_id.
 * Null means no reader (a shelf refill), unless a reader's key is in scope, which names its owner.
 */
export const withReader = <T>(readerId: string | null, work: () => Promise<T>): Promise<T> => readers.run(readerId, work);

export const currentReaderId = (): string | null => readers.getStore() ?? storage.getStore()?.owner ?? null;

/** Runs `work` with the reader's key in force for every model call it makes, however deep. */
export const withKeyScope = <T>(scope: KeyScope, work: () => Promise<T>): Promise<T> => storage.run(scope, work);
