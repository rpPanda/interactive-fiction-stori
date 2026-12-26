import type { ReactNode } from "react";
import { bindingOf } from "@/lib/cloth";
import { bandStyle, lightInk, type CoverTitle } from "./Cover";
import styles from "./Board.module.css";

/** Part of a page printed on a book's own cloth, as its cover's bands are, or (`deep`) on a world's. `strip` runs the book's motif along the foot of it. */
export function Board({ of: t, deep, strip = false, className, children }: { of: Pick<CoverTitle, "slug" | "genre" | "cloth">; deep?: boolean; strip?: boolean; className?: string; children: ReactNode }) {
  const binding = t.slug ? bindingOf(t.slug, t.cloth, deep) : null;
  return (
    <div data-board={binding?.board} className={[styles.board, className].filter(Boolean).join(" ")} style={bandStyle(t, deep)} data-ink={lightInk(t, deep) ? "light" : undefined}>
      {children}
      {strip && binding && !["framed", "side"].includes(binding.board) ? <div className={styles.strip} data-stamped={binding.border ? "" : undefined} /> : null}
    </div>
  );
}
