"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Cover, type CoverTitle } from "@/components/Cover";
import { formatNumber, knownGenre } from "@/lib/catalogue";
import {
  finishedLine,
  placeLines,
  plate,
  sortBooks,
  tally,
  whenLine,
  type Asked,
  type Book,
  type StoryGlance,
} from "@/lib/books";
import { askSlug, beginNewEdition, keepAskedTitle, removeEdition, useEditions } from "@/lib/edition";
import { coverOf, planningTime } from "@/lib/titles";
import { authClient } from "@/src/auth/client";
import { readLiveProgress } from "@/app/t/[slug]/read/actions";
import { WORLD_CLOSED } from "@/src/publishing/messages";
import { askedStatus } from "@/app/w/actions";
import { askPhase, POLL_MS } from "@/app/w/[world]/rules";
import styles from "./books.module.css";

const REFRESH = 15_000; // how often a book whose next chapter is being set is read again

const noop = () => () => {};

/** Returned errors and missing requests are finished answers; network rejections remain retryable. */
export function askStatusFailure(next: Awaited<ReturnType<typeof askedStatus>>): string | null {
  if (next === null) return "This request could not be found.";
  if ("error" in next) return next.error;
  return next.status === "failed" ? "It could not be planned." : null;
}

/** The moment this page was opened, which only the browser knows; null while the server renders. */
function useOpenedAt() {
  const at = useRef<number | null>(null);
  return useSyncExternalStore(
    noop,
    () => (at.current ??= Date.now()),
    () => null,
  );
}

