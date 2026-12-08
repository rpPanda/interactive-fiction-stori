"use client";

import { useEffect, useRef } from "react";
import type { Title } from "@/lib/catalogue";
import { setWholeChapter } from "@/lib/edition";
import { fill, numberWord, type Beat } from "@/lib/reading";
import styles from "./read.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  title: Title;
  ended: boolean; // the story is over
  chapterNumber: number;
  chapterTitle: string;
  of: number;
  read: Beat[];
  told: string | null;
  place: string | null;
  name: string;
  wholeChapter: boolean;
  reduced: boolean;
};

// A side leaf beside the column on a wide screen, so reading can go on; a sheet over the
// page on a phone, where there is no room beside it.
const WIDE = "(min-width: 1100px)";

export function Journal({
  open,
  onClose,
  title: t,
  ended,
  chapterNumber,
  chapterTitle,
  of,
  read,
  told,
  place,
  name,
  wholeChapter,
  reduced,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const switching = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const wide = window.matchMedia(WIDE);
    const present = () => (wide.matches ? dialog.show() : dialog.showModal());
    if (open && !dialog.open) {
      present();
      dialog.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    } else if (!open && dialog.open) {
      dialog.close();
    }
    // Crossing the breakpoint while open swaps a sheet for a leaf, or back.
    const onChange = () => {
      if (!dialog.open) return;
      switching.current = true;
      dialog.close();
      present();
      switching.current = false;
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
      if (!switching.current) onClose();
    };
    dialog.addEventListener("close", onCloseEvent);
    dialog.addEventListener("keydown", onEscape);
    return () => {
      dialog.removeEventListener("close", onCloseEvent);
      dialog.removeEventListener("keydown", onEscape);
    };
  }, [onClose]);

  const known = read.filter((b) => b.learns).map((b) => b.learns as string);
  const metNames = new Set(read.flatMap((b) => b.meets ?? []));
  const people = t.cast.filter((c) => metNames.has(c.name));

  return (
    <dialog
      ref={ref}
      className={styles.journal}
      aria-labelledby="journal-heading"
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // the backdrop of the phone sheet
      }}
    >
      <div className={styles.journalInner}>
        <div className={styles.journalHead}>
          <h2 id="journal-heading" tabIndex={-1}>
            Journal
          </h2>
          <button type="button" className={styles.textControl} onClick={onClose}>
            Close
          </button>
        </div>

        <section className={styles.journalSection} aria-labelledby="j-where">
          <h3 id="j-where">Where you are</h3>
          {ended ? (
            <p>The epilogue. The story is over.</p>
          ) : (
            <p>
              Chapter {numberWord(chapterNumber)} of {numberWord(of)}, {chapterTitle}.
              {place ? ` ${place}.` : null}
            </p>
          )}
          <ol className={styles.marks} aria-label={ended ? `All ${of} chapters read` : `Chapter ${chapterNumber} of ${of}`}>
            {Array.from({ length: of }, (_, i) => (
              <li
                key={i}
                data-state={ended || i + 1 < chapterNumber ? "done" : i + 1 === chapterNumber ? "current" : undefined}
              />
            ))}
          </ol>
        </section>

        <section className={styles.journalSection} aria-labelledby="j-know">
          <h3 id="j-know">What you know</h3>
          {known.length ? (
            <ul className={styles.journalList}>
              {known.map((k) => (
                <li key={k}>{fill(k, name)}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.journalEmpty}>{fill("Nothing yet. What {first} learns is noted here.", name)}</p>
          )}
        </section>

        <section className={styles.journalSection} aria-labelledby="j-people">
          <h3 id="j-people">People</h3>
          {people.length ? (
            <ul className={styles.journalList}>
              {people.map((c) => (
                <li key={c.name}>
                  <strong>{c.name}</strong>, {c.part}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.journalEmpty}>No one met yet.</p>
          )}
        </section>

        <section className={styles.journalSection} aria-labelledby="j-choices">
          <h3 id="j-choices">Your choices</h3>
          {told ? (
            <p>
              <span className={styles.journalChapter}>Chapter {numberWord(chapterNumber)}.</span> {told}
            </p>
          ) : (
            <p className={styles.journalEmpty}>
              {ended ? "This sample keeps no earlier choices." : "None yet. Each choice is kept here, by chapter."}
            </p>
          )}
        </section>

        <section className={styles.journalSection} aria-labelledby="j-reading">
          <h3 id="j-reading">Reading</h3>
          <label className={styles.setting}>
            <input
              type="checkbox"
              checked={wholeChapter || reduced}
              disabled={reduced}
              onChange={(e) => setWholeChapter(e.target.checked)}
            />
            <span>Show each chapter whole, instead of a paragraph at a time</span>
          </label>
          {reduced ? (
            <p className={styles.journalEmpty}>On, because this device asks for reduced motion.</p>
          ) : null}
        </section>

      </div>
    </dialog>
  );
}
