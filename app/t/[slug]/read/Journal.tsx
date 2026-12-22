"use client";

import { useEffect, useRef, useState } from "react";
import type { NightChoice } from "@/lib/edition";
import type { ReadTitle } from "@/lib/read-title";
import { TEXT_STEPS, type TextStep } from "@/lib/reading-kit";
import { fill, numberWord } from "@/lib/reading-text";
import { whereLine, type ChapterView, type EndingView, type Paragraph, type StoryView } from "@/lib/story";
import type { WhoLine } from "@/src/story/whos-who";
import { peopleMet } from "./kit-marks";
import styles from "./read.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  title: ReadTitle;
  view: StoryView | null;
  chapter: ChapterView | null; // the chapter the reader is in
  ended: EndingView | null; // the story is over
  read: Paragraph[]; // every paragraph the reader has been shown
  place: string | null;
  name: string;
  wholeChapter: boolean;
  onWholeChapter: (on: boolean) => void; // samples and previews keep it to themselves
  reduced: boolean;
  /** The kit's name for the journal. */
  journalName: string;
  /** The page is at night, by the reader's choice or the device's; `nightChoice` is the reader's own, "auto" until chosen. */
  night: boolean;
  nightChoice: NightChoice;
  onNight: (choice: NightChoice) => void;
  textStep: TextStep;
  onTextStep: (step: TextStep) => void;
  /** What the world adds to each person met, as the server read it (the who's who); none until it has, and none for a sample. */
  world?: Record<string, WhoLine[]>;
  /** A person asked for by name (a name in the prose, or on the part-end page): their entry opens and takes focus. Each ask has its own `n`. */
  ask?: { name: string; n: number } | null;
  /** Bumped by the reading settings control: the journal's type and lighting controls take focus. Zero, and each bump after it. */
  settingsAsk?: number;
  /** Bumped by "Read the story so far": the journal's story-so-far section takes focus. Zero, and each bump after it. */
  sofarAsk?: number;
};

const STEP_LABEL: Record<TextStep, string> = { small: "Smaller", standard: "Standard", large: "Larger" };

// A side leaf beside the column on a wide screen, so reading can go on; a sheet over the
// page on a phone, where there is no room beside it.
export const JOURNAL_LEAF = "(min-width: 1100px)";

const present = (dialog: HTMLDialogElement) => (window.matchMedia(JOURNAL_LEAF).matches ? dialog.show() : dialog.showModal());

/**
 * What the reader knows of a person, in the order it is told: the story's own words first, each from its chapter, then what the
 * world adds, each from the book or the reader's earlier stories. Lines only; no labels, no stats.
 */
export function whoIs(person: string, view: Pick<StoryView, "peopleKnown" | "peopleKnownIn"> | null, world?: Record<string, WhoLine[]>): { text: string; from: string }[] {
  const chapters = view?.peopleKnownIn?.[person] ?? {};
  return [
    ...(view?.peopleKnown?.[person] ?? []).map((text) => ({ text, from: chapters[text] ? `chapter ${numberWord(chapters[text])}` : "the story" })),
    ...(world?.[person] ?? []).map((l) => ({ text: l.text, from: l.from === "book" ? "the book" : "your earlier stories" })),
  ];
}

