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
}

const storage = new AsyncLocalStorage<KeyScope>();

export const currentKeyScope = () => storage.getStore();

/** Runs `work` with the reader's key in force for every model call it makes, however deep. */
export const withKeyScope = <T>(scope: KeyScope, work: () => Promise<T>): Promise<T> => storage.run(scope, work);
