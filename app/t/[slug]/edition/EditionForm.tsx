"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Cover } from "@/components/Cover";
import { Options } from "@/components/Options";
import { ARRIVE_KEY, openBook as keepEdition, ownName, useEdition, type Edition } from "@/lib/edition";
import { openBook } from "@/lib/open-book";
import { coverOf, type TitleCard } from "@/lib/titles";
import { ADULT_LEAD_REFUSAL } from "@/src/story/age";
import { TONES, type Canon, type ProtagonistPronounPreference, type Tone } from "@/src/story/terms";
import type { TitleStartPolicy } from "@/src/story/titles";
import styles from "./edition.module.css";
import {
  canonHint,
  canonLabel,
  DEFAULT_PRINTED_FOR,
  isCanon,
  isTone,
  leadIsAdult,
  narrationTerms,
  type NarrationChoices,
  OFFERED_PERSONS,
  OFFERED_TENSES,
  openingTerms,
  PERSON_LABEL,
  storedTerms,
  TENSE_LABEL,
  TERMS_INCOMPLETE,
  tellerLabel,
  tellerValue,
  termsLine,
  toneLabel,
} from "./terms";

// The number is stamped and left a moment on the cover and the page before the cover opens.
const STAMP_PAUSE = 900;
const STAMP_PAUSE_REDUCED = 400;

export function EditionForm(props: { title: TitleCard; narration: NarrationChoices; policy: TitleStartPolicy }) {
  const edition = useEdition(props.title.slug);
  // Remount once the browser's copy has been read, so the blanks start from it.
  return <EditionPage key={edition === undefined ? "reading" : "read"} {...props} edition={edition ?? null} />;
}

