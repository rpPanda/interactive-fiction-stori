"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { bandStyle, Cover } from "@/components/Cover";
import { Mark } from "@/components/Mark";
import { allTitles, formatNumber, type Title } from "@/lib/catalogue";
import {
  ARRIVE_KEY,
  beginNewEdition,
  markOpened,
  saveEdition,
  useEdition,
  useWholeChapter,
  type Edition,
} from "@/lib/edition";
import { lookStyle, type Look } from "@/lib/look";
import { useCheckedDraft } from "@/lib/looks";
import { fill, numberWord, PLACES, SAMPLE_PATHS } from "@/lib/reading";
import { compile, type ChapterView, type EndingView, type Paragraph, type SampleStory, type StoryView } from "@/lib/story";
import { Journal } from "./Journal";
import styles from "./read.module.css";

export type SampleState = "resume" | "elsewhere" | "turn" | "slow" | "offline" | "won" | "lost" | "caught";

const STATES: SampleState[] = ["resume", "elsewhere", "turn", "slow", "offline", "won", "lost", "caught"];

const SAMPLE_LINKS: { state: SampleState | null; label: string }[] = [
  { state: null, label: "At your place" },
  { state: "resume", label: "Resumed here" },
  { state: "elsewhere", label: "Resumed on another device" },
  { state: "turn", label: "The next chapter being set" },
  { state: "slow", label: "A long wait" },
  { state: "offline", label: "Next chapter unavailable" },
  { state: "won", label: "Ended well" },
  { state: "lost", label: "Ended badly" },
  { state: "caught", label: "Caught" },
];

const ROMAN = ["I", "II", "III", "IV"];
const KEPT_AT = 5; // the resumed samples stopped after this many paragraphs

// Timing of a chapter being written, after the S1 bench: the fastest writer's median wait
// for first words, then paragraphs faster than anyone reads them.
const FIRST_PARAGRAPH = 7000;
const NEXT_PARAGRAPH = 1800;
const LONG_WAIT = 12000;
const NOTE_FOR = 6500;

type Progress = { made: string[]; beat: number };
type Setting = { chapter: number; count: number; long: boolean; started: number };
type Note = { chapter: number; text: string; leaving: boolean };

const ALL = Number.MAX_SAFE_INTEGER;

// What each sample state shows, fixed so the state reads the same for everyone.
function sampleProgress(state: SampleState | undefined, slug: string): Progress {
  const paths = SAMPLE_PATHS[slug];
  if (!state || !paths) return { made: [], beat: 1 };
  if (state === "resume" || state === "elsewhere") return { made: [], beat: KEPT_AT };
  if (state === "turn" || state === "slow" || state === "offline") return { made: paths.turn, beat: 1 };
  return { made: paths[state] ?? paths.lost, beat: ALL };
}

