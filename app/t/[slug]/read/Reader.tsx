"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { bandStyle } from "@/components/Cover";
import { formatNumber, LENGTHS, type Title } from "@/lib/catalogue";
import { ARRIVE_KEY, markOpened, saveEdition, useEdition, useWholeChapter, type Edition } from "@/lib/edition";
import { lookStyle, type Look } from "@/lib/look";
import { useCheckedDraft } from "@/lib/looks";
import { fill, numberWord, type Beat, type Chapter } from "@/lib/reading";
import { Journal } from "./Journal";
import styles from "./read.module.css";

export type SampleState = "resume" | "elsewhere" | "waiting" | "slow" | "offline" | "won" | "lost";

const STATES: SampleState[] = ["resume", "elsewhere", "waiting", "slow", "offline", "won", "lost"];

const SAMPLE_LINKS: { state: SampleState | null; label: string }[] = [
  { state: null, label: "At your place" },
  { state: "resume", label: "Resumed here" },
  { state: "elsewhere", label: "Resumed on another device" },
  { state: "waiting", label: "Waiting for the next chapter" },
  { state: "slow", label: "A long wait" },
  { state: "offline", label: "Next chapter unavailable" },
  { state: "won", label: "Epilogue, won" },
  { state: "lost", label: "Epilogue, lost" },
];

const ROMAN = ["I", "II", "III", "IV"];
const KEPT_AT = 5; // the resumed samples stopped after this many paragraphs

type Progress = { beat: number; choice?: string; beatAfter: number };

