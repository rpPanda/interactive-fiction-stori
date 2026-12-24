// Which browser keys are the library, and the rules for combining two copies of one. Plain functions, no DOM and no
// database: the browser (components/LibrarySync.tsx) and the server (src/library/store.ts) share them.

export const OWNER_KEY = "eoo:owner";
/** The keys changed in this browser since they were last pushed (a JSON array). Bookkeeping: not itself a library key. */
export const DIRTY_KEY = "eoo:sync-dirty";
export const CURRENT_KEY = "eoo:current";
export const COUNTER_KEY = "eoo:next-number";
export const WHOLE_CHAPTER_KEY = "eoo:whole-chapter";
export const NIGHT_KEY = "eoo:reading-night";
export const TEXT_STEP_KEY = "eoo:reading-text";
export const EDITION_PREFIX = "eoo:edition:";
export const SAVED_PREFIX = "eoo:saved:";
/** Where a reader last was in an edition, kept beside it under the same slug: a small record of its own, so that every save of the edition never touches it and it never rewrites the edition. */
export const PLACE_PREFIX = "eoo:place:";

/** The reader's comfort settings, each with the values a browser may keep. "" is the default: follow the device; the look's own size. */
export const COMFORT_VALUES: Readonly<Record<string, readonly string[]>> = {
  [NIGHT_KEY]: ["", "day", "night"],
  [TEXT_STEP_KEY]: ["", "small", "large"],
};

export const MAX_VALUE_BYTES = 16 * 1024;
export const MAX_SAVED_VALUE_BYTES = 1024;
export const MAX_ENTRIES_PER_CALL = 500;
export const MAX_KEYS_PER_USER = 2000;
export const MAX_BYTES_PER_USER = 5 * 1024 * 1024;
export const MAX_COUNTER = 1_000_000;
/** A forged readAt further ahead than this is pulled back to it, so it cannot pin an edition above every later save. */
export const READ_AT_SLACK_MS = 5 * 60 * 1000;

const EDITION_KEY = /^eoo:edition:(?!ask:)[A-Za-z0-9._#-]{1,160}$/;
const PLACE_KEY = /^eoo:place:[A-Za-z0-9._#-]{1,160}$/;
const SAVED_KEY = /^eoo:saved:[A-Za-z0-9._#-]{1,160}$/;
export const SLUG = /^[A-Za-z0-9._#-]{1,160}$/;

export type KeyKind = "edition" | "place" | "saved" | "counter" | "current" | "wholeChapter" | "comfort";

/** What a key is, or null when it is not one the library keeps. */
export function keyKind(key: string): KeyKind | null {
  if (key === CURRENT_KEY) return "current";
  if (key === COUNTER_KEY) return "counter";
  if (key === WHOLE_CHAPTER_KEY) return "wholeChapter";
  if (Object.hasOwn(COMFORT_VALUES, key)) return "comfort";
  if (PLACE_KEY.test(key)) return "place";
  if (SAVED_KEY.test(key)) return "saved";
  return EDITION_KEY.test(key) ? "edition" : null;
}

/** Saved-title keys stay local. The other library keys still follow a signed-in reader's account. */
export const isSyncedKey = (key: string) => {
  const kind = keyKind(key);
  return kind !== null && kind !== "saved";
};

const utf8 = new TextEncoder();
export const byteLength = (value: string) => utf8.encode(value).length;

/** The readAt of an edition record or of a place, as the browser wrote it, or 0 when the value is not a record with one. */
export function readAtOf(value: string | null): number {
  if (!value) return 0;
  try {
    const readAt = (JSON.parse(value) as { readAt?: unknown } | null)?.readAt;
    return typeof readAt === "number" && Number.isFinite(readAt) ? readAt : 0;
  } catch {
    return 0;
  }
}

const counterOf = (value: string | null) => (value && /^\d{1,7}$/.test(value) ? Number(value) : 0);

/**
 * Whether the browser should take the server's copy over its own, after the server has merged what was pushed.
 * Editions and places: the newer readAt wins and a tie keeps the server's. Counter: the greater. Current, whole-chapter,
 * and comfort settings: the last write wins, so the server's copy stands unless this browser changed the key since it
 * last pushed it (`pushed`). Saved titles are not synced.
 */
export function shouldTakeServer(key: string, local: string | null, server: string, pushed: string | null): boolean {
  if (local === server) return false;
  if (local === null) return true;
  switch (keyKind(key)) {
    case "edition":
    case "place":
      return readAtOf(server) >= readAtOf(local);
    case "counter":
      return counterOf(server) > counterOf(local);
    case "current":
    case "wholeChapter":
    case "comfort":
      return local === pushed;
    default:
      return false;
  }
}

export type MarkerCase = "same-account" | "other-account" | "anonymous-library";

/** Which of the three sign-in cases (docs/AUTH.md section 4B) this browser is in. */
export function markerCase(marker: string | null, userId: string): MarkerCase {
  if (marker === null || marker === "") return "anonymous-library";
  return marker === userId ? "same-account" : "other-account";
}

/** The synced entries of a key-to-value listing, in key order. */
export function syncedEntries(all: Iterable<[string, string]>): { key: string; value: string }[] {
  return [...all]
    .filter(([key, value]) => isSyncedKey(key) && byteLength(value) <= MAX_VALUE_BYTES)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => ({ key, value }));
}

/** The dirty list as stored: the library keys in it, whatever else the browser holds there. */
export function parseDirty(raw: string | null): string[] {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? [...new Set(list.filter((key): key is string => typeof key === "string" && isSyncedKey(key)))] : [];
  } catch {
    return [];
  }
}

/**
 * Which of this browser's keys the first sync of a visit pushes. An anonymous library goes up whole; an account's own
 * browser sends only what it changed, so a reload cannot put an old copy over a newer one from another device.
 */
export function keysToPush(which: MarkerCase, dirty: readonly string[], local: readonly string[]): string[] {
  if (which === "other-account") return [];
  if (which === "anonymous-library") return local.filter(isSyncedKey);
  const changed = new Set(dirty);
  return local.filter((key) => isSyncedKey(key) && changed.has(key));
}

export type EditionsView = "all" | "none" | "loading";

/**
 * Whether this browser's editions may be shown to the session. An anonymous browser (no marker) shows its own. Once a
 * marker names an account, only that account sees them: another user, or nobody, sees none, whatever a sync is doing.
 */
export function editionsView(marker: string | null, session: { pending: boolean; userId: string | null }): EditionsView {
  if (!marker) return "all";
  if (session.pending) return "loading";
  return session.userId === marker ? "all" : "none";
}

/** After a sign-out: the synced keys to remove, and the ones kept because they changed since the last push (another tab edited them). */
export function keysToClear(local: readonly string[], dirty: readonly string[]): { clear: string[]; kept: string[] } {
  const changed = new Set(dirty);
  return { clear: local.filter((key) => !changed.has(key)), kept: local.filter((key) => changed.has(key)) };
}
