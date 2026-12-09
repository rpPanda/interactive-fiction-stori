"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ARRIVE_KEY, openBook as openEdition, useEdition } from "@/lib/edition";
import { openBook as playOpening } from "@/lib/open-book";
import type { TitleCard } from "@/lib/titles";

/** Open the book on the defaults, or go on where this browser left it. */
export function OpenBook({ title: t, cover }: { title: TitleCard; cover: string }) {
  const router = useRouter();
  const edition = useEdition(t.slug);
  const [opening, setOpening] = useState(false);
  const undoRef = useRef<(() => void) | null>(null);
  const begun = Boolean(edition?.storyId);

  // The opening's overlay lives on the body; it goes when this page does, and the reading page takes the flood over.
  useEffect(
    () => () => {
      undoRef.current?.();
      undoRef.current = null;
    },
    [],
  );

  async function open() {
    if (opening) return;
    setOpening(true);
    const figure = document.getElementById(cover)?.querySelector("figure");
    openEdition(t);
    if (begun || !figure) {
      router.push(`/t/${t.slug}/read`);
      return;
    }
    // The cover's own opening, then the reading page takes the flood over.
    const { done, undo } = playOpening(figure);
    undoRef.current = undo;
    await done;
    try {
      window.sessionStorage.setItem(ARRIVE_KEY, t.slug);
    } catch {}
    router.push(`/t/${t.slug}/read`);
  }

  return (
    <>
      <button type="button" className="button" aria-disabled={opening} onClick={open}>
        {begun ? "Continue" : "Open the book"}
      </button>
      {begun ? null : (
        <Link href={`/t/${t.slug}/edition`} className="textlink">
          Make it yours first
        </Link>
      )}
    </>
  );
}
