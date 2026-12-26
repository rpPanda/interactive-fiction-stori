// The browser's side of the library sync (docs/AUTH.md section 4B). The decisions live in src/library/keys.ts as plain
// functions; this file reads and writes localStorage and calls the server actions.
import { pullLibrary, pushLibrary } from "@/app/library/actions";
import { authClient } from "@/src/auth/client";
import { byteLength, isSyncedKey, keyKind, keysToClear, keysToPush, markerCase, MAX_ENTRIES_PER_CALL, OWNER_KEY, shouldTakeServer, syncedEntries } from "@/src/library/keys";
import { CHANGE_EVENT, dropDirty, readDirty, readLocal, removeLocal, writeLocal } from "./edition";

const DEBOUNCE_MS = 1500;
// A call's body stays under Next's 1 MB server action limit.
const MAX_BATCH_BYTES = 700 * 1024;

export const SIGN_OUT_UNSAVED = "We couldn't save your books to your account, so you are still signed in. Try again.";

/** Signing out was stopped because the books here could not be saved to the account first. */
export class UnsavedBooksError extends Error {
  constructor() {
    super(SIGN_OUT_UNSAVED);
    this.name = "UnsavedBooksError";
  }
}

/** What the server is known to hold for each key, as this browser last pushed or pulled it: the push sends only what differs. */
const known = new Map<string, string>();
/** Counts the starts and stops of a sync, so work begun for an earlier session user stops at its next step. */
let generation = 0;
/** The running sync's way to save everything pending now; null when no one is signed in here. */
let flushNow: (() => Promise<boolean>) | null = null;

function localKeys(): string[] {
  try {
    return Object.keys(window.localStorage).filter(isSyncedKey);
  } catch {
    return [];
  }
}

/** Saved titles are local, but belong to the account that was signed in when they were kept. */
function localSavedKeys(): string[] {
  try {
    return Object.keys(window.localStorage).filter((key) => keyKind(key) === "saved");
  } catch {
    return [];
  }
}

function entriesOf(keys: string[]) {
  return syncedEntries(keys.flatMap((key): [string, string][] => {
    const value = readLocal(key);
    return value === null ? [] : [[key, value]];
  }));
}

