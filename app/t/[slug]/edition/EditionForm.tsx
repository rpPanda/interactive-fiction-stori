"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Cover } from "@/components/Cover";
import { Options } from "@/components/Options";
import { ARRIVE_KEY, openBook as keepEdition, unbegunCanon, useEdition, type Edition } from "@/lib/edition";
import { openBook } from "@/lib/open-book";
import { coverOf, type TitleCard } from "@/lib/titles";
import { ADULT_LEAD_REFUSAL, ageOf } from "@/src/story/age";
import { CAST_DEFAULT_LABEL, CAST_DEFAULTS, isCustomCast, PRESENCE_LABEL, PRESENCES, type CastDefault, type CastPicker, type CastSettings, type Presence } from "@/src/story/cast-policy";
import { LENGTH_LABEL, LENGTHS, TONES, type Canon, type Length, type ProtagonistPronounPreference, type Tone } from "@/src/story/terms";
import styles from "./edition.module.css";
import {
  askHref,
  askLabel,
  castLine,
  seatLabels,
  castNote,
  canonHint,
  canonLabel,
  OFFERED_CANONS,
  DEFAULT_PRINTED_FOR,
  isCanon,
  isCastDefault,
  isLength,
  isPresence,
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
  leadAgeStorageKey,
  type NarrationChoices,
} from "./terms";

/** The prefix of the name of each person's presence field. */
const PRESENCE_FIELD = "presence:";

// The number is stamped and left a moment on the cover and the page before the cover opens.
const STAMP_PAUSE = 900;
const STAMP_PAUSE_REDUCED = 400;

export function EditionForm(props: { title: TitleCard; narration: NarrationChoices; picker: CastPicker; adultOnly: boolean }) {
  const edition = useEdition(props.title.slug);
  // Remount once the browser's copy has been read, so the blanks start from it.
  return <EditionPage key={edition === undefined ? "reading" : "read"} {...props} edition={edition ?? null} />;
}

