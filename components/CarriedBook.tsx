"use client";

import { useEffect } from "react";
import { carry, frontCover, turnBack } from "@/lib/carry";

/** A title's back cover, or its edition page. */
const TITLE_PAGE = /^\/(?:t|samples)\/[^/]+(\/edition)?$/;

/**
 * Watches for a press on a book that leads to that book's own page, and carries it there (lib/carry). One listener for every shelf:
 * whatever link holds a finished cover takes part, and a link on the title's own pages carries the cover that stands there.
 */
export function CarriedBook() {
  useEffect(() => {
    function press(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || link.target === "_blank" || link.origin !== window.location.origin) return;
      const to = TITLE_PAGE.exec(link.pathname);
      const here = window.location.pathname;
      if (!to || link.pathname === here) return;
      const same = TITLE_PAGE.test(here) && here.replace(/\/edition$/, "") === link.pathname.replace(/\/edition$/, "");
      const book = link.querySelector<HTMLElement>("[data-book]") ?? (same ? frontCover() : null);
      if (book) carry(book, link.pathname, frontCover, to[1] ? undefined : turnBack);
    }
    document.addEventListener("click", press);
    return () => document.removeEventListener("click", press);
  }, []);
  return null;
}