/** Pushes the entries in batches, stopping at once when `guard` says this sync no longer owns the browser. */
async function pushEntries(userId: string, entries: { key: string; value: string }[], guard: () => boolean): Promise<boolean> {
  let batch: typeof entries = [];
  let bytes = 0;
  const send = async () => {
    if (batch.length === 0) return true;
    if (!guard()) return false;
    const sent = batch;
    batch = [];
    bytes = 0;
    try {
      if (!(await pushLibrary(userId, sent)).ok) return false;
    } catch {
      return false;
    }
    for (const entry of sent) known.set(entry.key, entry.value);
    // A key changed again while it was on its way stays marked, so the next push sends it.
    dropDirty(sent.filter((entry) => readLocal(entry.key) === entry.value).map((entry) => entry.key));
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

async function pull(userId: string) {
  try {
    const pulled = await pullLibrary(userId);
    return pulled.ok ? pulled.entries : null;
  } catch {
    return null;
  }
}

type Attempt = "done" | "failed" | "changed";

/**
 * One pass of the sign-in cases. "changed" means the marker moved under it (another tab signed in or out): the caller
 * runs the cases again from the marker as it now is. A newer session user ends it as "failed".
 */
async function attempt(userId: string, gen: number): Promise<Attempt> {
  const marker = readLocal(OWNER_KEY);
  const which = markerCase(marker, userId);
  const unchanged = () => gen === generation && readLocal(OWNER_KEY) === marker;
  const stopped = (): Attempt => (gen === generation ? "changed" : "failed");
  const dirty = readDirty();
  known.clear();

  let entries: NonNullable<Awaited<ReturnType<typeof pull>>>;
  if (which === "other-account") {
    // Asked of the server first: if the session is not this user's after all, the leftovers are not touched.
    const pulled = await pull(userId);
    if (!pulled) return "failed";
    entries = pulled;
    if (!unchanged()) return stopped();
    for (const key of [...localKeys(), ...localSavedKeys()]) removeLocal(key);
    dropDirty(dirty);
  } else {
    if (!(await pushEntries(userId, entriesOf(keysToPush(which, dirty, localKeys())), unchanged))) return unchanged() ? "failed" : stopped();
    const pulled = await pull(userId);
    if (!pulled) return "failed";
    entries = pulled;
    if (!unchanged()) return stopped();
  }

  // What changed while the pull was on its way counts: the dirty list and each value are read now, not as they were at the start.
  const changedNow = new Set(readDirty());
  for (const { key, value } of entries) {
    if (!isSyncedKey(key)) continue;
    const local = readLocal(key);
    const edited = changedNow.has(key) && local !== null && local !== known.get(key);
    // On a reload the server's copy stands for a key not changed here since the last push; a changed one is pushed, and
    // a copy kept because this browser changed it since that push stays unknown, so the next push sends it.
    const pushed = which === "same-account" && !changedNow.has(key) ? local : (known.get(key) ?? null);
    if (!edited && shouldTakeServer(key, local, value, pushed)) writeLocal(key, value);
    if (readLocal(key) === value) known.set(key, value);
  }
  writeLocal(OWNER_KEY, userId);
  return "done";
}

/** The sign-in cases for this user; true when the push and the pull both worked and the marker is set. */
async function syncOnce(userId: string, gen: number): Promise<boolean> {
  for (let pass = 0; pass < 3; pass++) {
    const result = await attempt(userId, gen);
    if (result !== "changed") return result === "done";
  }
  return false;
}

/** For a signed-in browser: syncs now, then pushes what changes after, a moment after it stops changing. Returns the stop. */
export function startLibrarySync(userId: string): () => void {
  const gen = ++generation;
  let stopped = false;
  let ready = false;
  let starting: Promise<boolean> | null = null;
  let flushing: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // This sync still owns the browser: no newer session user, and the marker still says this user.
  const owned = () => !stopped && gen === generation && readLocal(OWNER_KEY) === userId;

  // The cached promise of a run in progress, shared by those who ask meanwhile and gone the moment the run ends, success
  // or not, so a settled run is never handed out again.
  const shared = (current: () => Promise<boolean> | null, keep: (run: Promise<boolean> | null) => void, work: () => Promise<boolean>) => {
    const running = current();
    if (running) return running;
    const run = (async () => {
      try {
        return await work();
      } finally {
        keep(null);
      }
    })();
    keep(run);
    return run;
  };

  /** The sign-in cases, again after a failed try; true once this browser is in step with the account. */
  const start = () =>
    shared(
      () => starting,
      (run) => (starting = run),
      async () => {
        if (ready) return true;
        const ok = await syncOnce(userId, gen);
        ready = ok && !stopped;
        return ready;
      },
    );

  const flush = () =>
    shared(
      () => flushing,
      (run) => (flushing = run),
      async () => {
        for (;;) {
          if (stopped || gen !== generation) return false;
          // The marker moved (another tab changed account): the cases run again before anything is pushed.
          if (readLocal(OWNER_KEY) !== userId && !(await syncOnce(userId, gen))) return false;
          const changed = entriesOf(localKeys()).filter((entry) => known.get(entry.key) !== entry.value);
          if (changed.length === 0) return true;
          if (!(await pushEntries(userId, changed, owned))) return false;
        }
      },
    );

  /** Gets in step if not yet (a failed first try is tried again), then pushes what is pending. */
  const save = async () => {
    clearTimeout(timer);
    return (await start()) && flush();
  };
  const onChange = () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void save(), DEBOUNCE_MS);
  };

  /** Another device may have written since: a tab the reader comes back to pushes its changes and pulls again. */
  const refresh = async () => {
    if (document.visibilityState !== "visible") return;
    // A push still running would read what the pass is about to forget, and send old copies as changes.
    await flushing;
    if (stopped) return;
    ready = false;
    void save();
  };

  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  void save();
  flushNow = save;
  return () => {
    stopped = true;
    generation++;
    clearTimeout(timer);
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
    if (flushNow === save) flushNow = null;
  };
}

/**
 * Saves what is pending, signs out, and only then removes this browser's copy of the synced books and the marker, so
 * the next person starts clean. If the books cannot be saved, or the sign-out fails, nothing is removed and it throws.
 * A book another tab changed after the final save is not removed (nothing is lost); its key is returned.
 */
export async function signOutClearing(): Promise<string[]> {
  if (flushNow && !(await flushNow())) throw new UnsavedBooksError();
  const { error } = await authClient.signOut();
  if (error) throw new Error(error.message || "Sign-out failed.");
  generation++;
  known.clear();
  const { clear, kept } = keysToClear([...localKeys(), ...localSavedKeys()], readDirty());
  for (const key of clear) removeLocal(key);
  removeLocal(OWNER_KEY);
  dropDirty(readDirty());
  return kept;
}