/** `tonight`: what an empty shelf offers instead, rendered by the server. */
export function Books({ tonight }: { tonight: ReactNode }) {
  const records = useEditions();
  const signedIn = Boolean(authClient.useSession().data);
  const router = useRouter();
  const now = useOpenedAt();
  const shelf = useMemo(() => (records ? sortBooks(records) : null), [records]);
  const [stories, setStories] = useState<Record<string, StoryGlance | null>>({});
  const [closed, setClosed] = useState<Record<string, boolean>>({}); // stories whose world has been closed by its author

  // The engine knows how far each story has come. Books whose next chapter is not written are read again until it is.
  const ids = shelf ? [...shelf.reading, ...shelf.finished].flatMap((b) => (b.storyId ? [b.storyId] : [])) : [];
  const key = ids.join(",");
  const setting = shelf?.reading.some((b) => {
    const s = stories[b.storyId ?? ""];
    return s && !s.chapters.at(-1)?.complete;
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!setting) return;
    const every = window.setInterval(() => setTick((n) => n + 1), REFRESH);
    return () => window.clearInterval(every);
  }, [setting]);
  useEffect(() => {
    let stop = false;
    for (const id of key.split(",").filter(Boolean)) {
      readLiveProgress(id)
        .catch(() => null)
        .then((story) => {
          if (stop) return;
          // Only a story has chapters; the other answer says its world is closed.
          if (story && !("chapters" in story)) return setClosed((c) => ({ ...c, [id]: true }));
          setClosed((c) => ({ ...c, [id]: false }));
          setStories((s) => ({ ...s, [id]: story ?? s[id] ?? null }));
        });
    }
    return () => {
      stop = true;
    };
  }, [key, tick]);

  // A title asked for turns into its own edition as soon as it is planned, whichever page the reader is on.
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [notStarted, setNotStarted] = useState(false); // the browser would not keep the finished edition beside a new one
  const waiting = JSON.stringify(shelf?.asked.map((a) => [a.key, a.world]) ?? []);
  useEffect(() => {
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const [askKey, world] of JSON.parse(waiting) as [string, string][]) {
      const poll = async () => {
        try {
          const next = await askedStatus(askKey);
          if (!live) return;
          const message = askStatusFailure(next);
          if (message !== null) {
            setFailed((f) => ({ ...f, [askKey]: message }));
            return;
          }
          if (!next || "error" in next) return;
          if (next.status === "ready" && next.title) return keepAskedTitle(askKey, world, next.title);
        } catch {
          // The connection dropped; the title is still being planned. Ask again shortly.
        }
        if (live) timers.push(setTimeout(poll, POLL_MS));
      };
      void poll();
    }
    return () => {
      live = false;
      timers.forEach(clearTimeout);
    };
  }, [waiting]);

  if (!shelf || now === null) return null;
  const p = plate(shelf);
  const empty = p.editions === 0 && shelf.ready.length === 0 && shelf.asked.length === 0;

  return (
    <>
      <section className={styles.plate} aria-label="Your bookplate">
        <div>
          <p className={styles.printedFor}>Printed for</p>
          <h1 className={styles.headline}>{p.name ?? "You"}</h1>
          <p className={styles.tally}>{tally(p, now)}</p>
        </div>
        <p className={styles.cardline}>{signedIn ? "Kept in your account, and in this browser." : "Kept in this browser, on this device."}</p>
      </section>

      <BookSections
        reading={
          shelf.reading.length ? (
            <section aria-labelledby="reading">
              <h2 className={styles.shelfHeading} id="reading">
                Reading now <span>{shelf.reading.length}</span>
              </h2>
              <ul className={styles.books}>
                {shelf.reading.map((b, i) => (
                  <ReadingRow key={b.key} book={b} story={stories[b.storyId ?? ""] ?? null} closed={Boolean(closed[b.storyId ?? ""])} now={now} primary={i === 0} />
                ))}
              </ul>
            </section>
          ) : null
        }
        planning={
          shelf.asked.length ? (
            <section aria-labelledby="planning">
              <h2 className={styles.shelfHeading} id="planning">
                Being planned <span>{shelf.asked.length}</span>
              </h2>
              <ul className={styles.books}>
                {shelf.asked.map((a) => (
                  <AskedRow key={a.key} ask={a} now={now} failed={failed[a.key] ?? null} />
                ))}
              </ul>
            </section>
          ) : null
        }
        ready={
          shelf.ready.length ? (
            <section aria-labelledby="ready">
              <h2 className={styles.shelfHeading} id="ready">
                Ready for you <span>{shelf.ready.length}</span>
              </h2>
              <ul className={styles.books}>
                {shelf.ready.map((b) => (
                  <ReadyRow key={b.key} book={b} />
                ))}
              </ul>
            </section>
          ) : null
        }
        finished={
          shelf.finished.length ? (
            <section aria-labelledby="finished">
              <h2 className={styles.shelfHeading} id="finished">
                Finished <span>{shelf.finished.length}</span>
              </h2>
              {notStarted ? (
                <p className={styles.where} role="status">
                  A new edition can’t be started on this device now. Your finished edition is as it was.
                </p>
              ) : null}
              <ul className={styles.books}>
                {shelf.finished.map((b) => (
                  <FinishedRow
                    key={b.key}
                    book={b}
                    story={stories[b.storyId ?? ""] ?? null}
                    closed={Boolean(closed[b.storyId ?? ""])}
                    now={now}
                    onNewEdition={() => {
                      if (beginNewEdition(b.slug) === null) return setNotStarted(true);
                      router.push(b.href);
                    }}
                  />
                ))}
              </ul>
            </section>
          ) : null
        }
      />

      {empty ? (
        <section className={styles.empty} aria-label="No books yet">
          <p>
            Every book you open stands here, finished or not, with your place kept. Tonight’s titles are ready.
          </p>
          {tonight}
        </section>
      ) : null}
    </>
  );
}

export function BookSections({
  reading,
  planning,
  ready,
  finished,
}: {
  reading: ReactNode;
  planning: ReactNode;
  ready: ReactNode;
  finished: ReactNode;
}) {
  return (
    <>
      {reading}
      {planning}
      {ready}
      {finished}
    </>
  );
}

function Edition({ book }: { book: Book }) {
  const rest = [book.world, book.telling].filter(Boolean).join(" · ");
  return (
    <p className={styles.ed}>
      {book.number ? formatNumber(book.number) : "No. ____"}
      {rest ? <span> · {rest}</span> : null}
    </p>
  );
}

function CoverLink({ book }: { book: Book }) {
  // The title beside it is the link's name; the cover is the same link for a pointer.
  return (
    <Link href={book.href} className={styles.coverLink} aria-hidden="true" tabIndex={-1}>
      <Cover title={coverOf(book)} number={book.number} heading="p" sizes="9.5rem" />
    </Link>
  );
}

