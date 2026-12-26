"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatNumber, type Genre } from "@/lib/catalogue";
import type { Cloth } from "@/lib/cloth";
import { sortBooks } from "@/lib/books";
import { useEditions } from "@/lib/edition";
import type { StoryTags } from "@/src/story/tags";
import { SaveForLater } from "./SaveForLater";
import { bandStyle, Cover, type CoverStage, type CoverTitle } from "./Cover";
import { Mark } from "./Mark";
import styles from "./Shelf.module.css";

/** A title on the shelf: its cover, where its back cover is, and the two lines under it. */
export type ShelfTitle = CoverTitle & {
  planId?: string;
  world?: { name: string };
  tags?: StoryTags;
  href: string;
  kind: string; // "Mystery · Sherlock Holmes’s London"
  note: string | null; // "From about 20 minutes"
};

/** A book the reader is part-way through, standing spine-out before the covers. */
export type InProgress = {
  slug: string;
  href: string;
  title: string;
  genre: Genre;
  cloth?: Cloth | null;
  thread?: Genre;
  number: number;
  chapter: number;
  of?: number; // about how many chapters, when known
  elsewhere?: boolean; // last read on another device
  finished?: boolean;
};

type Props = {
  titles: ShelfTitle[];
  emerge?: boolean; // covers arrive one at a time instead of all at once
  inProgress?: InProgress | "browser" | null; // "browser": the book this browser was last reading
  label: string;
  welcome?: ReactNode; // a line above the covers; the page decides whom it is for
  filters?: ReactNode; // optional controls above the covers
  emptyState?: ReactNode; // shown when no fresh covers remain
  save?: boolean; // offer save-for-later controls on this live shelf
  small?: boolean; // five to a row, under something larger that has already said where the reader is
  more?: ReactNode; // a link to the rest of the list, under the covers
  extended?: boolean; // more of this list was asked for, so the row keeps the place the reader has reached
};

const TITLE_STEP = 450;
const TRAY_WAIT = 1600;
const DEVELOP = 2600;

function useEmergence(count: number, enabled: boolean) {
  const [stages, setStages] = useState<CoverStage[]>(() =>
    Array.from({ length: count }, () => (enabled ? "blank" : "ready")),
  );
  const [live, setLive] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const timers: number[] = [];
    let at = 500;
    const set = (i: number, stage: CoverStage) =>
      setStages((s) => s.map((v, j) => (j === i ? stage : v)));
    for (let i = 0; i < count; i++) {
      timers.push(window.setTimeout(() => set(i, "titled"), at));
      at += TITLE_STEP;
    }
    for (let i = 0; i < count; i++) {
      timers.push(window.setTimeout(() => setLive(i), at));
      at += TRAY_WAIT;
      timers.push(
        window.setTimeout(() => {
          setLive(null);
          set(i, "developing");
        }, at),
      );
      at += DEVELOP;
      timers.push(window.setTimeout(() => set(i, "ready"), at));
    }
    return () => timers.forEach(window.clearTimeout);
  }, [count, enabled]);

  return { stages, live };
}

function statusLine(stages: CoverStage[]) {
  const titled = stages.filter((s) => s !== "blank").length;
  const ready = stages.filter((s) => s === "ready").length;
  if (titled === 0) return "Printing titles.";
  if (ready === stages.length) return "All covers are ready.";
  if (titled < stages.length) return `${titled} of ${stages.length} titles printed.`;
  return `The titles are ready to read. Covers developing: ${ready} of ${stages.length} done.`;
}

