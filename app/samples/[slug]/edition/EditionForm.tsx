"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Cover } from "@/components/Cover";
import { Options } from "@/components/Options";
import { CANON, LENGTHS, TONES, WORLDS, type Canon, type Length, type Title, type Tone } from "@/lib/catalogue";
import { ARRIVE_KEY, type Edition, issueNumber, PRINTED_FOR_DEFAULT, saveEdition, useEdition } from "@/lib/edition";
import { openBook } from "@/lib/open-book";
import styles from "@/app/t/[slug]/edition/edition.module.css";
import samples from "../../samples.module.css";

// The number is stamped and left a moment on the cover and the page before the cover opens.
const STAMP_PAUSE = 900;
const STAMP_PAUSE_REDUCED = 400;

const KIND: Record<Length, string> = {
  short: "A short story",
  medium: "A story of medium length",
  novel: "A novel",
};

export function EditionForm({ title: t }: { title: Title }) {
  const edition = useEdition(t.slug);
  // Remount once the browser's copy has been read, so the blanks start from it.
  return <EditionFields key={edition === undefined ? "reading" : "read"} title={t} edition={edition ?? null} />;
}

function EditionFields({ title: t, edition }: { title: Title; edition: Edition | null }) {
  const router = useRouter();
  const coverRef = useRef<HTMLDivElement>(null);
  const termsRef = useRef<HTMLDivElement>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const [length, setLength] = useState<Length>(edition?.length ?? t.length);
  const [tone, setTone] = useState<Tone>(edition?.tone ?? t.defaults.tone);
  const [canon, setCanon] = useState<Canon>(edition?.canon ?? t.defaults.canon);
  const [name, setName] = useState(edition?.name && edition.name !== PRINTED_FOR_DEFAULT ? edition.name : "");
  const [changing, setChanging] = useState(false);
  const [opening, setOpening] = useState(false);
  const [issued, setIssued] = useState<number | null>(null);
  const number = issued ?? edition?.number;
  const termsLine = `${KIND[length]} in about ${LENGTHS[length].chapters} chapters, told ${tone}. ${CANON[canon]}.`;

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
    if (field === "length") setLength(value as Length);
    if (field === "tone") setTone(value as Tone);
    if (field === "canon") setCanon(value as Canon);
  }

  async function open(event: FormEvent) {
    event.preventDefault();
    if (opening) return;
    setOpening(true);
    setChanging(false);
    saveEdition(t.slug, { name: name.trim() || PRINTED_FOR_DEFAULT, tone, length, canon, set: true });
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
    router.push(`/samples/${t.slug}/read`);
  }

  return (
    <main id="main" className={styles.page} data-opened={issued ? "" : undefined}>
      <div className={styles.front} ref={coverRef}>
        <Cover title={t} number={number} heading="p" priority />
      </div>

      <form className={styles.sheet} onSubmit={open}>
        <h1 className={styles.title}>{t.title}</h1>
        <div className={styles.terms}>
          <p aria-live="polite">{termsLine}</p>
          {changing || opening ? null : (
            <button type="button" className="textlink" onClick={() => setChanging(true)}>
              Change
            </button>
          )}
        </div>
        <p className={styles.world}>Set in {WORLDS[t.world].name}.</p>
        <p className={samples.synthetic}>Sample title, synthetic.</p>

        {changing ? (
          <div className={styles.choose} ref={termsRef} onChange={pick}>
            <Options
              name="length"
              legend="Length"
              columns={3}
              options={(Object.keys(LENGTHS) as Length[]).map((l) => ({
                value: l,
                label: LENGTHS[l].label,
                detail: `about ${LENGTHS[l].chapters} chapters`,
              }))}
              defaultValue={length}
            />
            <Options
              name="canon"
              legend="How close to the books"
              hint="How closely the story keeps to the source books."
              columns={3}
              options={(Object.keys(CANON) as Canon[]).map((c) => ({ value: c, label: CANON[c] }))}
              defaultValue={canon}
            />
            <Options
              name="tone"
              legend="Tone"
              options={TONES.map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))}
              defaultValue={tone}
            />
          </div>
        ) : null}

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
              value={name}
              readOnly={opening}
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
          <button type="submit" className="button" disabled={opening}>
            Open the book
          </button>
          <Link href={`/samples/${t.slug}`} className="textlink">
            Back to the back cover
          </Link>
        </div>
      </form>
    </main>
  );
}