function ReadingRow({ book, story, closed, now, primary }: { book: Book; story: StoryGlance | null; closed: boolean; now: number; primary: boolean }) {
  const lines = placeLines(book, story, now);
  return (
    <li className={styles.book}>
      <CoverLink book={book} />
      <div>
        <h3 className={styles.t}>{book.title}</h3>
        <Edition book={book} />
        <p className={styles.where}>{lines.where}</p>
        <p className={styles.when}>{closed ? WORLD_CLOSED : lines.when}</p>
      </div>
      <div className={styles.acts}>
        <Link href={book.href} className={primary ? "button" : "textlink"} aria-label={`Continue ${book.title}`}>
          Continue
        </Link>
      </div>
    </li>
  );
}

function FinishedRow({
  book,
  story,
  closed,
  now,
  onNewEdition,
}: {
  book: Book;
  story: StoryGlance | null;
  closed: boolean;
  now: number;
  onNewEdition: () => void;
}) {
  const line = finishedLine(book, story, now);
  return (
    <li className={`${styles.book} ${styles.done}`}>
      <CoverLink book={book} />
      <div>
        <h3 className={styles.t}>{book.title}</h3>
        <Edition book={book} />
        {story?.ending ? <p className={styles.ended}>{story.ending.line}</p> : null}
        {closed ? <p className={styles.when}>{WORLD_CLOSED}</p> : line ? <p className={styles.when}>{line}</p> : null}
      </div>
      <div className={styles.acts}>
        <Link href={`${book.href}${book.href.includes("?") ? "&" : "?"}again=1`} className="textlink" aria-label={`Read ${book.title} again`}>
          Read it again
        </Link>
        {book.key === book.slug ? (
          <button type="button" className="textlink" onClick={onNewEdition} aria-label={`Begin a new edition of ${book.title}`}>
            Begin a new edition
          </button>
        ) : null}
      </div>
    </li>
  );
}

function ReadyRow({ book }: { book: Book }) {
  const rest = [book.world, book.telling].filter(Boolean).join(" · ");
  return (
    <li className={styles.book}>
      <CoverLink book={book} />
      <div>
        <h3 className={styles.t}>{book.title}</h3>
        {rest ? <p className={styles.ed}>{rest}</p> : null}
        <p className={styles.where}>Planned for you.</p>
        <p className={styles.when}>It is ready to open.</p>
      </div>
      <div className={styles.acts}>
        <Link href={book.href} className="textlink" aria-label={`Read the back cover of ${book.title}`}>
          Read its back cover
        </Link>
      </div>
    </li>
  );
}

function AskedRow({ ask, now, failed }: { ask: Asked; now: number; failed: string | null }) {
  const slow = askPhase(undefined, ask.at, now, ask.length) === "slow";
  const blank: CoverTitle = {
    slug: `ask-${ask.key}`,
    title: "Being planned",
    hook: "",
    genre: knownGenre(ask.genre),
    question: "",
    cover: { src: null, alt: "A cover not yet printed" },
  };
  return (
    <li className={styles.book}>
      <div className={styles.coverLink} aria-hidden="true">
        <Cover title={blank} stage="blank" heading="p" sizes="9.5rem" />
      </div>
      <div>
        <h3 className={styles.t}>A new title in {ask.world}</h3>
        <p className={styles.ed}>Asked {whenLine(ask.at, now)}</p>
        <p className={styles.where} role={failed ? "status" : undefined}>
          {failed ?? (slow ? "This is taking longer than usual." : `Being planned for you, in ${planningTime(ask.length ?? "short")}.`)}
        </p>
        <p className={styles.when}>{failed ? "You can remove it here or return to The worlds to ask again." : "It will open here when it is ready."}</p>
      </div>
      {failed ? (
        <div className={styles.acts}>
          <Link href="/#worlds" className="textlink">
            The worlds
          </Link>
          <button type="button" className="textlink" onClick={() => removeEdition(askSlug(ask.key))}>
            Remove
          </button>
        </div>
      ) : null}
    </li>
  );
}
