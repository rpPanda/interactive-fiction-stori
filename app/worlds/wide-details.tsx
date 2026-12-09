"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A disclosure that starts open, except on a phone, where a long list starts closed. */
export function OpenOnWide({ className, summary, children }: { className?: string; summary: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (matchMedia("(max-width: 700px)").matches && ref.current) ref.current.open = false;
  }, []);
  return (
    <details ref={ref} className={className} open>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
