"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type MouseEvent } from "react";
import { frontCover } from "@/lib/carry";
import { openBook } from "@/lib/open-book";

/** The way into the free first chapter: the book opens as it does for a reader with an account, and the page is found under its colour. */
export function OpenFirst({ href, children }: { href: string; children: string }) {
  const router = useRouter();
  const settle = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      settle.current?.();
      settle.current = null;
    },
    [],
  );
  async function open(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const cover = frontCover();
    if (!cover) return;
    event.preventDefault();
    if (settle.current) return;
    const opening = openBook(cover);
    settle.current = opening.settle;
    await opening.done;
    router.push(href);
  }
  return (
    <Link href={href} className="button" onClick={open}>
      {children}
    </Link>
  );
}
