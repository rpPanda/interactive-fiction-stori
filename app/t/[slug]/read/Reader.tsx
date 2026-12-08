"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { bandStyle } from "@/components/Cover";
import { formatNumber, LENGTHS, type Title } from "@/lib/catalogue";
import { ARRIVE_KEY, markOpened, saveEdition, useEdition, useWholeChapter, type Edition } from "@/lib/edition";
import { kitStyle, type Kit } from "@/lib/kits";
import { fill, numberWord, type Beat, type Chapter } from "@/lib/reading";
import { Journal } from "./Journal";
import styles from "./read.module.css";

export type SampleState = "resume" | "waiting" | "offline" | "won" | "lost";

const SAMPLE_LINKS: { state: SampleState | null; label: string }[] = [
  { state: null, label: "Reading from the start" },
  { state: "resume", label: "Resumed on another device" },
  { state: "waiting", label: "Waiting for the next chapter" },
  { state: "offline", label: "Next chapter unavailable" },
  { state: "won", label: "Epilogue, won" },
  { state: "lost", label: "Epilogue, lost" },
];

const ROMAN = ["I", "II", "III", "IV"];

type Progress = { beat: number; choice: string | null; beatAfter: number };

// What each sample state shows, fixed so the state reads the same for everyone.
function sampleProgress(state: SampleState, chapter: Chapter): Progress {
  const all = chapter.beats.length;
  const choice = chapter.choices[0];
  if (state === "resume") return { beat: 5, choice: null, beatAfter: 0 };
  return { beat: all, choice: choice.id, beatAfter: choice.beats.length };
}

function noop() {
  return () => {};
}

function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const q = window.matchMedia("(prefers-reduced-motion: reduce)");
      q.addEventListener("change", onChange);
      return () => q.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** True only when the title page has just opened this book in this tab. */
function useArriving(slug: string) {
  return useSyncExternalStore(
    noop,
    () => {
      try {
        return window.sessionStorage.getItem(ARRIVE_KEY) === slug;
      } catch {
        return false;
      }
    },
    () => false,
  );
}

type Props = { title: Title; chapter: Chapter | null; kit: Kit; sample?: SampleState };

