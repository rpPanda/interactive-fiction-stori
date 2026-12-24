"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-renders the page while something on it is still being worked on, until it would count as lost (five minutes) and a little after;
 * a long job says how long to keep going. It waits longer between refreshes as time passes, and skips them while the tab is hidden.
 */
export function RefreshWhileWorking({ forMs = 330_000 }: { forMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const age = Date.now() - started;
      if (age > forMs) return;
      if (!document.hidden) router.refresh();
      timer = setTimeout(tick, age < 60_000 ? 4_000 : age < 300_000 ? 15_000 : 60_000);
    };
    timer = setTimeout(tick, 4_000);
    return () => clearTimeout(timer);
  }, [router, forMs]);
  return null;
}
