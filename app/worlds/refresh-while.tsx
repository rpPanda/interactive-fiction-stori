"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-renders the page every few seconds while something on it is still being worked on, until it would count as lost (five minutes) and a little after; a long job says how long to keep going. */
export function RefreshWhileWorking({ forMs = 330_000 }: { forMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > forMs) clearInterval(timer);
      else router.refresh();
    }, 4000);
    return () => clearInterval(timer);
  }, [router, forMs]);
  return null;
}
