"use client";

// A title the reader asked for on a world page, kept in this browser until accounts exist. One record per ask; Your
// books lists them. Stand-in for the asked-title shape in lib/edition.ts, which the reader-pages work adds.

import { useMemo, useSyncExternalStore } from "react";

export type AskedTitle = {
  key: string;
  /** The world's address, as in /w/<world>. */
  world: string;
  worldName: string;
  askedAt: number;
  /** Set once the title is ready. */
  title?: { slug: string; name: string; hook: string; question: string };
};

export const ASKED_PREFIX = "eoo:asked:";
const CHANGE = "eoo:change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

function snapshot(world: string) {
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)).filter((k): k is string => Boolean(k?.startsWith(ASKED_PREFIX)));
    return keys.map((k) => window.localStorage.getItem(k) ?? "").filter((raw) => raw.includes(JSON.stringify(world))).join("\n");
  } catch {
    return "";
  }
}

function parse(raw: string, world: string): AskedTitle[] {
  return raw
    .split("\n")
    .flatMap((line) => {
      try {
        const record = JSON.parse(line) as AskedTitle;
        return record.world === world && record.key ? [record] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.askedAt - a.askedAt);
}

/** The latest title asked for in this world on this device. Undefined until the browser has been read. */
export function useAsked(world: string): AskedTitle | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => snapshot(world),
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : (parse(raw, world)[0] ?? null)), [raw, world]);
}

export function saveAsked(record: AskedTitle) {
  try {
    window.localStorage.setItem(ASKED_PREFIX + record.key, JSON.stringify(record));
  } catch {
    // Private mode or full storage: the title is still planned, and this page keeps showing it until it is left.
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function forgetAsked(key: string) {
  try {
    window.localStorage.removeItem(ASKED_PREFIX + key);
  } catch {
    // Nothing kept, nothing to forget.
  }
  window.dispatchEvent(new Event(CHANGE));
}
