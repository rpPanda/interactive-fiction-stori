"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

type Move = (r: number, c: number) => [number, number][];

/** Arrow keys move between inked cells of the chart; Tab leaves it in one step. */
export function GridKeys({ className, children }: { className?: string; children: ReactNode }) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const from = event.target as HTMLElement;
    const r = Number(from.dataset.r);
    const c = Number(from.dataset.c);
    if (Number.isNaN(r) || Number.isNaN(c)) return;
    const cells = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-r][data-c]")];
    const at = (row: number, col: number) => cells.find((el) => Number(el.dataset.r) === row && Number(el.dataset.c) === col);
    const maxR = Math.max(...cells.map((el) => Number(el.dataset.r)));
    const maxC = Math.max(...cells.map((el) => Number(el.dataset.c)));
    const range = (a: number, b: number) => (a <= b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : Array.from({ length: a - b + 1 }, (_, i) => a - i));
    const moves: Record<string, Move> = {
      ArrowRight: () => range(c + 1, maxC).map((x) => [r, x]),
      ArrowLeft: () => range(c - 1, 0).map((x) => [r, x]),
      ArrowDown: () => range(r + 1, maxR).map((y) => [y, c]),
      ArrowUp: () => range(r - 1, 0).map((y) => [y, c]),
      Home: () => range(0, maxC).map((x) => [r, x]),
      End: () => range(maxC, 0).map((x) => [r, x]),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const target = move(r, c)
      .map(([y, x]) => at(y, x))
      .find(Boolean);
    if (!target) return;
    from.tabIndex = -1;
    target.tabIndex = 0;
    target.focus();
  }

  return (
    <div className={className} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}

const ITEMS = "a[href], button";

/** The links and buttons a list moves between; the fields of an open form stay ordinary tab stops, and so do its buttons. */
function itemsOf(root: HTMLElement | null) {
  return [...(root?.querySelectorAll<HTMLElement>(ITEMS) ?? [])].filter((el) => !el.closest("fieldset")?.querySelector("input:not([type=hidden]), select, textarea"));
}

/** One tab stop for a long list: Tab enters at the item used last, and the arrow keys, Home and End move between items. */
export function RovingList({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLElement | null>(null);
  const lastAt = useRef(0);

  function settle(focused?: HTMLElement) {
    const items = itemsOf(ref.current);
    if (focused && items.includes(focused)) last.current = focused;
    const found = last.current ? items.indexOf(last.current) : -1;
    const lost = found < 0 && last.current !== null && document.activeElement === document.body;
    const at = found >= 0 ? found : Math.min(lastAt.current, items.length - 1);
    const stop = items[at];
    last.current = stop ?? null;
    lastAt.current = Math.max(at, 0);
    for (const el of items) el.tabIndex = el === stop ? 0 : -1;
    if (lost) stop?.focus();
  }

  useEffect(() => settle());

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemsOf(event.currentTarget);
    const at = items.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const moves: Record<string, number> = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: items.length - 1 };
    const to: number | undefined = moves[event.key];
    if (to === undefined || to < 0 || to >= items.length) return;
    event.preventDefault();
    items[to].focus();
  }

  return (
    <div ref={ref} className={className} onFocus={(event) => settle(event.target as HTMLElement)} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}
