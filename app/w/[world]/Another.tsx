"use client";

// "None of these? Ask for another": a ruled slot at the end of Ready to read. Asking plans a title for this reader
// alone; a blank cover develops in the slot while it is planned, and turns into the title's cover when it is ready.
// The ask is kept in this browser as an edition record under askSlug(key), so leaving and coming back finds it and
// Your books lists it; once the title is ready the record becomes the title's own edition.

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Cover, type CoverTitle } from "@/components/Cover";
import { askSlug, keepAskedTitle, removeEdition, saveEdition, useEditions } from "@/lib/edition";
import { askedStatus, askForAnother } from "@/app/w/actions";
import { askPhase, POLL_MS, type AskPhase } from "./rules";
import styles from "./world.module.css";

type Props = { world: string; worldName: string };

const BLANK: CoverTitle = { slug: "asked-for", title: "", hook: "", question: "", genre: "mystery" };
const ASKED = "ask:";
const newAsk = (world: string, canon?: "after") => ({ key: crypto.randomUUID(), world, at: Date.now(), ...(canon ? { canon } : {}) });

export function Another({ world, worldName }: Props) {
  const editions = useEditions();
  const stored = (editions ?? [])
    .filter(([slug, e]) => slug.startsWith(ASKED) && e.ask?.world === worldName)
    .map(([, e]) => e.ask!)
    .sort((a, b) => b.at - a.at)[0];
  // Storage can be unavailable (private mode); the ask is then kept for as long as the page is open.
  const [kept, setKept] = useState<{ key: string; at: number; canon?: "after" } | null>(null);
  const [ready, setReady] = useState<CoverTitle | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [, start] = useTransition();
  const ask = stored ?? kept;

  function again(canon?: "after") {
    const next = newAsk(worldName, canon);
    const { key } = next;
    if (ask) removeEdition(askSlug(ask.key));
    setProblem(null);
    setReady(null);
    setKept(next);
    saveEdition(askSlug(key), { ask: next });
    start(async () => {
      const result = await askForAnother(world, key, canon).catch(() => ({ error: "It could not be asked for just now." }));
      if ("busy" in result) fail(key, "Too many titles have been asked for just now. Try again in a little while.");
      else if ("error" in result) fail(key, result.error);
    });
  }

  function fail(key: string, message: string) {
    removeEdition(askSlug(key));
    setKept(null);
    setProblem(message);
  }

  function done(key: string, title: CoverTitle & { tellingLine: string }, picture: { src: string; alt: string; unoptimized?: boolean } | null) {
    keepAskedTitle(key, worldName, title);
    setKept(null);
    setReady(picture ? { ...title, cover: picture } : title);
  }

  if (ready) return <Developed title={ready} onAsk={() => again()} />;
  if (ask) return <Developing ask={ask} onAsk={() => again(ask.canon)} onReady={done} />;

  return (
    <div className={styles.slot}>
      <p>None of these? A new title is planned for you alone, in about three minutes.</p>
      {problem ? (
        <p className={styles.slotNote} role="status">
          {problem}
        </p>
      ) : null}
      <button type="button" className={`textlink ${styles.ask}`} onClick={() => again()}>
        Ask for another
      </button>
      <button type="button" className={`textlink ${styles.ask}`} onClick={() => again("after")}>
        Ask for one that begins after the book ends
      </button>
    </div>
  );
}

function Developing({ ask, onAsk, onReady }: { ask: { key: string; at: number; canon?: "after" }; onAsk: () => void; onReady: (key: string, title: CoverTitle & { tellingLine: string }, picture: { src: string; alt: string; unoptimized?: boolean } | null) => void }) {
  const [phase, setPhase] = useState<AskPhase>(() => askPhase(undefined, ask.at, Date.now()));
  const ready = useRef(onReady);
  useEffect(() => {
    ready.current = onReady;
  });

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await askedStatus(ask.key);
        if (!live) return;
        // Unknown to the engine: nothing will come of it.
        if (next === null) return setPhase("failed");
        if (!("error" in next)) {
          setPhase(askPhase(next.status, new Date(next.startedAt).getTime(), Date.now()));
          if (next.status === "ready" && next.title) return ready.current(ask.key, next.title, next.picture ?? null);
          if (next.status === "failed") return;
        }
      } catch {
        // The connection dropped; the title is still being planned. Ask again shortly.
      }
      if (live) timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ask.key]);

  if (phase === "failed") {
    return (
      <div className={styles.slot}>
        <p role="status">
          <strong className={styles.statusLead}>It could not be planned.</strong>
          <span className={styles.statusNote}>You can ask again.</span>
        </p>
        <button type="button" className={`textlink ${styles.ask}`} onClick={onAsk}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div>
      <Cover title={BLANK} stage="blank" live heading="p" />
      <p className={styles.status} role="status">
        {phase === "slow" ? (
          <>
            <strong className={styles.statusLead}>Taking longer than usual.</strong>
            <span className={styles.statusNote}>
              It will be in <Link href="/books">Your books</Link> when it is ready. If it cannot be planned, it says so there, with Try again.
            </span>
          </>
        ) : (
          <>
            <strong className={styles.statusLead}>Being planned for you.</strong>
            <span className={styles.statusNote}>
              About three minutes. If you go, it waits in <Link href="/books">Your books</Link>.
            </span>
          </>
        )}
      </p>
    </div>
  );
}

function Developed({ title, onAsk }: { title: CoverTitle; onAsk: () => void }) {
  return (
    <div>
      <Link href={`/t/${title.slug}`} className={styles.coverLink} aria-label={`${title.title}. Planned for you. Read the back cover.`}>
        <Cover title={title} heading="h3" />
      </Link>
      <p className={styles.status}>
        <strong className={styles.statusLead}>Planned for you.</strong>
        <span className={styles.statusNote}>It is in Your books.</span>
      </p>
      <button type="button" className={`textlink ${styles.ask}`} onClick={onAsk}>
        Ask for another
      </button>
    </div>
  );
}
