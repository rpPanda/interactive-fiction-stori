// The browser's side of the library sync (docs/AUTH.md section 4B). The decisions live in src/library/keys.ts as plain
// functions; this file reads and writes localStorage and calls the server actions.
import { pullLibrary, pushLibrary } from "@/app/library/actions";
import { authClient } from "@/src/auth/client";
import { byteLength, isSyncedKey, MAX_ENTRIES_PER_CALL, OWNER_KEY, planSync, shouldTakeServer, syncedEntries } from "@/src/library/keys";
import { CHANGE_EVENT, readLocal, removeLocal, writeLocal } from "./edition";

const DEBOUNCE_MS = 1500;
// A call's body stays under Next's 1 MB server action limit.
const MAX_BATCH_BYTES = 700 * 1024;

/** What the server is known to hold for each key, as this browser last pushed or pulled it: the push sends only what differs. */
const known = new Map<string, string>();
let running: { userId: string; done: Promise<boolean> } | null = null;

function localKeys(): string[] {
  try {
    return Object.keys(window.localStorage).filter(isSyncedKey);
  } catch {
    return [];
  }
}

function localEntries() {
  return syncedEntries(localKeys().flatMap((key): [string, string][] => {
    const value = readLocal(key);
    return value === null ? [] : [[key, value]];
  }));
}

async function pushEntries(entries: { key: string; value: string }[]): Promise<boolean> {
  let batch: typeof entries = [];
  let bytes = 0;
  const send = async () => {
    if (batch.length === 0) return true;
    const sent = batch;
    batch = [];
    bytes = 0;
    try {
      if (!(await pushLibrary(sent)).ok) return false;
    } catch {
      return false;
    }
    for (const entry of sent) known.set(entry.key, entry.value);
    return true;
  };
  for (const entry of entries) {
    const size = byteLength(entry.key) + byteLength(entry.value);
    if ((batch.length >= MAX_ENTRIES_PER_CALL || bytes + size > MAX_BATCH_BYTES) && !(await send())) return false;
    batch.push(entry);
    bytes += size;
  }
  return send();
}

async function syncOnce(userId: string): Promise<boolean> {
  const plan = planSync(readLocal(OWNER_KEY), userId);
  known.clear();
  if (plan.deleteLocalFirst) for (const key of localKeys()) removeLocal(key);
  if (plan.push && !(await pushEntries(localEntries()))) return false;

  let pulled;
  try {
    pulled = await pullLibrary();
  } catch {
    return false;
  }
  if (!pulled.ok) return false;
  for (const { key, value } of pulled.entries) {
    if (!isSyncedKey(key)) continue;
    const local = readLocal(key);
    if (shouldTakeServer(key, local, value, known.get(key) ?? null)) writeLocal(key, value);
    // A copy kept because this browser changed it since the push stays unknown, so the next push sends it.
    if (readLocal(key) === value) known.set(key, value);
  }
  writeLocal(OWNER_KEY, userId);
  return true;
}

/** The sign-in cases, once at a time per user; true when the push and the pull both worked and the marker is set. */
function syncOnSignIn(userId: string): Promise<boolean> {
  if (running?.userId !== userId) {
    const done = syncOnce(userId).finally(() => {
      if (running?.done === done) running = null;
    });
    running = { userId, done };
  }
  return running.done;
}

/** For a signed-in browser: syncs now, then pushes what changes after, a moment after it stops changing. Returns the stop. */
export function startLibrarySync(userId: string): () => void {
  let stopped = false;
  let ready = false;
  let busy = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        const changed = localEntries().filter((entry) => known.get(entry.key) !== entry.value);
        if (stopped || changed.length === 0 || !(await pushEntries(changed))) break;
      } while (again);
    } finally {
      busy = false;
    }
  };
  const onChange = () => {
    if (!ready || stopped) return;
    clearTimeout(timer);
    timer = setTimeout(flush, DEBOUNCE_MS);
  };

  window.addEventListener(CHANGE_EVENT, onChange);
  void syncOnSignIn(userId).then((ok) => {
    if (stopped || !ok) return;
    ready = true;
    void flush();
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Signs out, then removes this browser's copy of the synced books and the marker, so the next person starts clean. */
export async function signOutClearing() {
  try {
    await authClient.signOut();
  } finally {
    known.clear();
    for (const key of localKeys()) removeLocal(key);
    removeLocal(OWNER_KEY);
  }
}
