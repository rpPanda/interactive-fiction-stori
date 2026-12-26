"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { BoundBook } from "@/components/BoundBook";
import { Cover, type CoverTitle } from "@/components/Cover";
import { Spine } from "@/components/Spine";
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
import { askSlug, beginNewEdition, keepAskedTitle, readEdition, readLocal, ownName, readProgress, removeEdition, splitKey, unsaveTitle, useEditions, useSaved, writeLocal, type Edition, type SavedTitle } from "@/lib/edition";
import { permittedEditionTerms } from "@/app/t/[slug]/read/actions";
import { coverOf, lengthKind } from "@/lib/titles";
import { authClient } from "@/src/auth/client";
import { readLiveProgress } from "@/app/t/[slug]/read/actions";
import { WORLD_CLOSED } from "@/src/publishing/messages";
import { askedStatus } from "@/app/w/actions";
import { savedTitleStatus, type SavedTitleStatus } from "@/app/library/actions";
import { cancelReadyNotice, worldClothsByName } from "./actions";
import type { ReadyNotice } from "@/src/story/ask";
import { askPhase, POLL_MS } from "@/app/w/[world]/rules";
import { bindingOf, spineWidth, type Cloth } from "@/lib/cloth";
import { LENGTH_CHAPTERS } from "@/src/story/terms";
import styles from "./books.module.css";

