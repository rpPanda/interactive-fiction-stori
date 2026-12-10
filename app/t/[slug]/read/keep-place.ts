"use client";

import { useEffect, useRef, type RefObject } from "react";

const SETTLE_MS = 1200;

/** The paragraph in view: the last of those given whose top has reached the middle of the window. */
export function paragraphInView(ids: string[]): string | undefined {
  const middle = window.innerHeight / 2;
  let found: string | undefined;
  for (const id of ids) {
    const el = document.getElementById(`beat-${id}`);
    if (el && el.getBoundingClientRect().top <= middle) found = id;
  }
  return found;
}

/**
 * Keeps the reader's place as they read: once they have moved the page themselves (a scroll the page made on its own
 * is not theirs), and a moment after the scrolling stops, the paragraph in view is passed to `keep`. Returns whether the
 * reader has moved the page yet; until they have, the page follows the place it is given, as another device's arrives.
 */
export function useKeepPlace(ids: string[], kept: string | undefined, keep: (id: string) => void): RefObject<boolean> {
  const moved = useRef(false);
  const latest = useRef({ ids, kept, keep });
  useEffect(() => {
    latest.current = { ids, kept, keep };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const touch = () => {
      moved.current = true;
    };
    const settle = () => {
      if (!moved.current) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = latest.current;
        const id = paragraphInView(now.ids);
        if (id && id !== now.kept) now.keep(id);
      }, SETTLE_MS);
    };
    const touches = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const type of touches) window.addEventListener(type, touch, { passive: true });
    window.addEventListener("scroll", settle, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const type of touches) window.removeEventListener(type, touch);
      window.removeEventListener("scroll", settle);
    };
  }, []);

  return moved;
}
