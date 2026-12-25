"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ARRIVE_KEY, openBook as openEdition, useEdition, type OpenTerms } from "@/lib/edition";
import { openBook as playOpening } from "@/lib/open-book";
import type { TitleCard } from "@/lib/titles";
import { authClient } from "@/src/auth/client";
import { arrivalOf, takeOpenIntent } from "@/src/auth/safe-next";
import { permittedEditionTerms } from "./read/actions";

// Without a checked answer from the server, the record keeps none of the stored terms: only the title's own tone.
const TITLE_TERMS: OpenTerms = { canon: null, narration: null, protagonistPronouns: null, protagonistAbout: null };

/** Open the book on the defaults, or go on where this browser left it. */
export function OpenBook({ title: t, cover }: { title: TitleCard; cover: string }) {
  const router = useRouter();
  const edition = useEdition(t.slug);
  const { data: session, isPending } = authClient.useSession();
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
    // The terms a book already begun keeps are its own; for the rest, only what this title takes is kept, as the server checks it.
    const kept = begun ? {} : ((await permittedEditionTerms(t.slug, edition ?? {}).catch(() => null)) ?? { ...TITLE_TERMS, tone: t.tone });
    openEdition(t, kept);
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

  // A first-chapter sign-in returns here with ?open=1, and anyone can type that: the book opens only for a signed-in reader whose own click on that link is on record for this title.
  // The timer lets strict mode cancel this first pass before the opening starts; the flag leaves the address so a reload does not repeat it.
  const arrive = useEffectEvent(() => {
    const arrival = arrivalOf(window.location.href, Boolean(session));
    if (!arrival) return;
    window.history.replaceState(window.history.state, "", arrival.href);
    if (arrival.open && takeOpenIntent(window.localStorage, t.slug, Date.now())) void open();
  });
  useEffect(() => {
    if (isPending || edition === undefined) return;
    const timer = window.setTimeout(arrive, 0);
    return () => window.clearTimeout(timer);
  }, [isPending, edition]);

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