const REFRESH = 15_000; // how long before a book whose next chapter is being set is read again; doubled each time, up to REFRESH_CAP
const REFRESH_CAP = 300_000;
const POLL_CAP = 30_000; // the longest wait between checks of a request still being planned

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
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? null;
  const signedIn = Boolean(userId);
  const saved = useSaved();
  const router = useRouter();
  const now = useOpenedAt();
  const [cloths, setCloths] = useState<Record<string, Cloth>>({}); // by world, for books opened before editions kept theirs
  const shelf = useMemo(() => (records ? sortBooks(records, cloths) : null), [records, cloths]);
  const unclothed = Boolean(records?.some(([, edition]) => edition.title && !edition.cloth));
  useEffect(() => {
    if (unclothed) void worldClothsByName().then(setCloths, () => {});
  }, [unclothed]);
  const [stories, setStories] = useState<Record<string, StoryGlance | null>>({});
  const [closed, setClosed] = useState<Record<string, boolean>>({}); // stories whose world has been closed by its author
  const [readyNotices, setReadyNotices] = useState<Record<string, ReadyNotice>>({});
  const [savedStatuses, setSavedStatuses] = useState<{ key: string; byPlanId: Record<string, SavedTitleStatus> }>({ key: "", byPlanId: {} });
  const savedStatusKey = JSON.stringify([userId, saved?.map(([planId, title]) => [planId, title.savedAt]) ?? null]);

  useEffect(() => {
    if (!saved || !userId || !saved.length) return;

    let live = true;
    void Promise.all(
      saved.map(async ([planId]) => {
        try {
          return [planId, await savedTitleStatus(userId, planId)] as const;
        } catch {
          return [planId, { ok: false as const, error: "This saved title could not be checked. Try again." }] as const;
        }
      }),
    ).then((statuses) => {
      if (live) setSavedStatuses({ key: savedStatusKey, byPlanId: Object.fromEntries(statuses) });
    });
    return () => {
      live = false;
    };
  }, [saved, savedStatusKey, userId]);

  useEffect(() => {
    if (!saved || !records) return;
    for (const planId of begunSavedPlanIds(saved, records)) unsaveTitle(planId);
  }, [records, saved]);

  // The engine knows how far each story has come. Every book is read once; after that, only books whose next chapter is not written
  // yet are read again, while the tab is in view, backing off until which books those are changes.
  const ids = shelf ? [...shelf.reading, ...shelf.finished].flatMap((b) => (b.storyId ? [b.storyId] : [])) : [];
  const key = ids.join(",");
  const setting = shelf?.reading.flatMap((b) => {
    const s = stories[b.storyId ?? ""];
    return b.storyId && s && !s.chapters.at(-1)?.complete ? [b.storyId] : [];
  }) ?? [];
  const settingKey = setting.join(",");
  const readStories = useCallback((list: string[], live: () => boolean) => {
    for (const id of list) {
      readLiveProgress(id)
        .catch(() => null)
        .then((story) => {
          if (!live()) return;
          // Only a story has chapters; the other answer says its world is closed.
          if (story && !("chapters" in story)) return setClosed((c) => ({ ...c, [id]: true }));
          setClosed((c) => ({ ...c, [id]: false }));
          setStories((s) => ({ ...s, [id]: story ?? s[id] ?? null }));
        });
    }
  }, []);
  useEffect(() => {
    let stop = false;
    readStories(key.split(",").filter(Boolean), () => !stop);
    return () => {
      stop = true;
    };
  }, [key, readStories]);
  useEffect(() => {
    if (!settingKey) return;
    let stop = false;
    let wait = REFRESH;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      timer = setTimeout(() => {
        readStories(settingKey.split(","), () => !stop);
        wait = Math.min(wait * 2, REFRESH_CAP);
        again();
      }, wait);
    };
    const visibility = () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      readStories(settingKey.split(","), () => !stop);
      again();
    };
    if (document.visibilityState === "visible") again();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [settingKey, readStories]);

  // A title asked for turns into its own edition as soon as it is planned, whichever page the reader is on.
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [notStarted, setNotStarted] = useState(false); // the browser would not keep the finished edition beside a new one
  // Requests still being planned, and planned ones whose ready email is still outstanding, are read from the server.
  const waiting = JSON.stringify(
    shelf
      ? [
          ...shelf.asked.map((a) => ({ askKey: a.key, world: a.world as string | null, notify: a.emailWhenReady === true })),
          ...shelf.ready.flatMap((b) => (b.edition.readyNoticeAskKey ? [{ askKey: b.edition.readyNoticeAskKey, world: null, notify: true }] : [])),
        ]
      : [],
  );
  useEffect(() => {
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const { askKey, world, notify } of JSON.parse(waiting) as { askKey: string; world: string | null; notify: boolean }[]) {
      let wait = POLL_MS;
      const poll = async () => {
        try {
          const next = await askedStatus(askKey);
          if (!live) return;
          const notice = next && "readyNotice" in next ? next.readyNotice : undefined;
          if (notify && notice) setReadyNotices((n) => ({ ...n, [askKey]: notice }));
          const message = askStatusFailure(next);
          if (message !== null) {
            setFailed((f) => ({ ...f, [askKey]: message }));
            return;
          }
          if (!next || "error" in next) return;
          if (next.status === "ready" && next.title && world) keepAskedTitle(askKey, world, next.title, undefined, notify ? askKey : undefined);
          if (next.status === "ready" && notice !== "pending") return;
        } catch {
          // The connection dropped; the title is still being planned. Ask again shortly.
        }
        if (live) {
          timers.push(setTimeout(poll, wait));
          wait = Math.min(wait * 2, POLL_CAP);
        }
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
                Being prepared <span>{shelf.asked.length}</span>
              </h2>
              <ul className={styles.books}>
                {shelf.asked.map((a) => (
                  <AskedRow key={a.key} ask={a} now={now} failed={failed[a.key] ?? null} notice={readyNotices[a.key]} />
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
                  <ReadyRow key={b.key} book={b} notice={b.edition.readyNoticeAskKey ? readyNotices[b.edition.readyNoticeAskKey] : undefined} />
                ))}
              </ul>
            </section>
          ) : null
        }
        saved={saved?.length ? (
          <SavedForLaterSection
            saved={saved}
            statusByPlanId={savedStatuses.key === savedStatusKey ? savedStatuses.byPlanId : {}}
          />
        ) : null}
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
              <FinishedShelf
                books={shelf.finished}
                chapters={chaptersRead}
                row={(b, taken) => (
                  <FinishedRow
                    chapters={chaptersRead(b)}
                    taken={taken}
                    key={b.key}
                    book={b}
                    story={stories[b.storyId ?? ""] ?? null}
                    closed={Boolean(closed[b.storyId ?? ""])}
                    now={now}
                    onNewEdition={async () => {
                      const permitted = await permittedEditionTerms(b.slug, readEdition(b.slug)).catch(() => undefined);
                      if (beginNewEdition(b.slug, permitted) === null) return setNotStarted(true);
                      router.push(b.href);
                    }}
                  />
                )}
              />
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
  saved,
  finished,
}: {
  reading: ReactNode;
  planning: ReactNode;
  ready: ReactNode;
  saved: ReactNode;
  finished: ReactNode;
}) {
  return (
    <>
      {reading}
      {planning}
      {ready}
      {saved}
      {finished}
    </>
  );
}