function EditionPage({ title: t, edition, narration, policy }: { title: TitleCard; edition: Edition | null; narration: NarrationChoices; policy: TitleStartPolicy }) {
  const router = useRouter();
  const coverRef = useRef<HTMLDivElement>(null);
  const termsRef = useRef<HTMLDivElement>(null);
  const ageRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const begun0 = Boolean(edition?.storyId);
  // What the stored copy still takes under this title's terms; a book already begun keeps the closeness it began with.
  const stored = storedTerms(policy, narration, edition);
  const [tone, setTone] = useState<Tone>(edition?.tone ?? t.tone);
  const fallbackCanon = policy.canons.includes(t.canon) ? t.canon : (policy.canons[0] ?? t.canon);
  const [canon, setCanon] = useState<Canon>((begun0 ? edition?.canon : stored.canon) ?? fallbackCanon);
  const [protagonistPronouns, setProtagonistPronouns] = useState<ProtagonistPronounPreference | "">(stored.protagonistPronouns ?? "");
  const asked = stored.narration ?? narration.asked;
  const [person, setPerson] = useState<string>(asked?.person ?? "third");
  const [tense, setTense] = useState<string>(asked?.tense ?? "past");
  const [teller, setTeller] = useState<string>(asked?.teller ? tellerValue(asked.teller) : "protagonist");
  const [author, setAuthor] = useState<string>(asked?.author ?? "world-voice");
  const [protagonistAbout, setProtagonistAbout] = useState(stored.protagonistAbout ?? "");
  const [ageMessage, setAgeMessage] = useState<string | null>(null);
  const [name, setName] = useState(edition?.name && edition.name !== DEFAULT_PRINTED_FOR ? edition.name : "");
  const [changing, setChanging] = useState(false);
  const [opening, setOpening] = useState(false);
  const [issued, setIssued] = useState<number | null>(null);

  // A book already begun keeps the terms it began with, so its inputs are read only.
  const begun = Boolean(edition?.storyId);
  const locked = opening || begun;
  const number = issued ?? (begun ? edition?.number : undefined);
  const printedName = name.trim() || DEFAULT_PRINTED_FOR;
  // Only a requested title's tone and closeness can be changed; a published title is told as its approved telling says.
  const changeable = policy.requested;
  const moreChoices = OFFERED_PERSONS.length > 1 || OFFERED_TENSES.length > 1 || narration.tellers.length > 1 || narration.authors.length > 1;
  // A requested title with no closeness the start would take cannot be opened: its line says so, rather than a closeness it would refuse.
  const unavailable = !policy.locked && policy.canons.length === 0 && policy.closeness === null;
  const terms = unavailable
    ? TERMS_INCOMPLETE
    : termsLine(policy.locked ? { length: policy.locked.length, chapters: t.chapters, canon: policy.locked.canon, tone: policy.locked.tone, author: t.author } : { length: t.length, chapters: t.chapters, canon: policy.closeness ?? canon, tone, author: t.author });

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

  function pick(event: FormEvent<HTMLFormElement>) {
    const { name: field, value } = event.target as HTMLInputElement;
    if (field === "tone" && isTone(value)) setTone(value);
    if (field === "canon" && isCanon(value, policy.canons)) setCanon(value);
    if (field === "protagonistPronouns" && (value === "" || value === "he" || value === "she")) {
      setProtagonistPronouns(value);
    }
    if (field === "person") setPerson(value);
    if (field === "tense") setTense(value);
    if (field === "teller") setTeller(value);
    if (field === "author") setAuthor(value);
  }

  async function open(event: FormEvent) {
    event.preventDefault();
    if (locked || unavailable) return;
    if (policy.controls.protagonistAbout && !leadIsAdult(protagonistAbout, t.viewpoints[0]?.about)) {
      setAgeMessage(ADULT_LEAD_REFUSAL);
      ageRef.current?.focus();
      return;
    }
    setOpening(true);
    setChanging(false);
    // The same record the back cover's Open the book writes, with only the terms the server allows this title.
    const chosen = openingTerms(policy, {
      tone,
      canon,
      narration: narrationTerms({ person, tense, teller, author }, narration),
      protagonistPronouns: protagonistPronouns || null,
      protagonistAbout,
    });
    setIssued(keepEdition(t, { name: printedName, ...chosen }).number ?? null);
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
    <main id="main" className={styles.page} data-opened={number ? "" : undefined}>
      <div className={styles.front} ref={coverRef} data-front="">
        <Cover title={cover} number={number} printedFor={ownName(printedName)} heading="p" priority />
      </div>

      <form className={styles.sheet} onSubmit={open} onChange={pick}>
        <h1 className={styles.title}>{t.title}</h1>
        <div className={styles.terms}>
          <p aria-live="polite">{terms}</p>
          {changeable && !locked && !changing ? (
            <button type="button" className="textlink" onClick={() => setChanging(true)}>
              Change
            </button>
          ) : null}
        </div>
        <p className={styles.world}>Set in {t.world.name}.</p>

        {changing ? (
          <div className={styles.choose} ref={termsRef}>
            <Options name="tone" legend="Tone" options={TONES.map((m) => ({ value: m, label: toneLabel(m) }))} defaultValue={tone} />
            {policy.controls.canon ? (
              <Options
                name="canon"
                legend="How close to the books"
                hint={canonHint(t.world.name, t.author)}
                columns={3}
                options={policy.canons.map((c) => ({ value: c, label: canonLabel(c, t.author) }))}
                defaultValue={canon}
              />
            ) : null}
            {moreChoices ? (
              <details className={styles.more}>
                <summary className="textlink">More choices</summary>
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
              </details>
            ) : null}
          </div>
        ) : null}

        <section className={styles.part} aria-labelledby="told">
          <h2 id="told">How it is told</h2>
          <p className={styles.told}>{t.telling}.</p>
          <p className={styles.who}>
            The way a story is told is part of the story, like its plot. Others may follow two people by turns, or keep a narrator, or jump across years.
          </p>
        </section>

        {policy.controls.protagonistAbout && !begun ? (
          <section className={styles.part}>
            <div className={styles.ageField}>
              <label htmlFor="protagonist-about">Describe the protagonist’s age</label>
              <input
                id="protagonist-about"
                ref={ageRef}
                name="protagonistAbout"
                autoComplete="off"
                maxLength={400}
                value={protagonistAbout}
                readOnly={locked}
                aria-required="true"
                aria-invalid={ageMessage ? true : undefined}
                aria-describedby={ageMessage ? "protagonist-about-hint protagonist-about-error" : "protagonist-about-hint"}
                onChange={(event) => {
                  setProtagonistAbout(event.target.value);
                  setAgeMessage(null);
                }}
              />
              <p id="protagonist-about-hint">This story is for adult characters. State the character’s age; anyone under 18 cannot be the protagonist.</p>
              {ageMessage ? (
                <p id="protagonist-about-error" role="alert">
                  {ageMessage}
                </p>
              ) : null}
            </div>
          </section>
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

        {policy.allowPronouns && !begun ? (
          <section className={styles.part}>
            <Options
              name="protagonistPronouns"
              legend="Protagonist’s pronouns"
              hint="By default, follow the book’s clues."
              options={[
                { value: "", label: "As the story tells it" },
                { value: "he", label: "He / him" },
                { value: "she", label: "She / her" },
              ]}
              defaultValue={protagonistPronouns}
            />
          </section>
        ) : null}

        <div className={styles.actions}>
          {begun ? (
            <Link href={`/t/${t.slug}/read`} className="button">
              Go on reading
            </Link>
          ) : (
            <button type="submit" className="button" disabled={opening || unavailable}>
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
