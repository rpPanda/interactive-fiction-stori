"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatNumber, genreLine, getTitle, LENGTHS, type Length, type Title } from "@/lib/catalogue";
import { useCurrentSlug, useEdition } from "@/lib/edition";
import { bandStyle, Cover, type CoverStage } from "./Cover";
import { Mark } from "./Mark";
import styles from "./Shelf.module.css";

export type InProgress = {
  slug: string;
  number: number;
  chapter: number;
  elsewhere?: boolean; // last read on another device
  sample?: boolean; // a demonstration reader, shown at the reading page's resume sample
};

type Props = {
  titles: Title[];
  emerge?: boolean; // covers arrive one at a time instead of all at once
  inProgress?: InProgress | "browser" | null; // "browser": whatever this browser has open
  label: string;
  samples?: boolean; // synthetic titles, which live under /samples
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
  if (titled === 0) return "Printing three titles.";
  if (ready === stages.length) return "All three covers are ready.";
  if (titled < stages.length) return `${titled} of ${stages.length} titles printed.`;
  return `The titles are ready to read. Covers developing: ${ready} of ${stages.length} done.`;
}

export function Shelf({ titles, emerge = false, inProgress = null, label, samples = false }: Props) {
  const root = samples ? "/samples" : "/t";
  const { stages, live } = useEmergence(titles.length, emerge);

  return (
    <section className={styles.shelf} aria-label={label}>
      {emerge ? (
        <p className={styles.status} role="status">
          {statusLine(stages)}
        </p>
      ) : null}
      <div className={styles.stage}>
      {inProgress === "browser" ? (
        <BrowserInProgress root={root} />
      ) : inProgress ? (
        <Continue {...inProgress} root={root} />
      ) : null}
      <ol className={styles.row}>
        {titles.map((t, i) => (
          <li key={t.slug} className={styles.item}>
            <Link
              href={`${root}/${t.slug}`}
              className={styles.link}
              aria-label={`${t.title}. ${t.hook} Read the back cover.`}
              data-pending={stages[i] === "blank" || undefined}
            >
              <Cover
                title={t}
                stage={stages[i]}
                live={live === i}
                heading="h2"
                priority={i < 2}
                sizes="(max-width: 700px) 80vw, 30vw"
              />
            </Link>
            <p className={styles.caption}>
              <span className={styles.genre}>{genreLine(t)}</span>
              {samples ? (
                <span className={styles.sample}>{t.live ? "Written for you as you read" : "Sample title, synthetic"}</span>
              ) : null}
            </p>
          </li>
        ))}
      </ol>
      </div>
    </section>
  );
}

function BrowserInProgress({ root }: { root: string }) {
  const slug = useCurrentSlug();
  const edition = useEdition(slug ?? "");
  if (!slug || !edition?.chapter || !edition.number) return null;
  return (
    <Continue
      root={root}
      slug={slug}
      number={edition.number}
      chapter={edition.chapter}
      length={edition.length}
      finished={Boolean(edition.ended)}
    />
  );
}

// A story's length is a target, so the shelf never promises an exact count.
function Continue({
  slug,
  number,
  chapter,
  elsewhere,
  sample,
  length,
  finished,
  root,
}: InProgress & { length?: Length; finished?: boolean; root: string }) {
  const t = getTitle(slug);
  if (!t) return null;
  const of = LENGTHS[length ?? t.length].chapters;
  const where = elsewhere ? "Last read on another device. " : "";
  const label = finished
    ? `${t.title}, ${formatNumber(number)}, finished. Open the bound edition.`
    : `Continue ${t.title}, ${formatNumber(number)}, chapter ${chapter} of about ${of}. ${where}`;
  return (
    <div className={styles.continueItem}>
      <Link
        href={sample ? `${root}/${slug}/read?state=${elsewhere ? "elsewhere" : "resume"}` : `${root}/${slug}/read`}
        className={styles.spine}
        style={bandStyle(t)}
        aria-label={label}
      >
        <Mark className={styles.spineMark} />
        <span className={styles.spineTitle}>{t.title}</span>
        <span className={styles.spineNumber}>{formatNumber(number)}</span>
      </Link>
      <p className={styles.caption}>
        <span className={styles.genre}>{finished ? "Finished" : `Chapter ${chapter} of about ${of}`}</span>
        {finished ? null : (
          <span className={styles.sample}>{elsewhere ? "Last read on another device" : "Continue"}</span>
        )}
      </p>
    </div>
  );
}
