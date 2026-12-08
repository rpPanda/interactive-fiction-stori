"use client";

import Link from "next/link";
import { useEffect } from "react";
import { bandStyle } from "@/components/Cover";
import { formatNumber, LENGTHS, SAMPLE_IN_PROGRESS, type Title } from "@/lib/catalogue";
import { markOpened, useEdition } from "@/lib/edition";
import styles from "./opening.module.css";

const ORDINAL = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function chapterWord(n: number) {
  return ORDINAL[n] ?? String(n);
}

export function Opening({ title: t }: { title: Title }) {
  const edition = useEdition(t.slug);
  const readerSet = Boolean(edition?.name && edition.set);

  useEffect(() => {
    if (readerSet) markOpened(t.slug);
  }, [readerSet, t.slug]);

  const isSample = edition === null && t.slug === SAMPLE_IN_PROGRESS.slug;
  const number = isSample ? SAMPLE_IN_PROGRESS.number : edition?.number;
  const chapter = isSample ? SAMPLE_IN_PROGRESS.chapter : (edition?.chapter ?? 1);
  const of = LENGTHS[edition?.length ?? t.length].chapters;
  const name = edition?.name ?? t.suggestion.name;
  const imprint = [
    t.title,
    "Edition of One",
    number ? formatNumber(number) : null,
    edition?.name ? `printed for ${edition.name}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <main className={styles.opening} style={bandStyle(t)} data-ready={edition !== undefined || undefined}>
      <div className={styles.column}>
        {chapter > 1 ? (
          <>
            <h1 className={styles.heading}>
              <span className={styles.chapterNo}>
                Chapter {chapterWord(chapter)} of {of}
              </span>{" "}
              <span>{t.title}</span>
            </h1>
            <p className={styles.prose}>Your place is kept at the start of chapter {chapterWord(chapter)}.</p>
          </>
        ) : (
          <>
            <h1 className={styles.heading}>
              <span className={styles.chapterNo}>Chapter one</span>{" "}
              <span>{t.opening.chapterTitle}</span>
            </h1>
            <p className={styles.prose}>{t.opening.paragraph.replaceAll("{name}", name)}</p>
          </>
        )}
        <div className={styles.end}>
          <p className={styles.imprint}>{imprint}</p>
          <p>
            Sample prose, synthetic. This sample stops here, before the reading page, which each world
            will style for itself.
          </p>
          <Link href="/" className="textlink">
            Back to tonight’s titles
          </Link>
        </div>
      </div>
    </main>
  );
}