// What each sample state shows, fixed so the state reads the same for everyone.
function sampleProgress(state: SampleState | undefined, chapter: Chapter | null): Progress {
  if (!state || !chapter) return { beat: 1, beatAfter: 1 };
  if (state === "resume" || state === "elsewhere") return { beat: KEPT_AT, beatAfter: 1 };
  const choice = chapter.choices[0];
  return { beat: chapter.beats.length, choice: choice.id, beatAfter: choice.beats.length };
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

type Props = { title: Title; chapter: Chapter | null; look: Look };

/** The page's still ground, shown only while a first load works out its address. */
export function ReaderShell({ look }: { look: Look }) {
  return <main className={styles.page} style={lookStyle(look)} />;
}

export function Reader(props: Props) {
  const params = useSearchParams();
  const sample = STATES.find((s) => s === params.get("state"));
  const preview = params.get("preview") === "draft";
  return <Book key={`${sample ?? "reading"}-${preview}`} {...props} sample={sample} preview={preview} />;
}

function Book({
  title: t,
  chapter,
  look: published,
  sample,
  preview,
}: Props & { sample?: SampleState; preview: boolean }) {
  const draft = useCheckedDraft(t.world);
  const look = preview && draft ? draft : published;
  const edition = useEdition(t.slug);
  const wholeChapter = useWholeChapter();
  const reduced = useReducedMotion();
  const arriving = useArriving(t.slug);
  const [settled, setSettled] = useState(false);
  const [local, setLocal] = useState<Progress>(() => sampleProgress(sample, chapter));
  const [journalOpen, setJournalOpen] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const followRef = useRef<HTMLElement | null>(null); // whatever comes after the newest paragraph
  const toldRef = useRef<HTMLParagraphElement>(null);
  const keptRef = useRef<HTMLParagraphElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Samples and previews never write to the reader's edition.
  const persist = !sample && !preview;
  const ready = edition !== undefined;
  const name = edition?.name ?? t.suggestion.name;
  const number = edition?.number;
  const of = LENGTHS[edition?.length ?? t.length].chapters;

  useEffect(() => {
    if (persist && edition?.name && edition.set) markOpened(t.slug);
  }, [persist, edition?.name, edition?.set, t.slug]);

  // The opening's flood settles into the world's own ground.
  useEffect(() => {
    if (!arriving) return;
    const forget = () => {
      try {
        window.sessionStorage.removeItem(ARRIVE_KEY);
      } catch {}
    };
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    // The flag is read on every render, so it stays until the settle has played.
    const timer = window.setTimeout(forget, 2500);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      forget();
    };
  }, [arriving]);

  // The stored edition is the truth, so another tab's progress is never overwritten.
  const progress: Progress = persist
    ? { beat: Math.max(1, edition?.beat ?? 1), choice: edition?.choice, beatAfter: Math.max(1, edition?.beatAfter ?? 1) }
    : local;
  const showAll = Boolean(wholeChapter || reduced || preview);
  const choice = chapter?.choices.find((c) => c.id === progress.choice) ?? null;
  const beatsShown = chapter ? (showAll ? chapter.beats.length : Math.min(progress.beat, chapter.beats.length)) : 0;
  const afterShown = choice ? (showAll ? choice.beats.length : Math.min(progress.beatAfter, choice.beats.length)) : 0;
  const chapterRead = chapter ? beatsShown >= chapter.beats.length : false;
  const chapterDone = Boolean(choice && afterShown >= choice.beats.length);
  const canContinue = Boolean(chapter) && (!chapterRead || Boolean(choice && !chapterDone));
  const epilogue = sample === "won" || sample === "lost" ? chapter?.epilogue[sample] : null;

  const apply = useCallback(
    (patch: Partial<Progress>, freshId: string | null) => {
      setFresh(freshId);
      if (persist) saveEdition(t.slug, patch as Edition);
      else setLocal((p) => ({ ...p, ...patch }));
    },
    [persist, t.slug],
  );

  // Text once shown stays shown: whole-chapter reading raises the kept place, so turning it
  // off later hides nothing.
  useEffect(() => {
    if (!persist || !showAll || !chapter || !ready) return;
    const patch: Edition = {};
    if (progress.beat < chapter.beats.length) patch.beat = chapter.beats.length;
    if (choice && progress.beatAfter < choice.beats.length) patch.beatAfter = choice.beats.length;
    if (Object.keys(patch).length) saveEdition(t.slug, patch);
  }, [persist, showAll, chapter, choice, ready, progress.beat, progress.beatAfter, t.slug]);

  const advance = useCallback(() => {
    if (!chapter) return;
    if (!chapterRead) apply({ beat: beatsShown + 1 }, chapter.beats[beatsShown].id);
    else if (choice && !chapterDone) apply({ beatAfter: afterShown + 1 }, choice.beats[afterShown].id);
  }, [chapter, chapterRead, choice, chapterDone, beatsShown, afterShown, apply]);

  function choose(id: string) {
    const c = chapter?.choices.find((x) => x.id === id);
    if (!c || !chapter) return;
    apply({ beat: chapter.beats.length, choice: id, beatAfter: 1 }, c.beats[0].id);
    requestAnimationFrame(() => toldRef.current?.focus({ preventScroll: true }));
  }

  function restart() {
    apply({ beat: 1, choice: undefined, beatAfter: 1 }, null);
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }

  const openJournal = useCallback(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setJournalOpen(true);
  }, []);

  // Focus goes back where it was, without moving the page.
  const closeJournal = useCallback(() => {
    setJournalOpen(false);
    requestAnimationFrame(() => {
      const opener = openerRef.current;
      if (opener && opener !== document.body && document.contains(opener)) opener.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }, []);

  // The browser's own surfaces (overscroll, scrollbar) take the world's colours too.
  useEffect(() => {
    const root = document.documentElement;
    root.style.background = look.colors.ground;
    root.style.scrollbarColor = `${look.colors.ink2} ${look.colors.ground}`;
    return () => {
      root.style.background = "";
      root.style.scrollbarColor = "";
    };
  }, [look]);

  // Bring the new paragraph and what follows it into view; if both cannot fit, the paragraph's
  // top wins, so a new plate is never half above the screen.
  useEffect(() => {
    if (!fresh) return;
    const beat = document.getElementById(`beat-${fresh}`);
    if (!beat) return;
    const follow = followRef.current;
    const behavior = reduced ? "auto" : "smooth";
    if (beat.offsetHeight + (follow?.offsetHeight ?? 0) + 64 > window.innerHeight) {
      beat.scrollIntoView({ block: "start", behavior });
    } else {
      (follow ?? beat).scrollIntoView({ block: "nearest", behavior });
    }
  }, [fresh, reduced]);

  // A resumed reader lands at the kept place.
  useEffect(() => {
    if ((sample === "resume" || sample === "elsewhere") && ready) keptRef.current?.scrollIntoView({ block: "center" });
  }, [sample, ready]);

  // Space continues and J opens the journal. Typing is left alone; a focused control keeps
  // its own Space.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (journalOpen) {
        if (e.key === "Escape") closeJournal();
        return;
      }
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        openJournal();
      } else if (e.key === " " && canContinue && !el.closest("button, a")) {
        e.preventDefault();
        advance();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, journalOpen, closeJournal, openJournal, canContinue]);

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
  const kept =
    sample === "elsewhere"
      ? "You last read this on another device. Your place is kept here."
      : sample === "resume"
        ? "Your place is kept here."
        : null;

  return (
    <main
      className={styles.page}
      style={{ ...lookStyle(look), ...bandStyle(t) }}
      data-choice={look.marks.choice}
      data-close={look.marks.close}
      data-frame={look.marks.plateFrame}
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
          className={styles.journalButton}
          aria-expanded={journalOpen}
          onClick={() => (journalOpen ? closeJournal() : openJournal())}
        >
          Journal
        </button>
      </header>

      <article className={styles.column} aria-labelledby="chapter-heading">
        {preview ? (
          <p className={styles.previewNote}>
            {draft
              ? `Draft look “${draft.name}”, from the look editor. Readers see the published look.`
              : "No draft that passes the checks yet. This is the published look."}
          </p>
        ) : null}
        <div className={styles.band} aria-hidden="true" />
        <h1 className={styles.heading} id="chapter-heading">
          {epilogue ? (
            <>
              <span className={styles.chapterNo}>Epilogue</span> <span>{t.title}</span>
            </>
          ) : (
            <>
              <span className={styles.chapterNo}>Chapter {numberWord(chapter?.number ?? 1)}</span>{" "}
              <span>{chapter?.title ?? t.opening.chapterTitle}</span>
            </>
          )}
        </h1>
        <p className={styles.sampleLabel}>Sample prose, synthetic</p>

        {epilogue ? (
          <>
            <div className={styles.beats}>{epilogue.map(renderBeat)}</div>
            <footer className={styles.colophon}>
              <p className={styles.endLine}>The end.</p>
              <p className={styles.imprint}>{imprint}</p>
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
                  {kept && i === KEPT_AT - 1 ? (
                    <p className={styles.kept} ref={keptRef}>
                      {kept}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>

            {chapterRead && !choice ? (
              <fieldset className={styles.choices} ref={(el) => void (followRef.current = el)}>
                <legend className={styles.choicesLegend}>{fill("What does {first} do?", name)}</legend>
                <ol>
                  {chapter.choices.map((c, i) => (
                    <li key={c.id}>
                      <button type="button" className={styles.choice} onClick={() => choose(c.id)}>
                        <span className={styles.marker} aria-hidden="true">
                          {look.marks.choice === "ledger" ? ROMAN[i] : null}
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

            {canContinue ? (
              <button
                type="button"
                ref={(el) => void (followRef.current = el)}
                className={styles.continue}
                onClick={advance}
              >
                Continue <span className={styles.key}>Space</span>
              </button>
            ) : null}

            {chapterDone && choice ? (
              <NextChapter
                state={sample}
                number={chapter.number + 1}
                title={choice.next}
                opening={choice.nextOpening ? fill(choice.nextOpening, name) : null}
                slug={t.slug}
                onRestart={persist ? restart : undefined}
                followRef={followRef}
              />
            ) : null}
          </>
        ) : (
          <>
            <p className={`${styles.prose} ${styles.lone}`}>{fill(t.opening.paragraph, name)}</p>
            <p className={styles.waiting}>
              This title has only its first paragraph written. The sample chapters are in The Lamplighter’s
              Ledger and A Winter Engagement.
            </p>
          </>
        )}

        {chapter ? (
          <nav className={styles.samples} aria-labelledby="sample-states">
            <p id="sample-states">Other states of this page, as samples:</p>
            <ul>
              {SAMPLE_LINKS.map((s) => (
                <li key={s.label}>
                  <Link
                    href={s.state ? `/t/${t.slug}/read?state=${s.state}` : `/t/${t.slug}/read`}
                    aria-current={(s.state ?? undefined) === sample && !preview ? "page" : undefined}
                  >
                    {s.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </article>

      <Journal
        open={journalOpen}
        onClose={closeJournal}
        title={t}
        ended={Boolean(epilogue)}
        chapterNumber={chapter?.number ?? 1}
        chapterTitle={chapter?.title ?? t.opening.chapterTitle}
        of={of}
        read={read}
        told={choice && !epilogue ? fill(choice.told, name) : null}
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
  opening,
  slug,
  onRestart,
  followRef,
}: {
  state?: SampleState;
  number: number;
  title: string;
  opening: string | null;
  slug: string;
  onRestart?: () => void;
  followRef: React.RefObject<HTMLElement | null>;
}) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (state !== "waiting" && state !== "slow") return;
    const timer = window.setTimeout(() => setStage(1), state === "waiting" ? 2500 : 5000);
    return () => window.clearTimeout(timer);
  }, [state]);

  const heading = (
    <h2 className={styles.nextHeading}>
      <span className={styles.chapterNo}>Chapter {numberWord(number)}</span> <span>{title}</span>
    </h2>
  );

  // The heading comes first; the text follows when it is ready. No spinner.
  if (state === "waiting") {
    return (
      <section className={styles.next} aria-live="polite" ref={(el) => void (followRef.current = el)}>
        {heading}
        {stage && opening ? (
          <>
            <p className={`${styles.prose} ${styles.lone}`} data-new>
              {opening}
            </p>
            <p className={styles.waiting}>The sample stops after this paragraph.</p>
          </>
        ) : (
          <p className={styles.waiting}>The next chapter is being set for you.</p>
        )}
      </section>
    );
  }

  if (state === "slow") {
    return (
      <section className={styles.next} aria-live="polite" ref={(el) => void (followRef.current = el)}>
        {heading}
        <p className={styles.waiting}>
          {stage
            ? "This chapter is taking longer than usual. Your place is kept, so you can close the book and come back to it."
            : "The next chapter is being set for you."}
        </p>
      </section>
    );
  }

  if (state === "offline") {
    return (
      <section className={styles.next} ref={(el) => void (followRef.current = el)}>
        {heading}
        <p className={styles.waiting}>
          This chapter can’t be written right now. Everything you have read stays here, and your place is
          kept.
        </p>
        <Link href={`/t/${slug}/read?state=waiting`} className={styles.textControl}>
          Try again
        </Link>
      </section>
    );
  }

  return (
    <section className={styles.next} ref={(el) => void (followRef.current = el)}>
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
