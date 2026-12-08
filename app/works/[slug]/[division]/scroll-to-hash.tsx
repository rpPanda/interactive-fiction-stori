"use client";

import { useEffect } from "react";

/** The text streams in after the browser has tried to jump to #p12, so jump once it is here. */
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, []);
  return null;
}