function isTurn(state: SampleState | undefined) {
  return state === "turn" || state === "slow" || state === "offline";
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

type Props = { title: Title; story: SampleStory | null; look: Look };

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
  story,
  look: published,
  sample,
  preview,
}: Props & { sample?: SampleState; preview: boolean }) {
  const router = useRouter();
  const draft = useCheckedDraft(t.world);
  const look = preview && draft ? draft : published;
  const edition = useEdition(t.slug);
  const wholeChapter = useWholeChapter();
  const reduced = useReducedMotion();
  const arriving = useArriving(t.slug);
  const [settled, setSettled] = useState(false);
  const [local, setLocal] = useState<Progress>(() => sampleProgress(sample, t.slug));
  const [journalOpen, setJournalOpen] = useState(false);
  const [live, setLive] = useState(false); // the reader has turned a page here
  const [setting, setSetting] = useState<Setting | null>(() =>
    story && isTurn(sample) ? { chapter: local.made.length, count: 0, long: false, started: 0 } : null,
  );
  const [note, setNote] = useState<Note | null>(() => {
    if (!story || sample !== "turn") return null;
    const chosen = compile(story, local.made).chapters.at(-2)?.chosen;
    return chosen ? { chapter: local.made.length, text: chosen.changed, leaving: false } : null;
  });
  const followRef = useRef<HTMLElement | null>(null); // whatever comes after the newest paragraph
  const toldRef = useRef<HTMLParagraphElement | null>(null);
  const keptRef = useRef<HTMLParagraphElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const landedRef = useRef(false);
  const turnRef = useRef(0); // counts chapter turns, so a stale setting's timers are ignored

  // Samples and previews never write to the reader's edition.
  const persist = !sample && !preview;
  const ready = edition !== undefined;
  const name = edition?.name ?? t.suggestion.name;
  const number = edition?.number;

  // The stored edition is the truth, so another tab's progress is never overwritten.
  const progress: Progress = persist
    ? { made: edition?.made ?? [], beat: Math.max(1, edition?.beat ?? 1) }
    : local;
  const view: StoryView | null = story ? compile(story, progress.made) : null;
  const ci = view ? view.chapters.length - 1 : 0;
  const current = view?.chapters[ci] ?? null;
  const ending = current?.last ? view?.ending ?? null : null;
  const seq: Paragraph[] = current ? [...current.paragraphs, ...(ending?.epilogue ?? [])] : [];
  const unavailable = sample === "offline";
  const set = setting && setting.chapter === ci ? setting.count : seq.length;
  const showAll = Boolean(wholeChapter || reduced || preview);
  const shown = showAll ? set : Math.min(progress.beat, set);
  const blank = !unavailable && set < seq.length && (showAll || progress.beat > set);
  const canContinue = Boolean(current) && !showAll && !blank && shown < seq.length && !(unavailable && shown >= set);
  const chapterRead = Boolean(current) && shown >= seq.length;
  const finished = Boolean(ending) && chapterRead;
  const choosing = chapterRead && current !== null && !current.last && !current.chosen;
  const newest = current && live && shown > 0 ? seq[shown - 1]?.id : undefined;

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

  const apply = useCallback(
    (patch: Partial<Progress> & { chapter?: number }) => {
      if (persist) saveEdition(t.slug, patch as Edition);
      else setLocal((p) => ({ ...p, ...patch }));
    },
    [persist, t.slug],
  );

  // Text once shown stays shown: whole-chapter reading raises the kept place, so turning it
  // off later hides nothing.
  useEffect(() => {
    if (!persist || !showAll || !ready || !current) return;
    if (progress.beat < set) saveEdition(t.slug, { beat: set });
  }, [persist, showAll, ready, current, progress.beat, set, t.slug]);

  // A finished book is passed for press once, and stays finished.
  useEffect(() => {
    if (!persist || !finished || !ending || edition?.ended) return;
    const d = new Date();
    const on = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    saveEdition(t.slug, { ended: ending.outcome, endedOn: on });
  }, [persist, finished, ending, edition?.ended, t.slug]);

  // The next chapter is set a paragraph at a time, as the writer finishes each one.
  const settingKey = setting?.started;
  const settingTotal = setting ? seq.length : 0;
  useEffect(() => {
    if (settingKey === undefined || unavailable) return;
    const timers: number[] = [];
    if (sample !== "slow") {
      for (let i = 1; i <= settingTotal; i++) {
        timers.push(
          window.setTimeout(
            () => setSetting((s) => (s && s.started === settingKey ? { ...s, count: i } : s)),
            FIRST_PARAGRAPH + (i - 1) * NEXT_PARAGRAPH,
          ),
        );
      }
    }
    timers.push(
      window.setTimeout(() => setSetting((s) => (s && s.started === settingKey ? { ...s, long: true } : s)), LONG_WAIT),
    );
    return () => timers.forEach(window.clearTimeout);
  }, [settingKey, settingTotal, sample, unavailable]);

  // What a choice changed shows once, beside the choice, then goes to the journal.
  const noteKey = note && !note.leaving ? note.chapter : null;
  useEffect(() => {
    if (noteKey === null) return;
    const out = window.setTimeout(() => setNote((n) => (n ? { ...n, leaving: true } : n)), NOTE_FOR);
    const gone = window.setTimeout(() => setNote(null), NOTE_FOR + 700);
    return () => {
      window.clearTimeout(out);
      window.clearTimeout(gone);
    };
  }, [noteKey]);

  // Bring a new paragraph and what follows it into view; if both cannot fit, the paragraph's
  // top wins, so a new plate is never half above the screen.
  useEffect(() => {
    if (!newest) return;
    const beat = document.getElementById(`beat-${newest}`);
    if (!beat) return;
    const follow = followRef.current;
    const behavior = reduced ? "auto" : "smooth";
    if (beat.offsetHeight + (follow?.offsetHeight ?? 0) + 64 > window.innerHeight) {
      beat.scrollIntoView({ block: "start", behavior });
    } else {
      (follow ?? beat).scrollIntoView({ block: "nearest", behavior });
    }
  }, [newest, reduced]);

  // A returning reader lands at the kept place.
  useEffect(() => {
    if (!ready || landedRef.current) return;
    landedRef.current = true;
    if (sample === "resume" || sample === "elsewhere") {
      keptRef.current?.scrollIntoView({ block: "center" });
      return;
    }
    if (!persist || !current || (progress.made.length === 0 && progress.beat <= 1)) return;
    const last = seq[Math.min(progress.beat, set) - 1];
    if (last) document.getElementById(`beat-${last.id}`)?.scrollIntoView({ block: "center" });
  });

  const advance = useCallback(() => {
    if (!canContinue) return;
    setLive(true);
    apply({ beat: shown + 1 });
  }, [canContinue, apply, shown]);

  function choose(id: string) {
    if (!story || !current) return;
    const made = [...progress.made, id];
    const chosen = compile(story, made).chapters[ci]?.chosen;
    if (!chosen) return;
    setLive(true);
    apply({ made, beat: 1, chapter: made.length + 1 });
    turnRef.current += 1;
    setSetting({ chapter: made.length, count: 0, long: false, started: turnRef.current });
    setNote({ chapter: made.length, text: chosen.changed, leaving: false });
    requestAnimationFrame(() => {
      const told = toldRef.current;
      if (!told) return;
      told.focus({ preventScroll: true });
      told.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
    });
  }

  function newEdition() {
    beginNewEdition(t.slug);
    router.push(`/t/${t.slug}/title-page`);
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

  const places = PLACES[t.world];
  const seenPlaces = new Set<string>();
  const read: Paragraph[] = view
    ? [...view.chapters.slice(0, ci).flatMap((c) => c.paragraphs), ...seq.slice(0, shown)]
    : [];

  function renderBeat(b: Paragraph) {
    const place = b.place ? places[b.place] : undefined;
    const firstHere = b.place && !seenPlaces.has(b.place);
    if (b.place) seenPlaces.add(b.place);
    return (
      <div key={b.id} id={`beat-${b.id}`} className={styles.beat} data-new={newest === b.id || undefined}>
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

  function renderChapter(ch: ChapterView, i: number) {
    const isCurrent = i === ci;
    const paragraphs = isCurrent ? seq.slice(0, Math.min(shown, ch.paragraphs.length)) : ch.paragraphs;
    const epilogue = isCurrent && ending ? seq.slice(ch.paragraphs.length, shown) : [];
    const beingSet = isCurrent && !unavailable && set < seq.length;
    return (
      <section key={ch.number} className={styles.chapter} aria-labelledby={`chapter-${ch.number}`}>
        {i === 0 ? <div className={styles.band} aria-hidden="true" /> : null}
        <div className={styles.headingRow}>
          <h2 className={styles.heading} id={`chapter-${ch.number}`}>
            <span className={styles.chapterNo}>
              Chapter {numberWord(ch.number)}
              {ch.last ? ", the last" : ""}
            </span>{" "}
            <span>{ch.title}</span>
          </h2>
          {beingSet ? (
            <p className={styles.slug} aria-hidden="true">
              Being set
            </p>
          ) : null}
        </div>
        {i === 0 ? <p className={styles.sampleLabel}>Sample prose, synthetic</p> : null}

        <div className={styles.beats} aria-live={isCurrent ? "polite" : undefined} aria-relevant="additions">
          {paragraphs.map((b, j) => (
            <div key={b.id}>
              {renderBeat(b)}
              {i === 0 && j === KEPT_AT - 1 && (sample === "resume" || sample === "elsewhere") ? (
                <p className={styles.kept} ref={keptRef}>
                  {sample === "elsewhere"
                    ? "You last read this on another device. Your place is kept here."
                    : "Your place is kept here."}
                </p>
              ) : null}
            </div>
          ))}
        </div>

        {epilogue.length ? (
          <div className={styles.epilogue}>
            <h2 className={styles.epilogueHeading}>Epilogue</h2>
            <div className={styles.beats} aria-live="polite" aria-relevant="additions">
              {epilogue.map(renderBeat)}
            </div>
          </div>
        ) : null}

        {isCurrent && blank ? (
          <div className={styles.blank} ref={(el) => void (followRef.current = el)}>
            <span className={styles.blankRule} aria-hidden="true" />
            {setting?.long ? (
              <p className={styles.waiting} role="status">
                This chapter is taking longer than usual. Your place is kept, so you can close the book and come
                back to it.
              </p>
            ) : (
              <p className="visually-hidden" role="status">
                The next paragraph is being set.
              </p>
            )}
          </div>
        ) : null}

        {isCurrent && unavailable && shown >= set ? (
          <div className={styles.unavailable} ref={(el) => void (followRef.current = el)}>
            <p className={styles.waiting}>
              This chapter can’t be set right now. Everything you have read stays here, and your place is kept.
            </p>
            <Link href={`/t/${t.slug}/read?state=turn`} className={styles.textControl}>
              Try again
            </Link>
          </div>
        ) : null}

        {isCurrent && canContinue ? (
          <button
            type="button"
            ref={(el) => void (followRef.current = el)}
            className={styles.continue}
            onClick={advance}
          >
            Continue <span className={styles.key}>Space</span>
          </button>
        ) : null}

        {isCurrent && choosing ? (
          <fieldset className={styles.choices} ref={(el) => void (followRef.current = el)}>
            <legend className={styles.choicesLegend}>{fill("What does {first} do?", name)}</legend>
            <ol>
              {ch.choices.map((c, k) => (
                <li key={c.id}>
                  <button type="button" className={styles.choice} onClick={() => choose(c.id)}>
                    <span className={styles.marker} aria-hidden="true">
                      {look.marks.choice === "ledger" ? ROMAN[k] : null}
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

        {ch.chosen ? (
          <div className={styles.toldRow}>
            <p
              className={styles.told}
              ref={i === ci - 1 ? (el) => void (toldRef.current = el) : undefined}
              tabIndex={-1}
            >
              <span className={styles.toldMark} aria-hidden="true" />
              {fill(ch.chosen.told, name)}
            </p>
            {note && note.chapter === i + 1 ? <MarginNote text={fill(note.text, name)} leaving={note.leaving} /> : null}
          </div>
        ) : null}
      </section>
    );
  }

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

      <article className={styles.column} aria-label={t.title}>
        <h1 className="visually-hidden">{t.title}</h1>
        {preview ? (
          <p className={styles.previewNote}>
            {draft
              ? `Draft look “${draft.name}”, from the look editor. Readers see the published look.`
              : "No draft that passes the checks yet. This is the published look."}
          </p>
        ) : null}

        {view ? (
          view.chapters.map(renderChapter)
        ) : (
          <section className={styles.chapter} aria-labelledby="chapter-1">
            <div className={styles.band} aria-hidden="true" />
            <h2 className={styles.heading} id="chapter-1">
              <span className={styles.chapterNo}>Chapter one</span> <span>{t.opening.chapterTitle}</span>
            </h2>
            <p className={styles.sampleLabel}>Sample prose, synthetic</p>
            <p className={`${styles.prose} ${styles.lone}`}>{fill(t.opening.paragraph, name)}</p>
            <p className={styles.waiting}>
              This title has only its first paragraph written. The sample stories are The Lamplighter’s Ledger
              and A Winter Engagement.
            </p>
          </section>
        )}

        {finished && ending && view ? (
          <BoundEdition
            title={t}
            view={view}
            ending={ending}
            name={name}
            number={number}
            look={look}
            endedOn={persist ? edition?.endedOn : undefined}
            onNewEdition={persist ? newEdition : undefined}
          />
        ) : null}

        {view ? (
          <nav className={styles.samples} aria-labelledby="sample-states">
            <p id="sample-states">Other states of this page, as samples:</p>
            <ul>
              {SAMPLE_LINKS.filter((s) => s.state !== "caught" || SAMPLE_PATHS[t.slug]?.caught).map((s) => (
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

      {note ? (
        <p className="visually-hidden" role="status">
          {fill(note.text, name)}
        </p>
      ) : null}

      <Journal
        open={journalOpen}
        onClose={closeJournal}
        title={t}
        view={view}
        chapter={current}
        ended={finished && ending ? ending : null}
        read={read}
        place={(() => {
          const p = read.findLast((b) => b.place)?.place;
          return p ? (places[p]?.name ?? null) : null;
        })()}
        name={name}
        wholeChapter={Boolean(wholeChapter)}
        reduced={reduced}
      />
    </main>
  );
}

/** One plain line of what a choice changed, with the proof caret. Shown once, then gone. */
function MarginNote({ text, leaving }: { text: string; leaving: boolean }) {
  return (
    <p className={styles.note} data-leaving={leaving || undefined} aria-hidden="true">
      <svg className={styles.caret} viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2 13 8 3l6 10" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinejoin="miter" />
      </svg>
      <span>{text}</span>
    </p>
  );
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Passed for press: the finished book, as one copy of one edition. */
function BoundEdition({
  title: t,
  view,
  ending,
  name,
  number,
  look,
  endedOn,
  onNewEdition,
}: {
  title: Title;
  view: StoryView;
  ending: EndingView;
  name: string;
  number?: number;
  look: Look;
  endedOn?: string;
  onNewEdition?: () => void;
}) {
  const chapters = view.chapters.length;
  const made = view.chapters.filter((c) => c.chosen);
  const others = allTitles().filter((x) => x.batch === "tonight" && x.slug !== t.slug);
  const faces =
    look.heading.family === look.body.family ? look.body.family : `${look.heading.family} and ${look.body.family}`;
  const finishedOn = endedOn ? DATE.format(new Date(`${endedOn}T00:00:00Z`)) : null;
  let line = 0;
  const step = () => ({ "--i": line++ }) as CSSProperties;

  return (
    <section className={styles.bound} aria-labelledby="bound-heading">
      <p className={styles.endLine} style={step()}>
        The end.
      </p>

      <div className={styles.boundPage}>
        <span className={styles.boundMark} style={step()}>
          <Mark />
        </span>
        <h2 className={styles.boundTitle} id="bound-heading" style={step()}>
          {t.title}
        </h2>
        <p className={styles.boundOutcome} style={step()}>
          {fill(ending.line, name)}
        </p>
        <p className={styles.boundLength} style={step()}>
          {ending.outcome === "won" ? "Ended well" : "Ended badly"}, in chapter {numberWord(chapters)}.
        </p>

        {made.length ? (
          <>
            <h3 className={styles.boundSub} style={step()}>
              Made by {made.length === 1 ? "one choice" : `${numberWord(made.length)} choices`}
            </h3>
            <ol className={styles.boundChoices}>
              {made.map((c) => (
                <li key={c.number} style={step()}>
                  <span className={styles.boundChapter}>Chapter {numberWord(c.number)}.</span>{" "}
                  {fill(c.chosen!.told, name)}
                </li>
              ))}
            </ol>
          </>
        ) : null}

        <div className={styles.boundColophon} style={step()}>
          <p className={styles.imprint}>
            Edition of One · {formatNumber(number ?? 412)}
          </p>
          <p>
            One copy, printed for {name}. Set in {faces}.{finishedOn ? ` Finished ${finishedOn}.` : ""}
          </p>
        </div>
      </div>

      <div className={styles.after} style={step()}>
        <h2 className={styles.afterHeading}>Tonight’s titles</h2>
        <ul className={styles.afterCovers}>
          {others.map((x) => (
            <li key={x.slug}>
              <Link href={`/t/${x.slug}`} className={styles.afterLink} aria-label={`${x.title}. ${x.hook} Read the back cover.`}>
                <Cover title={x} heading="p" sizes="(max-width: 700px) 42vw, 12rem" />
              </Link>
            </li>
          ))}
        </ul>
        {onNewEdition ? (
          <button type="button" className={styles.textControl} onClick={onNewEdition}>
            Begin a new edition of {t.title}
          </button>
        ) : (
          <Link href={`/t/${t.slug}`} className={styles.textControl}>
            Begin a new edition of {t.title}
          </Link>
        )}
      </div>
    </section>
  );
}
