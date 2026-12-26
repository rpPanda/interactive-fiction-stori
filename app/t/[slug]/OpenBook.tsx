"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { frontCover } from "@/lib/carry";
import { ARRIVE_KEY, openBook as openEdition, openedTerms, readEdition, saveEdition, useEdition } from "@/lib/edition";
import { openBook as playOpening } from "@/lib/open-book";
import type { TitleCard } from "@/lib/titles";
import { authClient } from "@/src/auth/client";
import { arrivalOf, openIntentChoice, takeOpenIntent } from "@/src/auth/safe-next";
import { beginLiveStory, chooseLive, permittedEditionTerms } from "./read/actions";

/** The longest the opening waits for a kept choice to be made; past it the reading page takes over, and shows the choice when it lands. */
const CARRY_MS = 8000;

/**
 * Begins the reader's story, as the reading page would, and makes the choice they made at the end of the free first chapter. Anything
 * refused is left as it stands: the reading page begins the same story with the same key, and offers the choices itself.
 */
export async function carryChoice(slug: string, action: string): Promise<void> {
  const edition = readEdition(slug);
  if (!edition || edition.storyId) return;
  const beginKey = edition.beginKey ?? crypto.randomUUID();
  saveEdition(slug, { beginKey });
  // The terms the title takes, as the reading page would send them.
  const terms = (await permittedEditionTerms(slug, edition)) ?? {};
  const begun = await beginLiveStory({
    slug,
    beginKey,
    tone: terms.tone,
    canon: terms.canon ?? undefined,
    narration: terms.narration ?? undefined,
    protagonistPronouns: terms.protagonistPronouns ?? undefined,
    protagonistAbout: terms.protagonistAbout ?? undefined,
    printedFor: edition.name,
  });
  if (!("storyId" in begun)) return;
  const chosen = await chooseLive(begun.storyId, action, { chapter: 1, branch: "" }).catch(() => null);
  const now = readEdition(slug);
  if (now?.beginKey !== beginKey || now.storyId) return;
  const made = chosen && "story" in chosen ? [action] : [];
  saveEdition(slug, { storyId: begun.storyId, made, beat: 0, chapter: made.length + 1, ...(made.length ? { arrivedAt: Date.now() } : {}) });
}

/** Open the book on the defaults, or go on where this browser left it. `open` is the button's words for a book not begun; what stands beside it is the way to its own edition unless given. */
export function OpenBook({ title: t, open: words = "Open the book", children }: { title: TitleCard; open?: string; children?: ReactNode }) {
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

  async function open(choice: string | null = null) {
    if (opening) return;
    setOpening(true);
    const figure = frontCover();
    // The terms a book already begun keeps are its own; for the rest, only what this title takes is kept, as the server checks it.
    const kept = begun ? {} : await openedTerms(permittedEditionTerms(t.slug, edition ?? {}), t.tone);
    openEdition(t, kept);
    const carried = choice && !begun ? Promise.race([carryChoice(t.slug, choice).catch(() => {}), new Promise((done) => setTimeout(done, CARRY_MS))]) : null;
    if (begun || !figure) {
      await carried;
      router.push(`/t/${t.slug}/read`);
      return;
    }
    // The cover's own opening, then the reading page takes the flood over.
    const { done, undo } = playOpening(figure);
    undoRef.current = undo;
    await Promise.all([done, carried]);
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
    const choice = openIntentChoice(window.localStorage);
    if (arrival.open && takeOpenIntent(window.localStorage, t.slug, Date.now())) void open(choice);
  });
  useEffect(() => {
    if (isPending || edition === undefined) return;
    const timer = window.setTimeout(arrive, 0);
    return () => window.clearTimeout(timer);
  }, [isPending, edition]);

  return (
    <>
      <button type="button" className="button" aria-disabled={opening} onClick={() => void open()}>
        {begun ? "Continue" : words}
      </button>
      {children ?? (begun ? null : (
        <Link href={`/t/${t.slug}/edition`} className="textlink">
          Make it yours first
        </Link>
      ))}
    </>
  );
}