export function Shelf({ titles, emerge = false, inProgress = null, label, welcome, filters, emptyState, save = false, small = false, more, extended = false }: Props) {
  const mine = useInProgress(inProgress);
  // A book being read is not also offered as a fresh title on the same shelf.
  const shown = emerge ? titles : titles.filter((t) => t.slug !== mine?.slug);
  const { stages, live } = useEmergence(shown.length, emerge);
  // A new search starts from its first cover, however far along the last one's row the reader was; "Show more" only adds covers at the end.
  const row = useRef<HTMLOListElement>(null);
  const standing = shown.map((t) => t.slug).join(" ");
  useEffect(() => {
    if (!extended) row.current?.scrollTo({ left: 0, behavior: "instant" });
  }, [standing, extended]);

  return (
    <section className={styles.shelf} aria-label={label} data-small={small || undefined}>
      {welcome}
      {filters}
      {emerge ? (
        <p className={styles.status} role="status">
          {statusLine(stages)}
        </p>
      ) : null}
      <div className={styles.stage}>
        {mine && !small ? <Continue {...mine} /> : null}
        {shown.length ? (
          <ol className={styles.row} ref={row}>
            {shown.map((t, i) => (
              <li key={t.slug} className={styles.item}>
                <Link
                  href={t.href}
                  className={styles.link}
                  aria-label={`${t.title}. ${t.question} ${t.hook} ${t.kind}. ${t.note ? `${t.note}. ` : ""}Read the back cover.`}
                  data-pending={stages[i] === "blank" || undefined}
                >
                  <Cover
                    title={t}
                    stage={stages[i]}
                    live={live === i}
                    heading={small ? "h3" : "h2"}
                    priority={!small && i < 2}
                    sizes={small ? "(max-width: 700px) 60vw, 18vw" : "(max-width: 700px) 80vw, 30vw"}
                  />
                </Link>
                <p className={styles.caption}>
                  <span className={styles.genre}>{t.kind}</span>
                  {t.tags && !small ? (
                    <span className={styles.tagline}>
                      {[t.tags.pace[0], t.tags.ending[0], t.tags.era[0], ...t.tags.moods.slice(0, 3)].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                  {t.note ? <span className={styles.sample}>{t.note}</span> : null}
                </p>
                {save && t.planId && t.world ? <SaveForLater title={{ planId: t.planId, slug: t.slug, title: t.title, world: t.world }} /> : null}
              </li>
            ))}
          </ol>
        ) : emptyState ? (
          <div className={styles.empty} role="status">
            {emptyState}
          </div>
        ) : null}
      </div>
      {more ? <p className={styles.more}>{more}</p> : null}
    </section>
  );
}

/** The book to stand first: the one given, or the one this browser was last reading. */
function useInProgress(inProgress: InProgress | "browser" | null): InProgress | null {
  const records = useEditions();
  if (inProgress !== "browser") return inProgress;
  const book = records ? sortBooks(records).reading[0] : undefined;
  if (!book) return null;
  return {
    slug: book.slug,
    href: book.href,
    title: book.title,
    genre: book.genre,
    cloth: book.cloth,
    number: book.number ?? 0,
    chapter: book.edition.chapter ?? 1,
  };
}

// A story's length is a target, so the shelf never promises an exact count.
function Continue({ slug, href, title, genre, cloth, thread, number, chapter, of, elsewhere, finished }: InProgress) {
  const where = elsewhere ? "Last read on another device. " : "";
  const progress = of === undefined ? `Chapter ${chapter}` : `Chapter ${chapter} of about ${of}`;
  const label = finished
    ? `${title}, ${formatNumber(number)}, finished. Open the bound edition.`
    : `Continue ${title}, ${formatNumber(number)}, ${progress.toLowerCase()}. ${where}`;
  return (
    <div className={styles.continueItem}>
      <Link href={href} className={styles.spine} style={bandStyle({ slug, genre, cloth, thread })} aria-label={label}>
        <Mark className={styles.spineMark} />
        <span className={styles.spineTitle}>{title}</span>
        <span className={styles.spineNumber}>{formatNumber(number)}</span>
      </Link>
      <p className={styles.caption}>
        <span className={styles.genre}>{finished ? "Finished" : progress}</span>
        {finished ? null : (
          <span className={styles.sample}>{elsewhere ? "Last read on another device" : "Continue"}</span>
        )}
      </p>
    </div>
  );
}
