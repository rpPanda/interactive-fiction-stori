"use client";

// "None of these? Ask for another": a ruled slot at the end of Ready to read. Asking plans a title for this reader
// alone; a blank cover develops in the slot while it is planned, and turns into the title's cover when it is ready.
// The ask is remembered in this browser, so leaving and coming back finds it (and Your books lists it).

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Cover } from "@/components/Cover";
import { askedStatus, askForAnother } from "./stub-actions";
import { forgetAsked, saveAsked, useAsked, type AskedTitle } from "./asked";
import { blankCover, coverTitle } from "./cover-title";
import { askPhase, POLL_MS, type AskPhase } from "./rules";
import styles from "./world.module.css";

type Props = { world: string; worldName: string; worldId: string };

export function Another({ world, worldName, worldId }: Props) {
  const stored = useAsked(world);
  // Storage can be unavailable (private mode); the ask is then kept for as long as the page is open.
  const [kept, setKept] = useState<AskedTitle | null>(null);
  const [couldNotAsk, setCouldNotAsk] = useState(false);
  const [, start] = useTransition();
  const record = stored ?? kept;

  function ask() {
    // The world's id leads the key only so a stand-in can find the world; the engine treats the key as opaque.
    const next: AskedTitle = { key: `${worldId}:${crypto.randomUUID()}`, world, worldName, askedAt: Date.now() };
    if (record && !record.title) forgetAsked(record.key);
    setCouldNotAsk(false);
    setKept(next);
    saveAsked(next);
    start(async () => {
      try {
        await askForAnother(world, next.key);
      } catch {
        forgetAsked(next.key);
        setKept(null);
        setCouldNotAsk(true);
      }
    });
  }

  function ready(title: NonNullable<AskedTitle["title"]>) {
    if (!record) return;
    const done = { ...record, title };
    setKept(done);
    saveAsked(done);
  }

  if (record?.title) return <Developed title={record.title} onAsk={ask} />;
  if (record) return <Developing record={record} onAsk={ask} onReady={ready} />;

  return (
    <div className={styles.slot}>
      <p>None of these? A new title is planned for you alone, in about three minutes.</p>
      {couldNotAsk ? (
        <p className={styles.slotNote} role="status">
          It could not be asked for just now.
        </p>
      ) : null}
      <button type="button" className={`textlink ${styles.ask}`} onClick={ask}>
        Ask for another
      </button>
    </div>
  );
}

function Developing({ record, onAsk, onReady }: { record: AskedTitle; onAsk: () => void; onReady: (title: NonNullable<AskedTitle["title"]>) => void }) {
  const [phase, setPhase] = useState<AskPhase>(() => askPhase(undefined, record.askedAt, Date.now()));
  const ready = useRef(onReady);
  useEffect(() => {
    ready.current = onReady;
  });

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await askedStatus(record.key);
        if (!live) return;
        setPhase(askPhase(next.status, new Date(next.startedAt).getTime(), Date.now()));
        if (next.status === "ready" && next.title) {
          const { slug, title: name, hook, question } = next.title;
          ready.current({ slug, name, hook, question });
          return;
        }
        if (next.status === "failed") return;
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
  }, [record.key]);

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
      <Cover title={blankCover()} stage="blank" live heading="p" />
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

function Developed({ title: { slug, name, hook, question }, onAsk }: { title: NonNullable<AskedTitle["title"]>; onAsk: () => void }) {
  return (
    <div>
      <Link href={`/t/${slug}`} className={styles.coverLink} aria-label={`${name}. Planned for you. Read the back cover.`}>
        <Cover title={coverTitle({ slug, title: name, hook, question, genre: "mystery" })} heading="p" />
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
