"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Cover } from "@/components/Cover";
import { CANON, formatNumber, LENGTHS, WORLDS, type Length, type Title } from "@/lib/catalogue";
import { ARRIVE_KEY, saveEdition, useEdition } from "@/lib/edition";
import { openBook } from "@/lib/open-book";
import styles from "./title-page.module.css";

const STEPS = [
  { label: "Casting the roles", ms: 1700 },
  { label: "Drawing up the plan", ms: 2300 },
  { label: "Checking the plan against the world", ms: 1900 },
  { label: "Setting chapter one", ms: 1700 },
];

const KIND: Record<Length, string> = {
  short: "A short story",
  medium: "A story of medium length",
  novel: "A novel",
};

// The name is printed in full at every width. On a narrow phone, when it would push Open the book
// below the screen, it is set a step smaller (down to the label size), then the sheet is tightened.
const NAME_SIZES = Array.from({ length: 11 }, (_, i) => 1.5 - i * 0.0625);
const FIT_STAGES = ["name", "tight", "tightest"];

function fitName(layout: HTMLElement, button: HTMLElement) {
  // Measured from the top of the page, so the result does not depend on how far it is scrolled.
  const fits = () => button.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight;
  layout.removeAttribute("data-fit");
  layout.style.removeProperty("--name-fit");
  if (!window.matchMedia("(max-width: 389px)").matches || fits()) return;
  for (const stage of FIT_STAGES) {
    layout.dataset.fit = stage;
    for (const size of NAME_SIZES) {
      layout.style.setProperty("--name-fit", `${size}rem`);
      if (fits()) return;
    }
  }
}

export function TitlePage({ title: t }: { title: Title }) {
  const router = useRouter();
  const edition = useEdition(t.slug);
  const coverRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const [step, setStep] = useState(0);
  const [opening, setOpening] = useState(false);

  const isSet = Boolean(edition?.set);
  const needsSetting = edition?.name && !isSet;
  const name = edition?.name;

  useLayoutEffect(() => {
    const layout = layoutRef.current;
    const button = openRef.current;
    if (!layout || !button) return;
    let live = true;
    const fit = () => {
      if (live) fitName(layout, button);
    };
    fit();
    document.fonts?.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => {
      live = false;
      window.removeEventListener("resize", fit);
    };
  }, [name, isSet, step]);

  useEffect(() => {
    if (!needsSetting) return;
    const timers: number[] = [];
    let at = 0;
    STEPS.forEach((s, i) => {
      at += s.ms;
      timers.push(window.setTimeout(() => setStep(i + 1), at));
    });
    timers.push(window.setTimeout(() => saveEdition(t.slug, { set: true }), at + 200));
    return () => timers.forEach(window.clearTimeout);
  }, [needsSetting, t.slug]);

  useEffect(
    () => () => {
      undoRef.current?.();
      undoRef.current = null;
      setOpening(false);
    },
    [],
  );

  if (edition === undefined) return <div className={styles.reading} />;

  if (!edition?.name) {
    return (
      <div className={styles.missing}>
        <h1 className={styles.missingHeading}>No one is written into this edition yet.</h1>
        <p>The title page prints the reader’s name. Start with the cast.</p>
        <div className={styles.actions}>
          <Link href={`/samples/${t.slug}/cast`} className="button">
            Go to the cast
          </Link>
          <Link href={`/samples/${t.slug}`} className="textlink">
            Back to the back cover
          </Link>
        </div>
      </div>
    );
  }

  const length = edition.length ?? t.length;
  const tone = edition.tone ?? t.defaults.tone;
  const canon = edition.canon ?? t.defaults.canon;
  const done = isSet ? STEPS.length : step;

  async function open() {
    const figure = coverRef.current?.querySelector("figure");
    if (!figure || opening) return;
    setOpening(true);
    const { done: finished, undo } = openBook(figure);
    undoRef.current = undo;
    await finished;
    try {
      window.sessionStorage.setItem(ARRIVE_KEY, t.slug);
    } catch {}
    router.push(`/samples/${t.slug}/read`);
  }

  return (
    <div className={styles.layout} ref={layoutRef}>
      <div className={styles.cover} ref={coverRef}>
        <Cover title={t} number={edition.number} heading="p" priority sizes="(max-width: 760px) 70vw, 30vw" />
      </div>

      <div className={styles.sheet}>
        <h1 className={styles.title}>{t.title}</h1>
        <p className={styles.terms}>
          {KIND[length]} in about {LENGTHS[length].chapters} chapters, told {tone}.{" "}
          {CANON[canon]}.
        </p>
        <p className={styles.world}>Set in the world of {WORLDS[t.world].name}.</p>

        <div className={styles.imprint}>
          <p className={styles.printedFor}>
            Printed for <span className={styles.name}>{edition.name}</span>
          </p>
          <p className={styles.number}>
            Edition of One · {edition.number ? formatNumber(edition.number) : "number not yet issued"}
          </p>
        </div>

        <p className={styles.settingNote} role="status">
          {done < STEPS.length
            ? `Your edition is being set. This can take a few minutes. ${STEPS[done].label}.`
            : "Your edition is set and ready to open."}
        </p>

        <div className={styles.actions}>
          <button type="button" className="button" disabled={!isSet || opening} onClick={open} ref={openRef}>
            Open the book
          </button>
          <Link href={`/samples/${t.slug}/note`} className="textlink">
            Back to the note on this edition
          </Link>
        </div>

        {done < STEPS.length ? (
          <ol className={styles.steps} aria-hidden>
            {STEPS.map((s, i) => (
              <li
                key={s.label}
                className={styles.step}
                data-state={i < done ? "done" : i === done ? "current" : "waiting"}
                style={{ "--ms": `${s.ms}ms` } as CSSProperties}
              >
                <svg className={styles.tick} viewBox="0 0 16 16">
                  <path d="M2.5 8.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.25" />
                </svg>
                <span>{s.label}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}
