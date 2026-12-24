"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-renders the page while something on it is still being worked on, until it would count as lost (five minutes) and a little after;
 * a long job says how long to keep going. It waits longer between refreshes as time passes, skips them while the tab is hidden, and
 * refreshes once more at the limit.
 */
export function RefreshWhileWorking({ forMs = 330_000 }: { forMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const age = Date.now() - started;
      if (!document.hidden || age >= forMs) router.refresh();
      if (age >= forMs) return;
      const wait = age < 60_000 ? 4_000 : age < 300_000 ? 15_000 : 60_000;
      timer = setTimeout(tick, Math.min(wait, forMs - age));
    };
    timer = setTimeout(tick, 4_000);
    return () => clearTimeout(timer);
  }, [router, forMs]);
  return null;
}