export function Reader({ title: t, chapter, kit, sample }: Props) {
  const edition = useEdition(t.slug);
  const wholeChapter = useWholeChapter();
  const reduced = useReducedMotion();
  const arriving = useArriving(t.slug);
  const [settled, setSettled] = useState(false);
  const [local, setLocal] = useState<Progress | null>(null);
  const [journalOpen, setJournalOpen] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const toldRef = useRef<HTMLParagraphElement>(null);
  const keptRef = useRef<HTMLParagraphElement>(null);
  const journalButtonRef = useRef<HTMLButtonElement>(null);

  const ready = edition !== undefined;
  const name = edition?.name ?? t.suggestion.name;
  const number = edition?.number;
  const of = LENGTHS[edition?.length ?? t.length].chapters;

  useEffect(() => {
    if (!sample && edition?.name && edition.set) markOpened(t.slug);
  }, [sample, edition?.name, edition?.set, t.slug]);

  // The opening's flood settles into the world's own ground.
  useEffect(() => {
    if (!arriving) return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    // The flag outlives a remount (the streamed page replaces its fallback), then clears.
    const clear = window.setTimeout(() => {
      try {
        window.sessionStorage.removeItem(ARRIVE_KEY);
      } catch {}
    }, 2500);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(clear);
    };
  }, [arriving]);

  const stored: Progress = {
    beat: Math.max(1, edition?.beat ?? 1),
    choice: edition?.choice ?? null,
    beatAfter: Math.max(1, edition?.beatAfter ?? 1),
  };
  const base = sample && chapter ? sampleProgress(sample, chapter) : stored;
  const progress = local ?? base;
  const showAll = Boolean(wholeChapter || reduced);

  const beatsShown = chapter ? (showAll ? chapter.beats.length : Math.min(progress.beat, chapter.beats.length)) : 0;
  const choice = chapter?.choices.find((c) => c.id === progress.choice) ?? null;
  const afterShown = choice ? (showAll ? choice.beats.length : Math.min(progress.beatAfter, choice.beats.length)) : 0;
  const chapterRead = chapter ? beatsShown >= chapter.beats.length : false;
  const chapterDone = Boolean(choice && afterShown >= choice.beats.length);
  const epilogue = sample === "won" || sample === "lost" ? chapter?.epilogue[sample] : null;

  const commit = useCallback(
    (next: Progress, freshId: string | null) => {
      setLocal(next);
      setFresh(freshId);
      if (!sample) saveEdition(t.slug, next as Edition);
    },
    [sample, t.slug],
  );

  const advance = useCallback(() => {
    if (!chapter) return;
    if (!chapterRead) {
      commit({ ...progress, beat: beatsShown + 1 }, chapter.beats[beatsShown].id);
    } else if (choice && !chapterDone) {
      commit({ ...progress, beatAfter: afterShown + 1 }, choice.beats[afterShown].id);
    }
  }, [chapter, chapterRead, choice, chapterDone, progress, beatsShown, afterShown, commit]);

  function choose(id: string) {
    const c = chapter?.choices.find((x) => x.id === id);
    if (!c) return;
    commit({ ...progress, beat: chapter!.beats.length, choice: id, beatAfter: 1 }, c.beats[0].id);
    requestAnimationFrame(() => toldRef.current?.focus({ preventScroll: true }));
  }

  function restart() {
    commit({ beat: 1, choice: null, beatAfter: 1 }, null);
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }

  const closeJournal = useCallback(() => {
    setJournalOpen(false);
    requestAnimationFrame(() => journalButtonRef.current?.focus());
  }, []);

  // The browser's own surfaces (overscroll, scrollbar) take the world's colours too.
  useEffect(() => {
    const root = document.documentElement;
    root.style.background = kit.vars["--ground"];
    root.style.scrollbarColor = `${kit.vars["--ink-2"]} ${kit.vars["--ground"]}`;
    return () => {
      root.style.background = "";
      root.style.scrollbarColor = "";
    };
  }, [kit]);

  // Keep the next control in view as the chapter grows.
  useEffect(() => {
    if (!fresh) return;
    const target = continueRef.current ?? document.getElementById(`beat-${fresh}`);
    target?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [fresh, reduced]);

  // A resumed reader lands at the kept place.
  useEffect(() => {
    if (sample === "resume" && ready) keptRef.current?.scrollIntoView({ block: "center" });
  }, [sample, ready]);

  // Space continues, J opens the journal. Both leave typing and controls alone.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (journalOpen) {
        if (e.key === "Escape") closeJournal();
        return;
      }
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, button, a, [contenteditable]")) return;
      if (e.key === " " && continueRef.current) {
        e.preventDefault();
        advance();
      } else if (e.key === "j" || e.key === "J") {
        setJournalOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, journalOpen, closeJournal]);

  const read: Beat[] = chapter
    ? [...chapter.beats.slice(0, beatsShown), ...(choice ? choice.beats.slice(0, afterShown) : [])]
    : [];
  const seenPlaces = new Set<string>();

  function renderBeat(b: Beat) {
    const place = b.place && chapter ? chapter.places[b.place] : undefined;
    const firstHere = b.place && !seenPlaces.has(b.place);
    if (b.place) seenPlaces.add(b.place);
    return (
      <div key={b.id} id={`beat-${b.id}`} className={styles.beat} data-new={fresh === b.id || undefined}>
        {firstHere && place?.plate ? (
          <figure className={styles.plate}>
            <Image
              src={place.plate.src}
              alt={place.plate.alt}
              width={place.plate.width}
              height={place.plate.height}
              sizes="(max-width: 700px) 100vw, 40rem"
            />
            <figcaption>{place.name}</figcaption>
          </figure>
        ) : null}
        <p className={styles.prose}>{fill(b.text, name)}</p>
      </div>
    );
  }

  const imprint = [t.title, "Edition of One", number ? formatNumber(number) : null, `printed for ${name}`]
    .filter(Boolean)
    .join(" · ");

  const heading = epilogue ? (
    <h1 className={styles.heading}>
      <span className={styles.chapterNo}>Epilogue</span> <span>{t.title}</span>
    </h1>
  ) : (
    <h1 className={styles.heading}>
      <span className={styles.chapterNo}>Chapter {numberWord(chapter?.number ?? 1)}</span>{" "}
      <span>{chapter?.title ?? t.opening.chapterTitle}</span>
    </h1>
  );

  return (
    <main
      className={`${styles.page} ${kit.fonts}`}
      style={{ ...kitStyle(kit), ...bandStyle(t) }}
      data-kit={kit.id}
      data-marker={kit.marker}
      data-arrive={arriving ? (settled ? "settle" : "flood") : undefined}
      data-ready={ready || undefined}
      data-journal={journalOpen || undefined}
    >
      <header className={styles.running}>
        <Link href="/" className={styles.wayOut}>
          Tonight’s titles
        </Link>
        <p className={styles.runningTitle}>{t.title}</p>
        <button
          type="button"
          ref={journalButtonRef}
          className={styles.journalButton}
          aria-expanded={journalOpen}
          onClick={() => (journalOpen ? closeJournal() : setJournalOpen(true))}
        >
          Journal
        </button>
      </header>

      <article className={styles.column} aria-labelledby="chapter-heading">
        <div className={styles.band} aria-hidden="true" />
        <div id="chapter-heading">{heading}</div>

        {epilogue ? (
          <>
            <div className={styles.beats}>{epilogue.map(renderBeat)}</div>
            <footer className={styles.colophon}>
              <p className={styles.endLine}>The end.</p>
              <p className={styles.imprint}>{imprint}</p>
              <p>
                {sample === "won"
                  ? "The story is over and it went your way. The world carries on without it."
                  : "The story is over and it did not go your way. The world carries on without it."}
              </p>
              <Link href="/" className={styles.textControl}>
                Choose another title
              </Link>
            </footer>
          </>
        ) : chapter ? (
          <>
            <div className={styles.beats} aria-live="polite" aria-relevant="additions">
              {chapter.beats.slice(0, beatsShown).map((b, i) => (
                <div key={b.id}>
                  {renderBeat(b)}
                  {sample === "resume" && i === beatsShown - 1 ? (
                    <p className={styles.kept} ref={keptRef}>
                      You last read this on another device. Your place is kept here.
                    </p>
                  ) : null}
                </div>
              ))}
            </div>

            {chapterRead && !choice ? (
              <fieldset className={styles.choices}>
                <legend className={styles.choicesLegend}>{fill("What does {first} do?", name)}</legend>
                <ol>
                  {chapter.choices.map((c, i) => (
                    <li key={c.id}>
                      <button type="button" className={styles.choice} onClick={() => choose(c.id)}>
                        <span className={styles.marker} aria-hidden="true">
                          {kit.marker === "ledger" ? ROMAN[i] : null}
                        </span>
                        <span className={styles.choiceText}>
                          <span className={styles.choiceLabel}>{c.label}</span>
                          <span className={styles.risk}>
                            <span className="visually-hidden">Risk: </span>
                            {c.risk}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </fieldset>
            ) : null}

            {choice ? (
              <>
                <p className={styles.told} ref={toldRef} tabIndex={-1}>
                  <span className={styles.toldMark} aria-hidden="true" />
                  {fill(choice.told, name)}
                </p>
                <div className={styles.beats} aria-live="polite" aria-relevant="additions">
                  {choice.beats.slice(0, afterShown).map(renderBeat)}
                </div>
              </>
            ) : null}

            {!chapterRead || (choice && !chapterDone) ? (
              <button type="button" ref={continueRef} className={styles.continue} onClick={advance}>
                Continue <span className={styles.key}>Space</span>
              </button>
            ) : null}

            {chapterDone && choice ? (
              <NextChapter
                state={sample}
                number={chapter.number + 1}
                title={choice.next}
                onRestart={sample ? undefined : restart}
              />
            ) : null}
          </>
        ) : (
          <>
            <p className={styles.prose}>{fill(t.opening.paragraph, name)}</p>
            <p className={styles.waiting}>
              Sample prose, synthetic. This title has only its first paragraph written. The sample chapters
              are in The Lamplighter’s Ledger and A Winter Engagement.
            </p>
          </>
        )}

        <nav className={styles.samples} aria-labelledby="sample-states">
          <p id="sample-states">Sample prose, synthetic. Other states of this page:</p>
          <ul>
            {SAMPLE_LINKS.map((s) => (
              <li key={s.label}>
                <Link
                  href={s.state ? `/t/${t.slug}/read?state=${s.state}` : `/t/${t.slug}/read`}
                  aria-current={(s.state ?? undefined) === sample ? "page" : undefined}
                >
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </article>

      <Journal
        open={journalOpen}
        onClose={closeJournal}
        title={t}
        chapterNumber={chapter?.number ?? 1}
        chapterTitle={chapter?.title ?? t.opening.chapterTitle}
        of={of}
        imprint={imprint}
        read={read}
        told={choice ? fill(choice.told, name) : null}
        place={chapter?.places[read.findLast((b) => b.place)?.place ?? ""]?.name ?? null}
        name={name}
        wholeChapter={Boolean(wholeChapter)}
        reduced={reduced}
      />
    </main>
  );
}

function NextChapter({
  state,
  number,
  title,
  onRestart,
}: {
  state?: SampleState;
  number: number;
  title: string;
  onRestart?: () => void;
}) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (state !== "waiting") return;
    const timer = window.setTimeout(() => setLong(true), 6000);
    return () => window.clearTimeout(timer);
  }, [state]);

  const heading = (
    <h2 className={styles.nextHeading}>
      <span className={styles.chapterNo}>Chapter {numberWord(number)}</span> <span>{title}</span>
    </h2>
  );

  if (state === "waiting") {
    return (
      <section className={styles.next} aria-live="polite">
        {heading}
        <p className={styles.waiting}>
          {long
            ? "This chapter is taking longer than usual. Your place is kept, so you can close the book and come back to it."
            : "The next chapter is being set for you."}
        </p>
      </section>
    );
  }

  if (state === "offline") {
    return (
      <section className={styles.next}>
        {heading}
        <p className={styles.waiting}>
          This chapter can’t be written right now. Everything you have read stays here, and your place is
          kept.
        </p>
        <Link href="?state=offline" className={styles.textControl}>
          Try again
        </Link>
      </section>
    );
  }

  return (
    <section className={styles.next}>
      <p className={styles.endLine}>End of chapter {numberWord(number - 1)}.</p>
      <p className={styles.waiting}>
        In the finished book, chapter {numberWord(number)}, “{title}”, is written for you while you read
        this one. This sample stops here.
      </p>
      {onRestart ? (
        <button type="button" className={styles.textControl} onClick={onRestart}>
          Read the chapter again and choose differently
        </button>
      ) : null}
    </section>
  );
}