const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export function Journal({
  open,
  onClose,
  title: t,
  view,
  chapter,
  ended,
  read,
  place,
  name,
  wholeChapter,
  onWholeChapter,
  reduced,
  journalName,
  night,
  nightChoice,
  onNight,
  textStep,
  onTextStep,
  world,
  ask,
  settingsAsk = 0,
  sofarAsk = 0,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const switching = useRef(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set()); // people whose entry is open
  const [asked, setAsked] = useState<number | null>(null); // the last ask this journal has opened an entry for
  if (ask && ask.n !== asked) {
    setAsked(ask.n);
    setOpened(new Set([...opened, ask.name]));
  }

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const wide = window.matchMedia(JOURNAL_LEAF);
    if (open && !dialog.open) {
      present(dialog);
      dialog.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    } else if (!open && dialog.open) {
      dialog.close();
    }
    // Crossing the breakpoint while open swaps a sheet for a leaf, or back: close it, and
    // present it again when its close event arrives (the event is queued, not synchronous).
    const onChange = () => {
      if (!dialog.open) return;
      switching.current = true;
      dialog.close();
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dialog.open) {
        e.preventDefault();
        onClose();
      }
    };
    const onCloseEvent = () => {
      if (!switching.current) return onClose();
      switching.current = false;
      if (!open) return; // closed meanwhile: stays closed
      present(dialog);
      dialog.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    };
    dialog.addEventListener("close", onCloseEvent);
    dialog.addEventListener("keydown", onEscape);
    return () => {
      dialog.removeEventListener("close", onCloseEvent);
      dialog.removeEventListener("keydown", onEscape);
    };
  }, [onClose, open]);

  const people = peopleMet(read, view, t.cast);
  const askedAt = ask ? people.findIndex((p) => p.name === ask.name) : -1;
  useEffect(() => {
    if (askedAt < 0) return;
    const frame = requestAnimationFrame(() => document.getElementById(`j-who-${askedAt}`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [askedAt, ask?.n]);
  useEffect(() => {
    if (!settingsAsk) return;
    const frame = requestAnimationFrame(() => document.getElementById("j-night")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [settingsAsk]);
  useEffect(() => {
    if (!sofarAsk) return;
    const frame = requestAnimationFrame(() => document.getElementById("j-sofar")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [sofarAsk]);

  const number = chapter?.number ?? 1;
  const target = view?.target;
  const chaptersInAll = view?.chapters.length ?? number;
  const known = [...new Set(read.filter((b) => b.learns).map((b) => b.learns as string))];
  const sofar = view?.chapters ?? [];
  // Marks for each chapter so far, and the rest of the target left open; the length is a
  // target, so the open marks are only ever "about".
  const marks = Math.max(target ?? number, number);

  return (
    <dialog
      ref={ref}
      id="journal"
      className={styles.journal}
      aria-labelledby="journal-heading"
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // the backdrop of the phone sheet
      }}
    >
      <div className={styles.journalInner}>
        <div className={styles.journalHead}>
          <h2 id="journal-heading" tabIndex={-1}>
            {journalName}
          </h2>
          <button type="button" className={styles.textControl} onClick={onClose}>
            Close
          </button>
        </div>

        <section className={styles.journalSection} aria-labelledby="j-where">
          <h3 id="j-where">Where you are</h3>
          {ended ? (
            <p>The story is over. It ended in {chapter ? whereLine(chapter) : `chapter ${numberWord(number)}`}.</p>
          ) : (
            <p>
              {capital(chapter ? whereLine(chapter) : `chapter ${numberWord(number)}`)}
              {chapter?.last ? ", the last" : ""}, {chapter?.title ?? t.chapterOne ?? "not yet set"}.
              {place ? ` ${place}.` : null}
            </p>
          )}
          {chapter?.last || ended ? (
            <p className={styles.journalQuiet}>{capital(numberWord(chaptersInAll))} chapters in all.</p>
          ) : target === undefined ? null : (
            <p className={styles.journalQuiet}>About {numberWord(target)} chapters.</p>
          )}
          <ol className={styles.marks} aria-hidden="true">
            {Array.from({ length: ended || chapter?.last ? number : marks }, (_, i) => (
              <li
                key={i}
                data-state={ended || i + 1 < number ? "done" : i + 1 === number ? "current" : undefined}
              />
            ))}
          </ol>
        </section>

        <section className={styles.journalSection} aria-labelledby="j-sofar">
          <h3 id="j-sofar" tabIndex={-1}>The story so far</h3>
          {sofar.length ? (
            <ol className={styles.journalList}>
              {sofar.map((c) => (
                <li key={c.number}>
                  <span className={styles.journalChapter}>Chapter {numberWord(c.number)},</span> {c.title}
                  {c.chosen ? <span className={styles.journalTold}>{fill(c.chosen.told, name)}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.journalEmpty}>Nothing yet. Each chapter is kept here, with the turn the story took after it.</p>
          )}
        </section>

        {known.length ? (
          <section className={styles.journalSection} aria-labelledby="j-know">
            <h3 id="j-know">What you know</h3>
            <ul className={styles.journalList}>
              {known.map((k) => (
                <li key={k}>{fill(k, name)}</li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className={styles.journalSection} aria-labelledby="j-people">
          <h3 id="j-people">People</h3>
          {people.length ? (
            <ul className={styles.journalList}>
              {people.map(({ name: n, part }, i) => {
                const entry = whoIs(n, view, world);
                if (!entry.length) {
                  return (
                    <li key={n}>
                      <strong>{n}</strong>, {part}
                    </li>
                  );
                }
                const open = opened.has(n);
                return (
                  <li key={n}>
                    <button
                      type="button"
                      id={`j-who-${i}`}
                      className={styles.person}
                      aria-expanded={open}
                      aria-controls={`j-person-${i}`}
                      onClick={() => setOpened((was) => new Set(open ? [...was].filter((x) => x !== n) : [...was, n]))}
                    >
                      <span>
                        <strong>{n}</strong>, {part}
                      </span>
                    </button>
                    <ul id={`j-person-${i}`} className={styles.personKnown} hidden={!open}>
                      {entry.map((l, k) => (
                        <li key={k}>
                          {fill(l.text, name)} <span className={styles.personFrom}>From {l.from}.</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.journalEmpty}>No one met yet.</p>
          )}
        </section>

        <section className={styles.journalSection} aria-labelledby="j-reading">
          <h3 id="j-reading">Reading</h3>
          <label className={styles.setting}>
            <input
              id="j-whole"
              type="checkbox"
              checked={wholeChapter || reduced}
              disabled={reduced}
              aria-labelledby="j-whole-label"
              aria-describedby={reduced ? "j-reduced" : undefined}
              onChange={(e) => onWholeChapter(e.target.checked)}
            />
            <span id="j-whole-label">Show each chapter whole, instead of a paragraph at a time</span>
          </label>
          {reduced ? (
            <p className={styles.journalEmpty} id="j-reduced">
              On, because this device asks for reduced motion.
            </p>
          ) : null}
          <label className={styles.setting}>
            <input
              id="j-night"
              type="checkbox"
              aria-labelledby="j-night-label"
              checked={night}
              onChange={(e) => onNight(e.target.checked ? "night" : "day")}
            />
            <span id="j-night-label">Night: light ink on a dark page</span>
          </label>
          {nightChoice === "auto" ? (
            <p className={styles.journalEmpty}>Following this device.</p>
          ) : (
            <button type="button" className={styles.textControl} onClick={() => onNight("auto")}>
              Follow this device
            </button>
          )}
          <fieldset className={styles.sizes}>
            <legend>Text size</legend>
            {TEXT_STEPS.map((step) => (
              <label key={step} className={styles.size}>
                <input
                  type="radio"
                  name="text-size"
                  aria-labelledby={`j-text-size-${step}`}
                  checked={textStep === step}
                  onChange={() => onTextStep(step)}
                />
                <span id={`j-text-size-${step}`}>{STEP_LABEL[step]}</span>
              </label>
            ))}
          </fieldset>
        </section>
      </div>
    </dialog>
  );
}