function EditionPage({ title: t, edition, narration, picker, adultOnly }: { title: TitleCard; edition: Edition | null; narration: NarrationChoices; picker: CastPicker; adultOnly: boolean }) {
  const router = useRouter();
  const coverRef = useRef<HTMLDivElement>(null);
  const termsRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const begun0 = Boolean(edition?.storyId);
  const [length, setLength] = useState<Length>(t.length);
  const [tone, setTone] = useState<Tone>(edition?.tone ?? t.tone);
  const [canon, setCanon] = useState<Canon>(t.canon === "after" ? "after" : ((begun0 ? edition?.canon : unbegunCanon(edition?.canon)) ?? t.canon));
  const [protagonistPronouns, setProtagonistPronouns] = useState<ProtagonistPronounPreference | "">(edition?.protagonistPronouns ?? "");
  const [lead, setLead] = useState<CastDefault>("leads-present");
  const [presence, setPresence] = useState<Record<string, Presence>>({});
  const [seat, setSeat] = useState("");
  const asked = edition?.narration ?? narration.asked;
  const [person, setPerson] = useState<string>(asked?.person ?? "third");
  const [tense, setTense] = useState<string>(asked?.tense ?? "past");
  const [teller, setTeller] = useState<string>(asked?.teller ? tellerValue(asked.teller) : "protagonist");
  const [author, setAuthor] = useState<string>(asked?.author ?? "world-voice");
  const [protagonistAbout, setProtagonistAbout] = useState("");
  const [ageMessage, setAgeMessage] = useState<string | null>(null);
  const [name, setName] = useState(edition?.name && edition.name !== DEFAULT_PRINTED_FOR ? edition.name : "");
  const [changing, setChanging] = useState(false);
  const [opening, setOpening] = useState(false);
  const [issued, setIssued] = useState<number | null>(null);

  // A book already begun keeps the terms it began with.
  const begun = Boolean(edition?.storyId);
  const locked = opening || begun;
  const number = issued ?? (begun ? edition?.number : undefined);
  const printedName = name.trim() || DEFAULT_PRINTED_FOR;
  // The reader's own cast and way in make a title for them alone, planned on the world's page; the default is the title as printed.
  const cast: CastSettings = { default: lead, presence };
  const own = isCustomCast({ cast, seat });
  const castPrinted = own ? castLine({ cast, seat, picker }) : null;
  const seatNames = seatLabels(picker.seats);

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
    if (field === "protagonistPronouns" && (value === "" || value === "he" || value === "she")) {
      setProtagonistPronouns(value);
    }
    if (field === "lead" && isCastDefault(value)) setLead(value);
    if (field === "seat") setSeat(picker.seats.some((x) => x.id === value) ? value : "");
    // A person not set one by one follows the default: choosing "As the story wishes" takes them out of the settings.
    if (field.startsWith(PRESENCE_FIELD) && picker.people.some((p) => p.id === field.slice(PRESENCE_FIELD.length))) {
      const id = field.slice(PRESENCE_FIELD.length);
      setPresence((now) => ({ ...Object.fromEntries(Object.entries(now).filter(([k]) => k !== id)), ...(isPresence(value) ? { [id]: value } : {}) }));
    }
    if (field === "person") setPerson(value);
    if (field === "tense") setTense(value);
    if (field === "teller") setTeller(value);
    if (field === "author") setAuthor(value);
    if (field === "protagonistAbout") {
      setProtagonistAbout(value);
      setAgeMessage(null);
    }
  }

  async function open(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    setOpening(true);
    setChanging(false);
    // The same record the back cover's Open the book writes, with the terms the reader chose.
    setIssued(
      keepEdition(t, {
        name: printedName,
        tone,
        canon,
        protagonistPronouns: protagonistPronouns || null,
        narration: narrationTerms({ person, tense, teller, author }, narration),
      }).number ?? null,
    );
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
      <div className={styles.front} ref={coverRef}>
        <Cover title={cover} number={number} heading="p" priority />
      </div>

      <form className={styles.sheet} onSubmit={open}>
        <h1 className={styles.title}>{t.title}</h1>
        <div className={styles.terms}>
          <p aria-live="polite">
            {termsLine({ length, chapters: length === t.length ? t.chapters : undefined, canon, tone, author: t.author })}
            {castPrinted ? ` ${castPrinted}` : ""}
          </p>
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
              legend="Tone"
              options={TONES.map((m) => ({ value: m, label: toneLabel(m) }))}
              defaultValue={tone}
            />
            <details className={styles.more} ref={moreRef}>
              <summary className="textlink">More choices</summary>
              {OFFERED_PERSONS.length > 1 ? (
                <Options name="person" legend="Person" options={OFFERED_PERSONS.map((p) => ({ value: p, label: PERSON_LABEL[p] }))} defaultValue={person} />
              ) : null}
              {OFFERED_TENSES.length > 1 ? (
                <Options name="tense" legend="Tense" options={OFFERED_TENSES.map((x) => ({ value: x, label: TENSE_LABEL[x] }))} defaultValue={tense} />
              ) : null}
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
              {narration.tellers.length > 1 ? (
                <Options name="teller" legend="Told by" columns={3} options={narration.tellers.map((x) => ({ value: tellerValue(x), label: tellerLabel(x) }))} defaultValue={teller} />
              ) : null}
              {narration.authors.length > 1 ? (
                <Options name="author" legend="Written in" columns={3} options={narration.authors.map((a) => ({ value: a.id, label: a.label }))} defaultValue={author} />
              ) : null}
              {adultOnly ? (
                <div className={styles.ageField}>
                  <label htmlFor="protagonist-about">Describe the protagonist’s age</label>
                  <input
                    id="protagonist-about"
                    name="protagonistAbout"
                    autoComplete="off"
                    maxLength={400}
                    value={protagonistAbout}
                    aria-describedby="protagonist-about-hint"
                  />
                  <p id="protagonist-about-hint">This story is for adult characters. State the character’s age; anyone under 18 cannot be the protagonist.</p>
                  {ageMessage ? <p role="alert">{ageMessage}</p> : null}
                </div>
              ) : null}
              {picker.people.length ? (
                <>
                  <Options
                    name="lead"
                    legend="The leading people"
                    hint="The few names the book keeps coming back to."
                    columns={3}
                    options={CAST_DEFAULTS.map((d) => ({ value: d, label: CAST_DEFAULT_LABEL[d] }))}
                    defaultValue={lead}
                  />
                  <fieldset className={styles.people}>
                    <legend>Who is in it</legend>
                    <p className={styles.peopleHint}>
                      Name anyone in particular. A featured person is on stage in at least half the chapters, a cameo in one, and someone in the background is
                      around but never what the story turns on.
                    </p>
                    <ul>
                      {picker.people.map((p) => (
                        <li key={p.id}>
                          <label htmlFor={`${PRESENCE_FIELD}${p.id}`}>
                            <b>{p.name}</b>
                            <span>{p.line}</span>
                          </label>
                          <select id={`${PRESENCE_FIELD}${p.id}`} name={`${PRESENCE_FIELD}${p.id}`} defaultValue={presence[p.id] ?? ""}>
                            <option value="">As the story wishes</option>
                            {PRESENCES.map((v) => (
                              <option key={v} value={v}>
                                {PRESENCE_LABEL[v]}
                              </option>
                            ))}
                          </select>
                        </li>
                      ))}
                    </ul>
                  </fieldset>
                </>
              ) : null}
              {picker.seats.length ? (
                <Options
                  name="seat"
                  legend="Where you come in"
                  hint="The story can begin from one of the ways into the book, and knows no more than the book has told by then."
                  options={[{ value: "", label: "As the story opens" }, ...picker.seats.map((x) => ({ value: x.id, label: (seatNames.get(x.id) ?? x.role).replace(/^./, (c) => c.toUpperCase()), detail: x.text }))]}
                  defaultValue={seat}
                />
              ) : null}
            </details>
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
          ) : length !== t.length || own ? (
            <>
              <p className={styles.askNote} aria-live="polite">
                {length !== t.length ? planNote(length) : castNote()}
              </p>
              <Link
                href={askHref(t.world.slug, length, { ...(own ? { cast, ...(seat ? { seat } : {}) } : {}) }, { genre: t.genre, narration: narrationTerms({ person, tense, teller, author }, narration) })}
                onClick={(event) => {
                  if (!adultOnly) return;
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  const about = protagonistAbout.trim();
                  if (ageOf(about) !== "adult") {
                    event.preventDefault();
                    if (moreRef.current) moreRef.current.open = true;
                    setAgeMessage(ADULT_LEAD_REFUSAL);
                    return;
                  }
                  try {
                    window.sessionStorage.setItem(leadAgeStorageKey(t.world.slug), about);
                  } catch {
                    // The world page still applies its own age prompt if browser storage is unavailable.
                  }
                }}
                className="button"
              >
                {length === t.length ? "Set my book" : askLabel(length)}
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
