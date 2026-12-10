"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Cover } from "@/components/Cover";
import { Options } from "@/components/Options";
import { ARRIVE_KEY, openBook as keepEdition, unbegunCanon, useEdition, type Edition } from "@/lib/edition";
import { openBook } from "@/lib/open-book";
import { coverOf, type TitleCard } from "@/lib/titles";
import { LENGTH_LABEL, LENGTHS, TONES, type Canon, type Length, type Tone } from "@/src/story/terms";
import styles from "./edition.module.css";
import {
  askHref,
  askLabel,
  canonHint,
  canonLabel,
  OFFERED_CANONS,
  DEFAULT_PRINTED_FOR,
  isCanon,
  isLength,
  isTone,
  LENGTH_DETAIL,
  narrationTerms,
  OFFERED_PERSONS,
  OFFERED_TENSES,
  PERSON_LABEL,
  planNote,
  TENSE_LABEL,
  tellerLabel,
  tellerValue,
  termsLine,
  toneLabel,
  type NarrationChoices,
} from "./terms";

// The number is stamped and left a moment on the cover and the page before the cover opens.
const STAMP_PAUSE = 900;
const STAMP_PAUSE_REDUCED = 400;

export function EditionForm(props: { title: TitleCard; narration: NarrationChoices }) {
  const edition = useEdition(props.title.slug);
  // Remount once the browser's copy has been read, so the blanks start from it.
  return <EditionPage key={edition === undefined ? "reading" : "read"} {...props} edition={edition ?? null} />;
}

function EditionPage({ title: t, edition, narration }: { title: TitleCard; edition: Edition | null; narration: NarrationChoices }) {
  const router = useRouter();
  const coverRef = useRef<HTMLDivElement>(null);
  const termsRef = useRef<HTMLDivElement>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const begun0 = Boolean(edition?.storyId);
  const [length, setLength] = useState<Length>(t.length);
  const [tone, setTone] = useState<Tone>(edition?.tone ?? t.tone);
  const [canon, setCanon] = useState<Canon>(t.canon === "after" ? "after" : ((begun0 ? edition?.canon : unbegunCanon(edition?.canon)) ?? t.canon));
  const asked = edition?.narration;
  const [person, setPerson] = useState<string>(asked?.person ?? "third");
  const [tense, setTense] = useState<string>(asked?.tense ?? "past");
  const [teller, setTeller] = useState<string>(asked?.teller ? tellerValue(asked.teller) : "protagonist");
  const [author, setAuthor] = useState<string>(asked?.author ?? "world-voice");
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
    if (field === "length" && isLength(value)) setLength(value);
    if (field === "tone" && isTone(value)) setTone(value);
    if (field === "canon" && isCanon(value)) setCanon(value);
    if (field === "person") setPerson(value);
    if (field === "tense") setTense(value);
    if (field === "teller") setTeller(value);
    if (field === "author") setAuthor(value);
  }

  async function open(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    setOpening(true);
    setChanging(false);
    // The same record the back cover's Open the book writes, with the terms the reader chose.
    setIssued(keepEdition(t, { name: printedName, tone, canon, narration: narrationTerms({ person, tense, teller, author }, narration) }).number ?? null);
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

  const cover = coverOf(t);

  return (
    <main className={styles.page} data-opened={number ? "" : undefined}>
      <div className={styles.front} ref={coverRef}>
        <Cover title={cover} number={number} heading="p" priority />
      </div>

      <form className={styles.sheet} onSubmit={open}>
        <h1 className={styles.title}>{t.title}</h1>
        <div className={styles.terms}>
          <p aria-live="polite">{termsLine({ length, canon, tone, author: t.author })}</p>
          {!locked && !changing ? (
            <button type="button" className="textlink" onClick={() => setChanging(true)}>
              Change
            </button>
          ) : null}
        </div>
        <p className={styles.world}>Set in {t.world.name}.</p>

        {changing ? (
          <div className={styles.choose} ref={termsRef} onChange={pick}>
            <Options
              name="length"
              legend="Length"
              columns={3}
              options={LENGTHS.map((l) => ({ value: l, label: LENGTH_LABEL[l], detail: LENGTH_DETAIL[l] }))}
              defaultValue={length}
            />
            {t.canon === "after" ? null : (
              <Options
                name="canon"
                legend="How close to the books"
                hint={canonHint(t.world.name, t.author)}
                columns={3}
                options={OFFERED_CANONS.map((c) => ({ value: c, label: canonLabel(c, t.author) }))}
                defaultValue={canon}
              />
            )}
            <Options
              name="tone"
              legend="Mood"
              options={TONES.map((m) => ({ value: m, label: toneLabel(m) }))}
              defaultValue={tone}
            />
            {OFFERED_PERSONS.length > 1 ? (
              <Options name="person" legend="Person" options={OFFERED_PERSONS.map((p) => ({ value: p, label: PERSON_LABEL[p] }))} defaultValue={person} />
            ) : null}
            {OFFERED_TENSES.length > 1 ? (
              <Options name="tense" legend="Tense" options={OFFERED_TENSES.map((x) => ({ value: x, label: TENSE_LABEL[x] }))} defaultValue={tense} />
            ) : null}
            {narration.tellers.length > 1 ? (
              <Options name="teller" legend="Told by" columns={3} options={narration.tellers.map((x) => ({ value: tellerValue(x), label: tellerLabel(x) }))} defaultValue={teller} />
            ) : null}
            {narration.authors.length > 1 ? (
              <Options name="author" legend="Written in" columns={3} options={narration.authors.map((a) => ({ value: a.id, label: a.label }))} defaultValue={author} />
            ) : null}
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
            ifstori · No.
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
          ) : length !== t.length ? (
            <>
              <p className={styles.askNote} aria-live="polite">
                {planNote(length)}
              </p>
              <Link href={askHref(t.world.slug, length)} className="button">
                {askLabel(length)}
              </Link>
            </>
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
