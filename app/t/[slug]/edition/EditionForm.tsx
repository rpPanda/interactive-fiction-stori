"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Cover, type CoverTitle } from "@/components/Cover";
import { Options } from "@/components/Options";
import { LENGTHS, TONES, type Canon, type Tone } from "@/lib/catalogue";
import { ARRIVE_KEY, issueNumber, saveEdition, useEdition, type Edition } from "@/lib/edition";
import { openBook } from "@/lib/open-book";
import styles from "./edition.module.css";
import {
  canonHint,
  canonLabel,
  CANONS,
  DEFAULT_PRINTED_FOR,
  isCanon,
  isTone,
  SHORT_DETAIL,
  termsLine,
  toneLabel,
} from "./terms";

export type EditionTitle = {
  slug: string;
  title: string;
  hook: string;
  question: string;
  world: string;
  author: string | null;
  telling: string;
  defaultTone: Tone;
};

// The number is stamped and left a moment on the cover and the page before the cover opens.
const STAMP_PAUSE = 900;
const STAMP_PAUSE_REDUCED = 400;

export function EditionForm(props: { title: EditionTitle }) {
  const edition = useEdition(props.title.slug);
  // Remount once the browser's copy has been read, so the blanks start from it.
  return <EditionPage key={edition === undefined ? "reading" : "read"} {...props} edition={edition ?? null} />;
}

function EditionPage({ title: t, edition }: { title: EditionTitle; edition: Edition | null }) {
  const router = useRouter();
  const coverRef = useRef<HTMLDivElement>(null);
  const termsRef = useRef<HTMLDivElement>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const [tone, setTone] = useState<Tone>(edition?.tone ?? t.defaultTone);
  const [canon, setCanon] = useState<Canon>(edition?.canon ?? "keep");
  const [name, setName] = useState(edition?.name && edition.name !== DEFAULT_PRINTED_FOR ? edition.name : "");
  const [changing, setChanging] = useState(false);
  const [opening, setOpening] = useState(false);
  const [issued, setIssued] = useState<number | null>(null);

  // A book already begun keeps the terms it began with.
  const begun = Boolean(edition?.storyId);
  const locked = opening || begun;
  const number = issued ?? (begun ? edition?.number : undefined);
  const printedName = name.trim() || DEFAULT_PRINTED_FOR;

  useEffect(() => {
    if (changing) termsRef.current?.querySelector("input")?.focus();
  }, [changing]);

  useEffect(
    () => () => {
      undoRef.current?.();
      undoRef.current = null;
    },
    [],
  );

  function pick(event: ChangeEvent<HTMLDivElement>) {
    const { name: field, value } = event.target as HTMLInputElement;
    if (field === "tone" && isTone(value)) setTone(value);
    if (field === "canon" && isCanon(value)) setCanon(value);
  }

  async function open(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    setOpening(true);
    setChanging(false);
    saveEdition(t.slug, {
      name: printedName,
      tone,
      canon,
      length: "short",
      set: true,
      title: t.title,
      hook: t.hook,
      question: t.question,
      world: t.world,
      telling: t.telling,
    });
    setIssued(issueNumber(t.slug));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise((resolve) => window.setTimeout(resolve, reduced ? STAMP_PAUSE_REDUCED : STAMP_PAUSE));
    const figure = coverRef.current?.querySelector("figure");
    if (figure) {
      const { done, undo } = openBook(figure);
      undoRef.current = undo;
      await done;
    }
    try {
      window.sessionStorage.setItem(ARRIVE_KEY, t.slug);
    } catch {}
    router.push(`/t/${t.slug}/read`);
  }

  const cover: CoverTitle = {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    genre: "mystery",
    question: t.question,
    cover: { src: null, alt: t.question },
  };

  return (
    <main className={styles.page} data-opened={number ? "" : undefined}>
      <div className={styles.front} ref={coverRef}>
        <Cover title={cover} number={number} heading="p" priority />
      </div>

      <form className={styles.sheet} onSubmit={open}>
        <h1 className={styles.title}>{t.title}</h1>
        <div className={styles.terms}>
          <p aria-live="polite">{termsLine({ canon, tone, author: t.author })}</p>
          {!locked && !changing ? (
            <button type="button" className="textlink" onClick={() => setChanging(true)}>
              Change
            </button>
          ) : null}
        </div>
        <p className={styles.world}>Set in {t.world}.</p>

        {changing ? (
          <div className={styles.choose} ref={termsRef} onChange={pick}>
            <Options
              name="length"
              legend="Length"
              columns={3}
              options={[
                {
                  value: "short",
                  label: LENGTHS.short.label,
                  detail: SHORT_DETAIL,
                },
              ]}
              defaultValue="short"
            />
            <Options
              name="canon"
              legend="How close to the books"
              hint={canonHint(t.world, t.author)}
              columns={3}
              options={CANONS.map((c) => ({ value: c, label: canonLabel(c, t.author) }))}
              defaultValue={canon}
            />
            <Options
              name="tone"
              legend="Mood"
              options={TONES.map((m) => ({ value: m, label: toneLabel(m) }))}
              defaultValue={tone}
            />
          </div>
        ) : null}

        <section className={styles.part} aria-labelledby="told">
          <h2 id="told">How it is told</h2>
          <p className={styles.told}>{t.telling}.</p>
          <p className={styles.who}>
            The way a story is told is part of the story, like its plot. Others may follow two people by turns, or keep a
            narrator, or jump across years.
          </p>
        </section>

        <section className={styles.part} aria-label="Printed for">
          <div className={styles.printed}>
            <label className={styles.printedLabel} htmlFor="printed-for">
              Printed for
            </label>
            <input
              id="printed-for"
              className={styles.name}
              name="name"
              autoComplete="name"
              maxLength={60}
              placeholder="your name"
              value={locked ? printedName : name}
              readOnly={locked}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <p className={styles.number}>
            Edition of One · No.
            {number ? (
              <span className={styles.stamp}> {String(number).padStart(4, "0")}</span>
            ) : (
              <>
                <span className={styles.blank} />
                <span className="visually-hidden">not yet issued</span>
                <small>issued when you open it</small>
              </>
            )}
          </p>
        </section>

        <div className={styles.actions}>
          {begun ? (
            <Link href={`/t/${t.slug}/read`} className="button">
              Go on reading
            </Link>
          ) : (
            <button type="submit" className="button" disabled={opening}>
              Open the book
            </button>
          )}
          <Link href={`/t/${t.slug}`} className="textlink">
            Back to the back cover
          </Link>
        </div>
      </form>
    </main>
  );
}