export function begunSavedPlanIds(saved: [string, SavedTitle][], records: [string, Edition][]) {
  const editionSlugs = new Set(records.map(([key]) => splitKey(key).slug));
  return saved.flatMap(([planId, title]) => (editionSlugs.has(title.slug) ? [planId] : []));
}

export function SavedForLaterSection({
  saved,
  statusByPlanId,
}: {
  saved: [string, SavedTitle][];
  statusByPlanId: Record<string, SavedTitleStatus>;
}) {
  if (!saved.length) return null;

  return (
    <section aria-labelledby="saved-for-later">
      <h2 className={styles.shelfHeading} id="saved-for-later">Saved for later</h2>
      <p className={styles.ed}>Saved titles stay in this browser and are cleared when you sign out or switch accounts.</p>
      <ul className={styles.books}>
        {saved.map(([planId, savedTitle]) => {
          const status = statusByPlanId[planId];
          const title = status?.ok ? status.title : null;
          const message = !status
            ? "Checking title…"
            : !status.ok
              ? status.error
              : title
                ? null
                : "No longer on the shelf";

          return (
            <li className={styles.book} key={planId}>
              <div>
                <h3 className={styles.t}>{title?.title ?? savedTitle.title}</h3>
                <p className={styles.ed}>{title?.world ?? savedTitle.world}</p>
                {message ? <p className={styles.when} role="status">{message}</p> : null}
              </div>
              <div className={styles.acts}>
                {title ? <Link href={`/t/${title.slug}`} className="textlink">Open</Link> : null}
                <button
                  type="button"
                  className="textlink"
                  aria-label={`Remove ${savedTitle.title} from saved titles`}
                  onClick={() => unsaveTitle(planId)}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Edition({ book }: { book: Book }) {
  const rest = [book.world, book.telling, book.length ? lengthKind(book.length) : null].filter(Boolean).join(" · ");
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
      <Cover title={coverOf(book)} number={book.number} printedFor={ownName(book.edition.name)} heading="p" sizes="9.5rem" />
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
        {lines.where ? <p className={styles.where}>{lines.where}</p> : null}
        <p className={styles.when}>{closed ? WORLD_CLOSED : lines.when}</p>
      </div>
      <div className={styles.acts}>
        <Link href={book.href} className={primary ? "button" : "textlink"} aria-label={`Continue reading ${book.title}`}>
          Continue reading
        </Link>
      </div>
    </li>
  );
}

const FINISHED_ON = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** How long a finished book is: a choice closed every chapter but the last. The browser knows it at once, so the shelf never re-spaces itself. */
function chaptersRead(book: Book): number {
  const turns = readProgress(book.edition).made.length;
  return turns ? turns + 1 : LENGTH_CHAPTERS[book.length ?? "short"].target;
}

/** The stories whose books this browser has already stood on the shelf, so a book slides in once, the first time it is seen there. */
const SHELVED_KEY = "eoo:shelved";

/** The newest finished book, when it has not stood on the shelf before. A browser with no record (its first look) moves only an only book. */
export function arrivingBook(books: readonly Book[], seen: string | null): string | null {
  const newest = books[0];
  if (!newest) return null;
  const fresh = seen === null ? books.length === 1 : !seen.split("\n").includes(newest.storyId ?? newest.key);
  return fresh ? newest.key : null;
}

/** The finished books, spine out in the order they were finished, each in its own binding and a longer book thicker; the one taken down is shown whole beneath. */
export function FinishedShelf({ books, chapters, row }: { books: Book[]; chapters: (book: Book) => number; row: (book: Book, taken: boolean) => ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [arriving] = useState(() => arrivingBook(books, readLocal(SHELVED_KEY)));
  const taken = useRef<HTMLUListElement>(null);
  const shown = books.find((b) => b.key === picked) ?? books[0];
  const shelved = books.map((b) => b.storyId ?? b.key).join("\n");
  useEffect(() => writeLocal(SHELVED_KEY, shelved), [shelved]);
  // On a phone the book taken down may stand below the fold, under several shelves.
  useEffect(() => {
    if (!picked) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    taken.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [picked]);
  return (
    <>
      <ul className={styles.spines}>
        {books.toReversed().map((b) => (
          <li key={b.key} style={{ width: spineWidth(chapters(b)), "--short": bindingOf(b.slug, b.cloth)?.short } as CSSProperties} data-arriving={b.key === arriving || undefined}>
            <button
              type="button"
              className={styles.spine}
              data-shelved={b.storyId ?? b.key}
              aria-pressed={b === shown}
              aria-label={b.number ? `${b.title}, ${formatNumber(b.number)}` : b.title}
              onClick={() => setPicked(b.key)}
            >
              <Spine title={b} number={b.number} />
            </button>
          </li>
        ))}
      </ul>
      <ul className={styles.books} ref={taken}>
        {row(shown, picked !== null)}
      </ul>
    </>
  );
}

function FinishedRow({
  book,
  chapters,
  taken,
  story,
  closed,
  now,
  onNewEdition,
}: {
  book: Book;
  chapters: number;
  /** The reader has just taken it off the shelf. */
  taken: boolean;
  story: StoryGlance | null;
  closed: boolean;
  now: number;
  onNewEdition: () => void;
}) {
  const line = finishedLine(book, story, now);
  return (
    <li className={`${styles.book} ${styles.done}`}>
      <BoundBook key={book.key} title={coverOf(book)} number={book.number} printedFor={ownName(book.edition.name)} chapters={chapters} ending={story?.ending?.line} finishedOn={book.edition.endedOn ? FINISHED_ON.format(new Date(`${book.edition.endedOn}T00:00:00Z`)) : null} enter={taken} />
      <div>
        <h3 className={styles.t}>{book.title}</h3>
        <Edition book={book} />
        {story?.ending ? <p className={styles.ended}>{story.ending.line}</p> : null}
        {closed ? <p className={styles.when}>{WORLD_CLOSED}</p> : line ? <p className={styles.when}>{line}</p> : null}
      </div>
      <div className={styles.acts}>
        <Link href={`${book.href}${book.href.includes("?") ? "&" : "?"}again=1`} className="textlink" aria-label={`Read it again: ${book.title}`}>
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

function ReadyRow({ book, notice }: { book: Book; notice?: ReadyNotice }) {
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
        {book.edition.readyNoticeAskKey ? <ReadyNoticeControl askKey={book.edition.readyNoticeAskKey} status={notice} /> : null}
        <Link href={book.href} className="textlink" aria-label={`Read its back cover: ${book.title}`}>
          Read its back cover
        </Link>
      </div>
    </li>
  );
}

function AskedRow({ ask, now, failed, notice }: { ask: Asked; now: number; failed: string | null; notice?: ReadyNotice }) {
  const slow = askPhase(undefined, ask.at, now, ask.length) === "slow";
  const blank: CoverTitle = {
    slug: `ask-${ask.key}`,
    title: "Being prepared",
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
          {failed ?? (slow ? "This is taking longer than usual." : "Being prepared for you.")}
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
      ) : ask.emailWhenReady ? (
        <div className={styles.acts}>
          <ReadyNoticeControl askKey={ask.key} status={notice} />
        </div>
      ) : null}
    </li>
  );
}

const NOTICE_LINES: Record<ReadyNotice, string> = {
  none: "",
  pending: "We’ll email you when it is ready.",
  attempting: "A ready email is being sent, or could not be. It will not be sent again.",
  sent: "A ready email was sent.",
  failed: "The ready email could not be sent. It will not be sent again.",
  cancelled: "No ready email will be sent.",
};

function ReadyNoticeControl({ askKey, status }: { askKey: string; status?: ReadyNotice }) {
  const [cancelled, setCancelled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const current = cancelled ? "cancelled" : status;
  if (!current || current === "none") return null;

  async function cancel() {
    setBusy(true);
    setProblem(null);
    try {
      if (await cancelReadyNotice(askKey)) setCancelled(true);
      else setProblem("Could not cancel: the email may already have started. Try again.");
    } catch {
      setProblem("We could not cancel the email. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className={styles.when} role="status">{problem ?? NOTICE_LINES[current]}</p>
      {current === "pending" ? (
        <button type="button" className="textlink" onClick={cancel} disabled={busy}>
          Cancel ready email
        </button>
      ) : null}
    </div>
  );
}
