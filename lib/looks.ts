// The published look of each world, and a world builder's draft. Until worlds are stored,
// the published looks live here and a draft lives in the builder's browser.

"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { WorldId } from "./catalogue";
import { checkLook, type Look } from "./look";
import { PUBLISHED } from "./published-looks";

const DRAFT = "eoo:look-draft:";
const CHANGE = "eoo:look-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

export function saveDraft(world: WorldId, look: unknown) {
  try {
    window.localStorage.setItem(DRAFT + world, JSON.stringify(look));
  } catch {}
  window.dispatchEvent(new Event(CHANGE));
}

export function clearDraft(world: WorldId) {
  try {
    window.localStorage.removeItem(DRAFT + world);
  } catch {}
  window.dispatchEvent(new Event(CHANGE));
}

/** The builder's draft for a world, unchecked; undefined until the browser is read. */
export function useDraft(world: WorldId): unknown | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(DRAFT + world) ?? "";
      } catch {
        return "";
      }
    },
    () => undefined,
  );
  return useMemo(() => {
    if (raw === undefined) return undefined;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }, [raw]);
}

/** A draft that passes the floor, or null. */
export function useCheckedDraft(world: WorldId): Look | null {
  const draft = useDraft(world);
  return useMemo(() => {
    if (!draft) return null;
    const { look, problems } = checkLook(draft);
    return look && !problems.length ? look : null;
  }, [draft]);
}

export { PUBLISHED };
