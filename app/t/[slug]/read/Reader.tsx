"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { bandStyle, Cover } from "@/components/Cover";
import { BoundBook } from "@/components/BoundBook";
import { Mark } from "@/components/Mark";
import { allTitles, formatNumber, WORLDS } from "@/lib/catalogue";
import { canDrawEditionCard } from "@/lib/drawable";
import {
  ARRIVE_KEY,
  beginNewEdition,
  copyKey,
  markOpened,
  ownName,
  readEdition,
  readProgress,
  saveEdition,
  savePlace,
  setNightChoice,
  setTextStep,
  setWholeChapter,
  useEdition,
  useEditions,
  useNightChoice,
  usePlace,
  useTextStep,
  useWholeChapter,
  type Edition,
  type NightChoice,
  type OpenTerms,
} from "@/lib/edition";
import { NIGHT_COOKIE, TEXT_COOKIE, writeComfortCookie, writeStoryCookie } from "@/lib/comfort-cookie";
import { bookCount, sortBooks } from "@/lib/books";
import { coverOf } from "@/lib/titles";
import { keptReadTitle, type After, type ReadTitle } from "@/lib/read-title";
import type { Kit } from "@/lib/kit";
import { groupsOf } from "@/lib/kit-style";
import { motionMs } from "@/lib/kit-vocab";
import { lookData, lookStyle, lookWords, type Look } from "@/lib/look";
import { useCheckedDraft } from "@/lib/looks";
import { nightOf, nightStyle, textStyle, type TextStep } from "@/lib/reading-kit";
import type { SamplePaths } from "@/lib/reading";
import { setLine } from "@/lib/set-line";
import { fill, namedViewpoint, numberWord, type Place } from "@/lib/reading-text";
import { compile, landingOf, opensPart, passageEnds, type ChapterView, type EndingTone, type EndingView, type Paragraph, type SampleStory, type SectionView, type StoryView } from "@/lib/story";
import type { Frontispiece } from "@/src/art/frontispiece";
import { authClient } from "@/src/auth/client";
import type { WhoLine } from "@/src/story/whos-who";
import type { TitleStartPolicy } from "@/src/story/titles";
import { editionAudience, WORLD_CLOSED } from "@/src/publishing/messages";
import { CopySampleLink } from "../CopySampleLink";
import { permittedTerms } from "../edition/terms";
import { beginLiveStory, chooseLive, permittedEditionTerms, readLiveStamp, readLiveStory, readOwnership, readSampleLink, readShare, readStoryKit, readWhosWho, retryLiveChapter, type BeginResult, type LiveReaderStory, type ShareState } from "./actions";
import { InterludeLeaf, statusFor as interludeStatusFor, type InterludePicture, type InterludeWait } from "./InterludeLeaf";
import { MemoryPicture } from "./MemoryPicture";
import { selectInterludeMaterial, shownInterludePlates } from "./interlude-material";
import { Journal, JOURNAL_LEAF, whoIs } from "./Journal";
import { useKeepPlace } from "./keep-place";
import { epigraphOf, legendOf, nameForms, nameRuns, notesOf, partEndWords, peopleMet, platesHere, recapOf, runningHead, sectionRuns, startsScene, type ChapterExtras } from "./kit-marks";
import { ChapterNumber, ChoiceMark, CloseMark, Epigraph, Footnotes, Headpiece, MarginPeople, PartEnd, PartPage, SceneBreak, SectionRun } from "./KitParts";
import { waitingEffectFor } from "./WaitingEffect";
import {
  classifyWaitState,
  passageIsReady,
  waitIdentity,
  waitLatchReducer,
  waitReturnTargetFor,
  type WaitCursor,
  type WaitDestination,
  type WaitIdentityInput,
  type WaitState,
} from "@/lib/waiting-scene-state";
import styles from "./read.module.css";

export type SampleState = "resume" | "elsewhere" | "turn" | "slow" | "offline" | "journey" | EndingTone;

const STATES: SampleState[] = ["resume", "elsewhere", "turn", "slow", "offline", "journey", "hopeful", "bittersweet", "dark"];
const ENDINGS: EndingTone[] = ["hopeful", "bittersweet", "dark"];

const SAMPLE_LINKS: { state: SampleState | null; label: string }[] = [
  { state: null, label: "At your place" },
  { state: "resume", label: "Resumed here" },
  { state: "elsewhere", label: "Resumed on another device" },
  { state: "turn", label: "The next chapter being set" },
  { state: "slow", label: "A long wait" },
  { state: "offline", label: "Next chapter unavailable" },
  { state: "journey", label: "The journey between chapters" },
  { state: "hopeful", label: "A hopeful ending" },
  { state: "bittersweet", label: "A bittersweet ending" },
  { state: "dark", label: "A dark ending" },
];

const KEPT_AT = 5; // the resumed samples stopped after this many paragraphs

// Timing of a chapter being written, after the S1 bench for the chosen writer (Terra, high
// reasoning): first words after a median 50 s, the whole chapter after a median 88 s. The
// next chapter is written ahead while the reader reads, so most readers never meet this; the
// long-wait sentence comes after the slowest first words the bench saw.
const FIRST_PARAGRAPH = 50_000;
const NEXT_PARAGRAPH = 6_000;
const LONG_WAIT = 75_000;
const LIVE_POLL = 2500; // how often a live story is asked for news while a chapter is being set
// The longest an unchanged story goes without being read whole: a read also starts writing that stopped, which no news would tell of.
const LIVE_WHOLE = { waiting: 30_000, settled: 120_000 };
const FRONTISPIECE_POLLS = 8; // how many more times a finished story is read for its frontispiece, at the settled rate (about two minutes)

type StatusRead = {
  /** `timed`: the scheduler's own timer asked, not the page. */
  read: (timed: boolean) => Promise<boolean>;
  canRead: () => boolean;
  cadence: () => number | null;
};

/**
 * The live status reads of one edition, one at a time. Next.js runs one Server Action per client at once, so a read asked while
 * another is out would only queue behind it and pile up while the answer is slow: a request meanwhile runs once, after it. The
 * next read is timed from the end of the last; a failing one is retried after a delay that doubles, up to the settled cadence.
 */
export function createStatusReadScheduler() {
  let current: StatusRead | null = null;
  let inFlight = false;
  let again = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function cancel() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function request(timed = false) {
    cancel();
    if (!current) return;
    if (inFlight) {
      again = true;
      return;
    }
    if (!current.canRead()) return;
    inFlight = true;
    void current.read(timed).then(
      (ok) => settle(ok),
      () => settle(false),
    );
  }

  function settle(ok: boolean) {
    inFlight = false;
    failures = ok ? 0 : failures + 1;
    if (!current) return;
    if (again) {
      again = false;
      request();
      return;
    }
    const cadence = current.cadence();
    if (cadence === null || !current.canRead()) return;
    timer = setTimeout(() => request(true), failures === 0 ? cadence : Math.min(LIVE_POLL * 2 ** (failures - 1), LIVE_POLL * 6));
  }

  return {
    start(read: StatusRead) {
      current = read;
      request();
    },
    refresh: () => request(),
    stop() {
      current = null;
      again = false;
      cancel();
    },
  };
}

export function shouldPollLiveStory(ending: boolean, frontispiecePending: boolean, frontPolls: number) {
  return !ending || (frontispiecePending && frontPolls < FRONTISPIECE_POLLS);
}

const RETIRED_TEXT =
  "This sample’s live story is retired: it can no longer be begun here. An edition begun earlier still reads, from its place.";

const SETTING_TEXT = "The rest of the chapter is being set.";
const OFFER_TEXT = "The choices are being set.";
const NEXT_CHAPTER_TEXT = "The next chapter is being set.";
const PLACE_KEPT_TEXT = "This chapter is still being set. Your place is kept.";
const LONG_WAIT_TEXT = "This chapter is taking longer than usual, but your place is kept. Find it in Your books and choose Continue reading when you come back.";
export const READ_POLL_NOTICE = "The story could not be refreshed just now. It will try again automatically; if you are offline, check your connection. Your place is kept.";
export const READ_MISSING_STORY_NOTICE = "This edition isn’t available.";
const CLOSED_EDITION_TEXT =
  "This edition was begun before the press changed how its stories are made, so it can’t be carried on, but everything written for it stays here to read.";
/** What the page says while the budget holds back the writing: a recoverable pause that the page does not retry, so nothing is asked of the reader but to wait or come back. The server's reason names keys and limits, so the page does not repeat it. */
const paused = (failed: boolean) =>
  `Writing is paused for now. What you have read stays here and your place is kept. ${failed ? "This chapter can be tried again from this page once there is room." : "Writing picks up the next time this story is read, once there is room."}`;

// turnAt: when the current chapter began to be written; -1 for a sample that starts its
// turn on arrival. Undefined once the chapter is wholly set.
type Progress = { made: string[]; beat: number; turnAt?: number; arrivedAt?: number };

const READING_ANSWERS = ["yes", "maybe", "no"] as const;
export type ReadingAnswer = (typeof READING_ANSWERS)[number];
export type AnswerStatus = "saving" | "saved" | "failed" | "unconfirmed";

type ClientReadingMilestone =
  | { storyId: string; kind: "page_seen"; chapter: number; elapsedMs?: number }
  | { storyId: string; kind: "finished"; chapter: 0 }
  | { storyId: string; kind: "feedback"; chapter: 0; answer: ReadingAnswer };

/**
 * What a milestone request came to: `ok` only for a 2xx (an answer is stored), `rejected` for a refusal (a 4xx: nothing was kept), and
 * `unknown` when the request failed in transit or the server failed (a 5xx): the write may or may not have been kept.
 */
export type MilestoneSend = "ok" | "rejected" | "unknown";

export function sendOutcome(status: number): MilestoneSend {
  if (status >= 200 && status < 300) return "ok";
  return status >= 500 ? "unknown" : "rejected";
}

function sendReadingMilestone(input: ClientReadingMilestone): Promise<MilestoneSend> {
  return fetch("/api/reading-milestone", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    keepalive: true,
    credentials: "same-origin",
  }).then(
    (response) => sendOutcome(response.status),
    (): MilestoneSend => "unknown",
  );
}

/**
 * Saves a reader's answer after the ending, one request at a time. A press made while a request is in flight is sent once that
 * request is through, even when it failed, so the server is left with the answer pressed last. `kept` is the answer the server
 * last acknowledged; after an uncertain failure it is forgotten, so the next press is always sent.
 */
export function answerSaver(send: (answer: ReadingAnswer) => Promise<MilestoneSend>, report: (status: AnswerStatus) => void) {
  let wanted: ReadingAnswer | null = null;
  let kept: ReadingAnswer | null = null;
  let presses = 0;
  let sending = false;
  const save = async () => {
    if (sending || wanted === null) return;
    if (wanted === kept) return report("saved");
    sending = true;
    report("saving");
    let outcome: MilestoneSend = "ok";
    while (wanted !== null && wanted !== kept) {
      const answer: ReadingAnswer = wanted;
      const pressedBefore = presses;
      outcome = await send(answer);
      if (outcome === "ok") kept = answer;
      if (outcome === "unknown") kept = null;
      if (outcome !== "ok" && presses === pressedBefore) break;
    }
    sending = false;
    report(wanted === kept ? "saved" : outcome === "unknown" ? "unconfirmed" : "failed");
  };
  return {
    choose(answer: ReadingAnswer) {
      wanted = answer;
      presses += 1;
      return save();
    },
  };
}

export function shouldRecordFinished(endingReceived: boolean, endLineVisible: boolean): boolean {
  return endingReceived && endLineVisible;
}

/** The server's confirmation that `viewer` owns `storyId`, kept with the inputs it answered. */
export type Ownership = { storyId: string; viewer: string; eligible: boolean };
/** The inputs the question depends on, as the page has them now. */
export type AskInputs = { storyId: string | undefined; viewer: string | null; eligible: boolean };

/** A confirmation is kept only while the inputs it answered are still the inputs now; any change leaves it unconfirmed. */
export function keepOwnership(confirmed: Ownership | null, now: AskInputs): Ownership | null {
  const same = confirmed !== null && confirmed.storyId === now.storyId && confirmed.viewer === now.viewer && confirmed.eligible === now.eligible;
  return same ? confirmed : null;
}

/**
 * The story the question may name: only the server's confirmation for these very inputs. Signing in asks nothing by itself, and a
 * confirmation kept for another story, account or eligibility never names a story.
 */
export function askedStory(confirmed: Ownership | null, now: AskInputs): string | undefined {
  return keepOwnership(confirmed, now) !== null && now.eligible ? now.storyId : undefined;
}

/**
 * Whether a Space press turns the page. Only the reading surface answers it (`onSurface` is false on a control, a field, a link
 * or inside a dialog), and a text selection, a modifier, a repeat or a press another handler has taken is left alone, so a focused
 * control's own activation never turns a second passage.
 */
export function spaceContinues(
  e: Pick<KeyboardEvent, "key" | "repeat" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey" | "defaultPrevented">,
  onSurface: boolean,
  selection: string,
): boolean {
  return e.key === " " && onSurface && selection === "" && !e.repeat && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented;
}

/** Whether the live reading edge is still in view before a new passage is appended. */
export function atLiveReadingEdge(edge: Pick<DOMRect, "top" | "bottom">, viewportHeight: number): boolean {
  return edge.bottom > 0 && edge.top < viewportHeight;
}

export function waitBoundaryDelay(state: WaitState, elapsedMs: number): number | null {
  if (state.phase !== "waiting" || state.nextAt === null) return null;
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return Math.max(0, state.nextAt - elapsed);
}

export function waitStageAt(elapsedMs: number): Extract<WaitState, { phase: "waiting" }>["stage"] {
  const state = classifyWaitState({
    closed: false,
    unavailable: false,
    failed: false,
    refused: false,
    budgetHold: false,
    transportOutage: false,
    hasView: true,
    pendingChoice: false,
    pendingPartEnd: false,
    awaitingOffer: false,
    blank: true,
    choicesReady: false,
    endingReady: false,
    elapsedMs,
  });
  return state.phase === "waiting" ? state.stage : "immediate";
}

/** The controls that answer Space themselves: a press that lands on one of them is not the reading surface's. */
export const SPACE_OWNERS =
  "button, a, summary, dialog, [role~=button], [role~=link], [role~=checkbox], [role~=switch], [role~=radio], [role~=tab], [role~=menuitem], [role~=option], [role~=combobox], [role~=slider], [role~=spinbutton], [role~=textbox], [role~=dialog], [role~=alertdialog]";

/**
 * Where focus moves after the render an explicit continuation (Continue, or Space) caused: to the choices' legend when the press
 * revealed them, to the bound edition when it revealed the ending, to the page's anchor when it left the reader waiting, and nowhere
 * while Continue is still there. Focus moves only from the body or from the anchor (`free`: nothing of the reader's own has it), and
 * no render a continuation did not cause moves it.
 */
export function focusMove(
  press: { continued: boolean },
  shows: { free: boolean; ending: boolean; choices: boolean; continues: boolean },
): "ending" | "legend" | "anchor" | null {
  if (!press.continued || !shows.free) return null;
  if (shows.ending) return "ending";
  if (shows.choices) return "legend";
  return shows.continues ? null : "anchor";
}

/**
 * Whether the focus after a choice may move to the told line: only where the press left it (on the pressed choice, on the body, or in
 * the told line already), and never while the journal is open, so a reader who went to the story so far keeps their place.
 */
export function shouldMoveToldFocus(
  active: { tagName: string; contains(node: unknown): boolean } | null,
  pressed: object | null,
  told: { contains(node: unknown): boolean },
  journalOpen: boolean,
): boolean {
  if (journalOpen) return false;
  return active === null || active.tagName === "BODY" || active === pressed || told.contains(active);
}

const ALL = Number.MAX_SAFE_INTEGER;

function observeVisible(target: Element, onVisible: () => void) {
  let stop = () => {};
  const report = () => {
    if (document.visibilityState !== "visible" || !target.isConnected) return;
    stop();
    onVisible();
  };

  if (typeof IntersectionObserver !== "undefined") {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) report();
    });
    const visibility = () => {
      if (document.visibilityState === "visible" && target.isConnected) {
        observer.unobserve(target);
        observer.observe(target);
      }
    };
    document.addEventListener("visibilitychange", visibility);
    observer.observe(target);
    stop = () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
    return () => stop();
  }

  let frame = 0;
  const check = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const bounds = target.getBoundingClientRect();
      if (bounds.bottom > 0 && bounds.right > 0 && bounds.top < window.innerHeight && bounds.left < window.innerWidth) report();
    });
  };
  window.addEventListener("scroll", check, { passive: true });
  window.addEventListener("resize", check);
  document.addEventListener("visibilitychange", check);
  stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", check);
    window.removeEventListener("resize", check);
    document.removeEventListener("visibilitychange", check);
  };
  check();
  return () => stop();
}

// What each sample state shows, fixed so the state reads the same for everyone.
function sampleProgress(state: SampleState | undefined, slug: string, samplePaths: SamplePaths): Progress {
  const paths = samplePaths[slug];
  if (!state || !paths) return { made: [], beat: 0 };
  if (state === "resume" || state === "elsewhere") return { made: [], beat: KEPT_AT };
  if (state === "turn" || state === "slow" || state === "offline") return { made: paths.turn, beat: 0, turnAt: -1 };
  if (state === "journey") return { made: [], beat: 0 };
  return { made: paths[state] ?? [], beat: ALL };
}

/**
 * Writes only if the stored edition is still the one this page rendered: the same number
 * and the same choices. Otherwise another tab has moved on, and this page follows it.
 */
function saveIfCurrent(slug: string, basis: string, patch: Edition) {
  const stored = readEdition(slug);
  const was = readProgress(stored);
  if (`${stored?.number ?? ""}|${was.made.join(">")}` !== basis) return false;
  const made = patch.made ?? was.made;
  const samePath = made.join(">") === was.made.join(">");
  // Never move the place back on the same path (a stale tab's Continue); a new choice starts
  // its chapter afresh. Every write carries the choices and the place, so a record in the old
  // format is migrated whole on its first write.
  const beat = samePath ? Math.max(patch.beat ?? 0, was.beat) : (patch.beat ?? 0);
  saveEdition(slug, { ...patch, made, beat, chapter: made.length + 1 });
  return true;
}

/** Paragraphs the writer has finished by a moment, in the sample's timing. */
function setBy(elapsed: number, total: number) {
  if (elapsed < FIRST_PARAGRAPH) return 0;
  return Math.min(total, Math.floor((elapsed - FIRST_PARAGRAPH) / NEXT_PARAGRAPH) + 1);
}

function noop() {
  return () => {};
}

function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const q = window.matchMedia(query);
      q.addEventListener("change", onChange);
      return () => q.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");
const useDeviceDark = () => useMedia("(prefers-color-scheme: dark)");

/** The reader's comfort as the server read it from their cookies (lib/comfort-cookie.ts), so the first paint is theirs and not the device's. */
type Comfort = { night: NightChoice; step: TextStep };

/**
 * The page's dress as it stands before the reader's own choices are known: the look's variables, the night inks and the
 * kit's attributes. The page follows the device's light until the reader chooses (read.module.css).
 */
const dress = (look: Look | Kit, first?: Comfort) => ({
  style: { ...lookStyle(look), ...nightStyle(look), ...textStyle(look, first?.step ?? "standard") },
  "data-mode": first?.night ?? "auto",
  ...lookData(look),
});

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

/**
 * `title` is null when the title has left the shelf; the page then goes on with what the reader's own edition kept of it.
 * `samples`: a synthetic title under /samples, the only place the demonstration states and sample labels appear.
 */
type Props = {
  slug: string;
  title: ReadTitle | null;
  story: SampleStory | null;
  look: Look | Kit;
  samples?: boolean;
  /** The sample world's place plates and each sample's state paths: sent only by the samples route, so a real reading page carries none. */
  sampleData?: { places: Record<string, Place>; paths: SamplePaths; journey?: SampleJourney };
  /**
   * The reader's comfort, fixed by whoever frames the page (the kit editor's preview), so neither the device's light nor a
   * choice kept in this browser can change what is shown. Only samples take it; a real reading page never does.
   */
  comfort?: Comfort;
  /** The reader's comfort from their cookies, for the first paint only: once the page is in the browser, the browser's own copy is the truth. */
  first?: Comfort;
  after?: After;
  /** What the title takes of the reader's terms (its start policy): a live title begins with only those. */
  policy?: TitleStartPolicy | null;
};

type SampleJourney = {
  view: StoryView & { failed: boolean; closed: boolean; blocked?: string };
  atMs: number;
  waitSinceMs: number | null;
};

const NO_PLACES: Record<string, Place> = {};
const NO_PATHS: SamplePaths = {};
const NO_WAIT_STATE: WaitState = { phase: "none" };

/** The page's still ground, shown only while a first load works out its address. */
export function ReaderShell({ look, first }: { look: Look | Kit; first?: Comfort }) {
  return <main id="main" className={styles.page} {...dress(look, first)} />;
}

export function Reader(props: Props) {
  const params = useSearchParams();
  // An earlier edition kept beside a newer one (?copy=<its number>) is read from its own record.
  const copy = params.get("copy");
  const editionKey = copy && /^\d+$/.test(copy) ? copyKey(props.slug, Number(copy)) : props.slug;
  const stored = useEdition(editionKey);
  const sample = props.samples ? STATES.find((s) => s === params.get("state")) : undefined;
  const preview = Boolean(props.samples) && params.get("preview") === "draft";
  const again = params.get("again") === "1"; // Your books' "Read it again": the finished book, from its first page
  const copied = params.has("copy"); // a copy named in the address, valid or not: the question is not asked of it
  const title = props.title ?? keptReadTitle(props.slug, stored);
  if (!title) return stored === undefined ? <ReaderShell look={props.look} first={props.first} /> : <Gone look={props.look} first={props.first} />;
  return (
    <Book
      key={`${editionKey}-${sample ?? "reading"}-${preview}`}
      {...props}
      title={title}
      editionKey={editionKey}
      sample={sample}
      preview={preview}
      again={again}
      copied={copied}
    />
  );
}

/** A title that is neither on the shelf nor kept in this browser's edition. */
function Gone({ look, first }: { look: Look | Kit; first?: Comfort }) {
  return (
    <main id="main" className={styles.page} {...dress(look, first)}>
      <article className={styles.column}>
        <h1 className={styles.waiting}>This title is no longer on the shelf.</h1>
        <Link href="/" className={styles.textControl}>
          Tonight’s titles
        </Link>
      </article>
    </main>
  );
}

export function UnavailableEdition() {
  return (
    <article className={styles.column} aria-label="Unavailable edition">
      <div className={styles.unavailable}>
        <p className={styles.waiting}>{READ_MISSING_STORY_NOTICE}</p>
        <Link id="unavailable-edition-exit" href="/books" className={styles.textControl}>
          Your books
        </Link>
      </div>
    </article>
  );
}

export function ReaderRecap({
  chapters,
  live,
  returning,
  name,
}: {
  chapters: Pick<StoryView["chapters"][number], "chosen">[];
  live: boolean;
  returning: boolean;
  name: string;
}) {
  const recap = live && returning ? recapOf(chapters).map((line) => fill(line, name)) : [];
  if (!recap.length) return null;

  return (
    <section className={styles.resumeRecap}>
      <h3 className={styles.partEndHead}>The story so far</h3>
      <ul className={styles.partEndRecap}>
        {recap.map((line, index) => (
          <li key={`${index}-${line}`}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

type ReaderRecapAtOpen = { storyId: string; returning: boolean } | null;

/** Saved progress and a chosen chapter count only as they stood on the first read of this story in the page. */
export function captureReaderRecapAtOpen(
  current: ReaderRecapAtOpen,
  storyId: string,
  hasSavedProgress: boolean,
  hasChosenChapter: boolean,
): ReaderRecapAtOpen {
  if (current?.storyId === storyId) return current;
  return { storyId, returning: hasSavedProgress && hasChosenChapter };
}

type RefusedChoiceNote = { storyId: string; chapter: number; afterRead: number; text: string };

export function choiceFailureIsStale(
  refusal: RefusedChoiceNote | null,
  storyId: string,
  read: number,
  chapters: ReadonlyArray<Pick<StoryView["chapters"][number], "number" | "chosen">>,
) {
  return Boolean(
    refusal &&
      refusal.storyId === storyId &&
      read > refusal.afterRead &&
      chapters.some((chapter) => chapter.number > refusal.chapter || (chapter.number === refusal.chapter && chapter.chosen !== null)),
  );
}

function Book({
  title: t,
  story,
  look: published,
  samples = false,
  sampleData,
  sample,
  preview,
  again,
  copied,
  after,
  comfort,
  first,
  policy,
  editionKey: ek,
}: Omit<Props, "title"> & { title: ReadTitle; editionKey: string; sample?: SampleState; preview: boolean; again: boolean; copied: boolean }) {
  const router = useRouter();
  const root = samples ? "/samples" : "/t";
  const samplePaths = sampleData?.paths ?? NO_PATHS;
  const sampleJourney = sample === "journey" ? sampleData?.journey ?? null : null;
  const journeyView = sampleJourney?.view ?? null;
  const editions = useEditions();
  // Once the reader has more than one book, the way out is Your books; before that it is the shelf.
  const manyBooks = !samples && editions ? bookCount(sortBooks(editions)) > 1 : false;
  const draft = useCheckedDraft(t.world ?? "holmes"); // only read for a sample's look preview
  const [storyKit, setStoryKit] = useState<{ storyId: string; kit: Kit } | null>(null); // the kit the story pinned, once read
  const [failedPlates, setFailedPlates] = useState<Set<string>>(() => new Set());
  const edition = useEdition(ek);
  const sessionUser = authClient.useSession().data?.user.id ?? null;
  const storedWhole = useWholeChapter();
  const reduced = useReducedMotion();
  const arriving = useArriving(t.slug);
  const [settled, setSettled] = useState(false);
  const [arrived, setArrived] = useState(false); // the arrival has played out
  const [local, setLocal] = useState<Progress>(() => sampleProgress(sample, t.slug, samplePaths));
  const [localWhole, setLocalWhole] = useState<boolean | null>(null);
  const [localNight, setLocalNight] = useState<NightChoice | null>(null);
  const [localStep, setLocalStep] = useState<TextStep | null>(null);
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalUsed, setJournalUsed] = useState(false); // opened at least once on this page
  const [settingsAsk, setSettingsAsk] = useState(0); // bumped by the reading settings control: the journal opens at its type and lighting
  const [sofarAsk, setSofarAsk] = useState(0); // bumped by Read the story so far: the journal opens at its story-so-far section
  const [live, setLive] = useState(false); // the reader has turned a page here
  const [now, setNow] = useState(0); // the clock a chapter being set is read against
  // Continue pressed past this point, in this chapter of this edition; a reload or another
  // tab's turn simply drops it, and the reader presses Continue again.
  const [asked, setAsked] = useState<{ path: string; from: number; startedAt: number } | null>(null);
  // A live title: the engine's story, read from the server, and what to say while it is being begun.
  // Kept with the story it belongs to, so a new edition's story never shows the last one's pages.
  const [liveRead, setLiveRead] = useState<{ storyId: string; view: LiveReaderStory } | null>(null);
  const [refresh, setRefresh] = useState(0); // bumped to read the live story again at once
  const [liveNote, setLiveNote] = useState<string | null>(null);
  const [answerStatus, setAnswerStatus] = useState<{ storyId: string; status: AnswerStatus } | null>(null);
  const [closedStory, setClosedStory] = useState<string | null>(null); // the story whose world its author has closed
  const [missingStory, setMissingStory] = useState<string | null>(null);
  const [missingRecheck, setMissingRecheck] = useState<string | null>(null);
  const [choicePending, setChoicePending] = useState<string | null>(null);
  const [refusedChoiceNote, setRefusedChoiceNote] = useState<RefusedChoiceNote | null>(null);
  // The live choice just made, told at once: the engine's own answer replaces it (see chooseLiveStory).
  const [picked, setPicked] = useState<{ storyId: string; chapter: number; choiceId: string; told: string; startedAt: number } | null>(null);
  const [readIssue, setReadIssue] = useState<string | null>(null); // a rejected read, cleared by the next response
  const [waitLatch, dispatchWaitLatch] = useReducer(waitLatchReducer, null);
  const [waitCursor, setWaitCursor] = useState<WaitCursor | null>(null);
  const [waitClock, setWaitClock] = useState<{ identity: string; startedAt: number; now: number } | null>(null);
  const [waitReturn, setWaitReturn] = useState<{ destination: WaitDestination; target: string } | null>(null);
  const waitReturnTarget = waitReturn?.target ?? null;
  const [whoRead, setWhoRead] = useState<{ storyId: string; lines: Record<string, WhoLine[]> } | null>(null); // what the world adds to the people met
  const [whoAsk, setWhoAsk] = useState<{ name: string; n: number } | null>(null); // a person asked for, in the prose or on the part-end page
  const beginning = useRef(false);
  const announceAnswerStatus = useCallback((answerStoryId: string, status: AnswerStatus) => {
    setAnswerStatus({ storyId: answerStoryId, status });
  }, []);
  const choosingLive = useRef(false);
  const choiceReconcileAfter = useRef<{ storyId: string; read: number } | null>(null);
  const missingRecheckStarted = useRef<string | null>(null);
  // Only the newest recheck may release the guard.
  const missingRecheckAttempt = useRef(0);
  const readerPage = useRef<HTMLElement | null>(null);
  const moveFocusToUnavailableExit = useRef(false);
  const restoreFocusAfterRecovery = useRef(false);
  const refusedChoice = useRef<{ storyId: string; chapter: number; held: boolean } | null>(null);
  const pendingReading = useRef<
    { storyId: string | null; chapter: number; startedAt: number; attempt: number; confirmed: boolean } | null
  >(null);
  const readingAttempt = useRef(0);
  const seenPages = useRef(new Set<string>());
  const seenFinishes = useRef(new Set<string>());
  const [beginStuck, setBeginStuck] = useState(false); // the begin did not give a story: the page offers Try again
  const [beginAtEdition, setBeginAtEdition] = useState(false); // the refusal is one the reader can change on their edition
  const [beginTry, setBeginTry] = useState(0); // bumped by Try again, to begin once more
  const beginRetryButton = useRef<HTMLButtonElement | null>(null);
  const beginRetryFocus = useRef<"pending" | "anchor" | "button" | null>(null);
  const followRef = useRef<HTMLElement | null>(null); // whatever comes after the newest paragraph
  const atLiveEdge = useRef(false);
  const [presses, setPresses] = useState(0); // the reader's explicit continuations, counted, so the render each one causes is the one decided on
  const [questionSpoken, setQuestionSpoken] = useState(false); // the live region names the choices' question, unless focus has gone to the legend that names it
  const decidedPress = useRef(0); // the last press whose focus was decided
  // Only ever pointed at what is mounted now: a removed element's detach must not clear a
  // newer one's attach.
  const follow = useCallback((el: HTMLElement | null) => {
    if (el) followRef.current = el;
  }, []);
  const engageWaitRef = useRef<() => void>(() => {});
  const autoFollowing = useRef(false);
  const autoFollowTimer = useRef<number | null>(null);
  useEffect(() => {
    const update = () => {
      const edge = followRef.current;
      const atEdge = Boolean(
        edge?.isConnected && atLiveReadingEdge(edge.getBoundingClientRect(), window.innerHeight),
      );
      atLiveEdge.current = atEdge;
      if (!atEdge && !autoFollowing.current) engageWaitRef.current();
    };
    const readerScroll = () => {
      autoFollowing.current = false;
      if (autoFollowTimer.current !== null) window.clearTimeout(autoFollowTimer.current);
      autoFollowTimer.current = null;
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("scrollend", readerScroll);
    window.addEventListener("wheel", readerScroll, { passive: true });
    window.addEventListener("touchstart", readerScroll, { passive: true });
    window.addEventListener("pointerdown", readerScroll);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scrollend", readerScroll);
      window.removeEventListener("wheel", readerScroll);
      window.removeEventListener("touchstart", readerScroll);
      window.removeEventListener("pointerdown", readerScroll);
      readerScroll();
    };
  }, []);
  const toldRef = useRef<HTMLParagraphElement | null>(null);
  const keptRef = useRef<HTMLParagraphElement>(null);
  const boundRef = useRef<HTMLHeadingElement | null>(null);
  const boundEndLineRef = useRef<HTMLParagraphElement | null>(null);
  const [firstProseNode, setFirstProseNode] = useState<HTMLParagraphElement | null>(null);
  const firstProseRef = useCallback((node: HTMLParagraphElement | null) => setFirstProseNode(node), []);
  const openerRef = useRef<HTMLElement | null>(null);
  const journalOpenRef = useRef(false); // read by the delayed focus after a choice, which can run after the journal has opened
  const landedRef = useRef<string | null>(null); // the place the page last landed on

  // Samples and previews never write to the reader's edition, or to the reader's settings.
  const persist = !sample && !preview;
  const isLive = t.live && persist;
  const storyId = isLive ? edition?.storyId : undefined;
  const liveView = liveRead && liveRead.storyId === storyId ? liveRead.view : null;
  const places = sampleData?.places ?? (liveRead && liveRead.storyId === storyId ? liveRead.view.placePlates : NO_PLACES);
  const unavailableEdition = Boolean(storyId && missingStory === storyId);
  const blockedWhy = liveView?.blocked ?? journeyView?.blocked ?? null;
  // The kit the page wears: the editor's draft in a preview; else the kit the story is read in (readStoryKit, which has the director's mood
  // moved on top of it, so the first paint and this agree); else the page's own. The reader's comfort is applied over all of it, as ever.
  const pinned = storyKit && storyKit.storyId === storyId ? storyKit.kit : null;
  const look = preview && draft ? draft : (pinned ?? published);
  // The edition's own waiting page: its pinned interlude, effect and interior; undefined for an edition that pins none, which keeps the page's defaults.
  const pinnedWait = liveView?.experience;
  // Asked once for each story: a story begun before the world's kit changed keeps the kit it began in.
  useEffect(() => {
    if (!storyId) return;
    let stop = false;
    void readStoryKit(storyId)
      .then((kit) => {
        if (!stop && kit) setStoryKit({ storyId, kit });
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [storyId]);
  // The first paint of the next visit is in this story's kit: the server reads which story this is from a cookie (first-kit.ts). An earlier
  // edition kept beside the newer one (?copy=) is not the one the cookie names.
  useEffect(() => {
    if (persist && storyId && ek === t.slug) writeStoryCookie(t.slug, storyId);
  }, [persist, storyId, ek, t.slug]);
  // What the world adds to the people met (the who's who): read once the journal has been opened, then when a chapter has been
  // finished or someone new has been named, never at each poll. It is read through the whole world, so not before it is wanted.
  // The server cuts it to the story's place in the book and to what the viewpoint character knows.
  const whoKey = journalUsed && liveView && !liveView.closed && liveView.chapters.length > 1 ? `${liveView.chapters.length}|${Object.keys(liveView.people).join("|")}` : null;
  useEffect(() => {
    if (!storyId || !whoKey) return;
    let stop = false;
    void readWhosWho(storyId)
      .then((lines) => {
        if (!stop && lines) setWhoRead({ storyId, lines });
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [storyId, whoKey]);
  const world = whoRead && whoRead.storyId === storyId ? whoRead.lines : undefined;
  const ready = edition !== undefined;
  const name = edition?.name ?? t.defaultName;
  // Whom the story is with, for the page to name in a choice: the story's own word, then what the title said.
  const who = namedViewpoint((liveView as { viewpoint?: string | null } | null)?.viewpoint ?? edition?.viewpoint ?? t.viewpoint);
  const number = edition?.number;
  const wholeChapter = persist ? storedWhole : (localWhole ?? storedWhole);
  // The reader's comfort wins over the kit, within the floor: the page's light follows the device until it is chosen.
  const storedNight = useNightChoice();
  const storedStep = useTextStep();
  const deviceDark = useDeviceDark();
  const nightChoice: NightChoice = (samples ? comfort?.night : undefined) ?? (persist ? storedNight : (localNight ?? storedNight)) ?? first?.night ?? "auto";
  const textStep: TextStep = (samples ? comfort?.step : undefined) ?? (persist ? storedStep : (localStep ?? storedStep)) ?? first?.step ?? "standard";
  const night = nightChoice === "night" || (nightChoice === "auto" && deviceDark);
  // The cookie follows the browser's copy (which the library may have just brought from another device), for the next first paint.
  useEffect(() => {
    if (!persist) return;
    if (storedNight !== undefined) writeComfortCookie(NIGHT_COOKIE, storedNight);
    if (storedStep !== undefined) writeComfortCookie(TEXT_COOKIE, storedStep);
  }, [persist, storedNight, storedStep]);
  const g = groupsOf(look);
  const words = lookWords(look);
  const data = lookData(look);
  const closeMark = data["data-close-mark"];
  const choiceMark = data["data-choice-mark"];
  const arriveMs = motionMs(g.motion).arrival;

  // The stored edition is the truth, so another tab's progress is never overwritten.
  const stored = readProgress(edition);
  const hasStoredChoices = stored.made.length > 0;
  // A live story's choices are the engine's; the kept place counts only while it is on the same choices.
  const liveMade = useMemo(() => liveView?.chapters.flatMap((c) => (c.chosen ? [c.chosen.id] : [])) ?? [], [liveView]);
  const sameMade = stored.made.join(">") === liveMade.join(">");
  const journeyProgress: Progress | null = journeyView
    ? {
        made: journeyView.chapters.flatMap((chapter) => (chapter.chosen ? [chapter.chosen.id] : [])),
        beat: journeyView.chapters.at(-1)?.complete ? ALL : 0,
      }
    : null;
  const progress: Progress = isLive
    ? { made: liveMade, beat: sameMade ? stored.beat : 0, arrivedAt: edition?.arrivedAt }
    : journeyProgress ?? (persist ? { ...stored, turnAt: edition?.turnAt, arrivedAt: edition?.arrivedAt } : local);
  // The edition and choice path this page is showing; writes and requests are made against it.
  const madeKey = progress.made.join(">");
  const basis = `${number ?? ""}|${madeKey}`;
  const sampleView = useMemo(() => (story && !isLive ? compile(story, madeKey ? madeKey.split(">") : []) : null), [story, isLive, madeKey]);
  const view: StoryView | null = isLive ? liveView : (journeyView ?? sampleView);
  const ci = view ? view.chapters.length - 1 : 0;
  const current = view?.chapters[ci] ?? null;
  const ending = current?.last ? (view?.ending ?? null) : null;
  const seq: Paragraph[] = current ? [...current.paragraphs, ...(ending?.epilogue ?? [])] : [];
  // A story begun under the old rules is read as far as it was written, and goes no further.
  const closed = Boolean((isLive && (liveView?.closed || closedStory === storyId)) || journeyView?.closed);
  const unavailable = sample === "offline" || Boolean((isLive && liveView?.failed) || journeyView?.failed) || closed;
  // The reader has chosen and the chapter that follows is not written into the book yet (an act planned late): the last
  // chapter is read, whatever this device had kept, and what comes next is a ruled blank and one sentence.
  const pickedHere = picked && picked.storyId === storyId && picked.chapter === current?.number ? picked : null;
  const pending = Boolean((isLive || journeyView) && current && (current.chosen || pickedHere) && !current.last && !closed && !unavailable);
  const turnAt = progress.turnAt;
  // How much of the current chapter is set: everything once its turn is over; in the sample,
  // what the writer would have finished by now. A real engine sends what it has written.
  const set =
    turnAt === undefined
      ? seq.length
      : turnAt < 0 || !now || unavailable || sample === "slow"
        ? 0
        : setBy(now - turnAt, seq.length);
  // A closed edition will never be written further, so all it holds counts as set.
  const allSet = set >= seq.length && (closed || (current?.complete ?? true));
  const showAll = Boolean(wholeChapter || reduced || preview || pending);
  // A reveal is a passage, not a paragraph: real chapters run to a hundred paragraphs, many a
  // line of dialogue, so a quick exchange arrives together. `beat` counts paragraphs asked for.
  const ends = passageEnds(seq, set, current?.paragraphs.length ?? 0, allSet);
  // What is revealed is kept (beat); what the reader has asked for is the next whole passage
  // after a point. A new chapter asks for its first passage. The answer is the first passage
  // to close after that point, never a single paragraph of one still being written.
  const revealed = Math.min(progress.beat, set);
  const askedFrom = asked && asked.path === basis ? asked.from : null;
  const askedAfter = askedFrom ?? (progress.beat === 0 ? 0 : null);
  const answer = askedAfter === null ? undefined : ends.find((e) => e > askedAfter);
  const shown = showAll ? set : Math.max(revealed, answer ?? 0);
  const waiting = !showAll && askedAfter !== null && answer === undefined && revealed <= askedAfter;
  const blank = !unavailable && !allSet && (showAll || waiting);
  const passageStart = showAll ? Math.max(0, shown - 1) : (ends.filter((e) => e < shown).at(-1) ?? 0);
  // Continue asks for the next passage even before it is set; the reader then waits at a blank.
  const canContinue =
    Boolean(current) && !showAll && !waiting && (shown < (ends.at(-1) ?? 0) || (!allSet && !unavailable));
  const chapterRead = Boolean(current) && allSet && shown >= seq.length;
  const finished = Boolean(ending) && chapterRead;
  // The choices are offered only once the engine has made the offer: a written chapter can wait for it.
  const choosing = chapterRead && current !== null && !current.last && !current.chosen && !closed && current.choices.length > 0 && !pickedHere;
  const offerPending = current !== null && !current.last && !current.chosen && !closed && !choosing && !pickedHere;
  const waitingEnabled =
    (isLive && ready && Boolean(edition?.set) && Boolean(edition?.beginKey || storyId) && !t.retired && !beginStuck) ||
    sample === "turn" ||
    sample === "slow" ||
    sample === "journey";
  // A live chapter read to its end whose choices the engine has not offered yet: the page holds a ruled blank where they will be set.
  const awaitingOffer = (isLive || Boolean(journeyView)) && offerPending && chapterRead && !unavailable;
  const partEndPending = Boolean(current?.endsPart || view?.actBreak);
  const previousChoice = view?.chapters.slice(0, ci).findLast((chapter) => chapter.chosen);
  const waitingForFollowingChapter = Boolean(
    previousChoice?.chosen &&
      current &&
      current.number > previousChoice.number &&
      (awaitingOffer ||
        choosing ||
        finished ||
        (blank && askedFrom === null)),
  );
  const firstOpenPending = Boolean(
    current?.number === 1 &&
      progress.made.length === 0 &&
      askedFrom === null &&
      (blank || awaitingOffer || choosing || finished),
  );
  const waitIdentityInput: WaitIdentityInput | null = !waitingEnabled
    ? null
    : !current
      ? { editionKey: ek, kind: "first", beginKey: edition?.beginKey ?? storyId ?? "begin-pending" }
      : pending
        ? {
            editionKey: ek,
            kind: "choice",
            acceptedChapter: pickedHere?.chapter ?? current.number,
            choiceId: pickedHere?.choiceId ?? current.chosen?.id ?? "",
          }
        : firstOpenPending
          ? { editionKey: ek, kind: "first", beginKey: edition?.beginKey ?? storyId ?? "first-chapter" }
        : askedFrom !== null
          ? { editionKey: ek, kind: "passage", chapter: current.number, after: askedFrom }
          : waitingForFollowingChapter && previousChoice?.chosen
            ? {
                editionKey: ek,
                kind: "choice",
                acceptedChapter: previousChoice.number,
                choiceId: previousChoice.chosen.id,
              }
            : awaitingOffer && current.number === 1
              ? { editionKey: ek, kind: "first", beginKey: edition?.beginKey ?? storyId ?? "first-chapter" }
            : blank
              ? { editionKey: ek, kind: "passage", chapter: current.number, after: progress.beat }
              : null;
  const classifiedWaitIdentity = waitIdentityInput ? waitIdentity(waitIdentityInput) : null;
  const activeWaitIdentity = classifiedWaitIdentity ?? waitLatch?.identity ?? null;
  const waitKind = waitIdentityInput?.kind;
  const acceptedChapterForWait = waitIdentityInput?.kind === "choice" ? waitIdentityInput.acceptedChapter : null;
  const passageChapterForWait = waitIdentityInput?.kind === "passage" ? waitIdentityInput.chapter : null;
  const waitTargetChapter =
    waitKind === "first"
      ? 1
      : waitKind === "choice"
        ? (acceptedChapterForWait ?? current?.number ?? 1) + 1
        : (passageChapterForWait ?? current?.number ?? 1);
  // Where the reader had got to: an unsaved sample can show less than it has already asked past.
  const readTo = Math.max(shown, askedFrom ?? 0);
  const firstUnreadId = waitKind === "passage" ? seq[readTo]?.id : undefined;
  const sampleWaitElapsed =
    sampleJourney?.waitSinceMs === null || sampleJourney?.waitSinceMs === undefined
      ? 0
      : Math.max(0, sampleJourney.atMs - sampleJourney.waitSinceMs);
  const knownWaitStart =
    sample === "journey"
      ? undefined
      : pickedHere?.startedAt ??
        (waitIdentityInput?.kind === "first" || waitIdentityInput?.kind === "choice"
          ? progress.arrivedAt
          : waitIdentityInput?.kind === "passage"
            ? (asked?.path === basis ? asked.startedAt : sample && turnAt !== undefined && turnAt >= 0 ? turnAt : undefined)
            : undefined);
  const waitClockForIdentity = waitClock?.identity === activeWaitIdentity ? waitClock : null;
  const waitStartedAt = waitClockForIdentity?.startedAt ?? knownWaitStart ?? 0;
  const waitElapsedMs =
    sample === "journey"
      ? sampleWaitElapsed
      : activeWaitIdentity
        ? Math.max(0, (waitClockForIdentity?.now ?? waitStartedAt) - waitStartedAt)
        : 0;
  const choiceRefused = Boolean(isLive && refusedChoiceNote?.storyId === storyId);
  const classifiedWaitState = useMemo(
    () =>
      classifyWaitState({
        closed,
        unavailable: unavailableEdition || sample === "offline",
        failed: Boolean(liveView?.failed || journeyView?.failed),
        refused: choiceRefused,
        budgetHold: Boolean(blockedWhy),
        transportOutage: sample === "offline" || Boolean(isLive && readIssue === storyId),
        hasView: Boolean(current),
        pendingChoice: pending,
        pendingPartEnd: pending && partEndPending,
        awaitingOffer,
        blank,
        choicesReady: choosing,
        endingReady: finished,
        elapsedMs: waitElapsedMs,
      }),
    [
      closed,
      unavailableEdition,
      sample,
      liveView?.failed,
      journeyView?.failed,
      isLive,
      storyId,
      choiceRefused,
      blockedWhy,
      readIssue,
      current,
      pending,
      partEndPending,
      awaitingOffer,
      blank,
      choosing,
      finished,
      waitElapsedMs,
    ],
  );
  const waitState: WaitState = waitingEnabled ? classifiedWaitState : NO_WAIT_STATE;
  const waitLatchMatches = Boolean(activeWaitIdentity && waitLatch?.identity === activeWaitIdentity);
  const passageReady = waitLatchMatches && passageIsReady(waitCursor, current?.number, ends);
  const waitResponseReady = classifiedWaitState.phase === "ready" || passageReady;
  const latchedReady = waitLatchMatches && (waitLatch?.ready || waitResponseReady);
  const visibleWait: InterludeWait | null =
    waitState.phase === "stopped"
      ? null
      : latchedReady
        ? {
            phase: "ready",
            destination: classifiedWaitState.phase === "ready" ? classifiedWaitState.destination : "passage",
          }
        : waitState.phase === "waiting"
          ? waitState
          : waitState.phase === "ready" && waitLatchMatches
            ? waitState
            : null;
  const waitStageReached = waitStageAt(waitElapsedMs);
  const readyPassage = visibleWait?.phase === "ready" && visibleWait.destination === "passage";
  const canContinueInFlow = canContinue && !readyPassage;
  function engageWait() {
    if (waitState.phase !== "waiting" || !activeWaitIdentity || !waitKind) return;
    if (waitLatch?.identity === activeWaitIdentity && waitCursor) return;
    const cursor: WaitCursor = {
      chapter: current?.number ?? 1,
      shown: readTo,
      targetChapter: waitTargetChapter,
    };
    const firstUnreadTarget = firstUnreadId ? `beat-${firstUnreadId}` : `chapter-${waitTargetChapter}`;
    setWaitCursor(cursor);
    dispatchWaitLatch({
      type: "engage",
      identity: activeWaitIdentity,
      firstUnreadTarget,
    });
  }
  useEffect(() => {
    engageWaitRef.current = engageWait;
  });
  useEffect(() => {
    if (sample === "journey" || !activeWaitIdentity) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setWaitClock((was) =>
        was?.identity === activeWaitIdentity
          ? was
          : { identity: activeWaitIdentity, startedAt: knownWaitStart ?? now - sampleWaitElapsed, now },
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sample, activeWaitIdentity, knownWaitStart, sampleWaitElapsed]);
  useEffect(() => {
    if (sample === "journey" || !activeWaitIdentity || waitState.phase !== "waiting") return;
    const update = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      setWaitClock((was) => (was?.identity === activeWaitIdentity ? { ...was, now } : was));
    };
    document.addEventListener("visibilitychange", update);
    const startedAt = waitClockForIdentity?.startedAt ?? knownWaitStart ?? Date.now() - sampleWaitElapsed;
    const elapsedMs = Date.now() - startedAt;
    const delay = waitBoundaryDelay(waitState, elapsedMs);
    const timer = delay === null ? null : window.setTimeout(update, delay);
    return () => {
      document.removeEventListener("visibilitychange", update);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [sample, activeWaitIdentity, waitState, waitClockForIdentity, knownWaitStart, sampleWaitElapsed]);
  useEffect(() => {
    if (!waitLatchMatches || !activeWaitIdentity || !waitResponseReady) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) dispatchWaitLatch({ type: "response", identity: activeWaitIdentity, ready: true });
    });
    return () => {
      cancelled = true;
    };
  }, [waitLatchMatches, activeWaitIdentity, waitResponseReady]);
  const question = isLive ? (who ? fill("What does {first} do?", who) : "What happens next?") : fill("What does {first} do?", name);
  const legend = legendOf(g.choices.legend, question, who ? fill("{first}", who) : isLive ? null : fill("{first}", name));
  // The passage that has just appeared, by the reader's Continue or by the writer.
  const fresh = current && (live || turnAt !== undefined) && shown > 0 ? seq.slice(passageStart, shown) : [];
  const newest = fresh[0]?.id;
  const readingEligible = isLive && !again && ek === t.slug;
  const eligibleToAsk = readingEligible && !samples && !copied && finished;
  // Whether the server confirms that the signed-in viewer owns this story, kept only for the inputs it answered: the browser's copy of
  // the edition proves nothing about whose it is. A change of story, account or eligibility drops it until the server answers again.
  const [owned, setOwned] = useState<Ownership | null>(null);
  const stillConfirmed = keepOwnership(owned, { storyId, viewer: sessionUser, eligible: eligibleToAsk });
  if (stillConfirmed !== owned) setOwned(stillConfirmed);
  useEffect(() => {
    if (!eligibleToAsk || !storyId || !sessionUser) return;
    let stop = false;
    void readOwnership(storyId)
      .then((answer) => {
        if (!stop && answer) setOwned({ storyId, viewer: answer.viewer, eligible: true });
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [eligibleToAsk, storyId, sessionUser]);
  const measuredStoryId = readingEligible ? storyId : undefined;
  const pageChapter = current?.number;
  const firstProseIndex =
    current?.paragraphs.findIndex(
      (paragraph) =>
        (paragraph.kind ?? "prose") === "prose" &&
        (current.sections?.[paragraph.section ?? 0]?.form ?? "prose") === "prose" &&
        paragraph.text.trim().length > 0,
    ) ?? -1;
  const firstProseId = firstProseIndex >= 0 ? current?.paragraphs[firstProseIndex]?.id : undefined;
  const hasOpeningEpigraph = Boolean(
    current && g.openings.epigraph !== "none" && epigraphOf(current as ChapterView & ChapterExtras),
  );
  const firstProseIsFirstPassage = firstProseIndex === 0 && !hasOpeningEpigraph;
  const pageSeenKey =
    measuredStoryId && pageChapter !== undefined && firstProseId && firstProseIndex < shown ? `${measuredStoryId}:${pageChapter}` : null;

  // Where the reader last was in this story, kept beside the edition (and, signed in, with the account): the paragraph
  // they had in view, as it was kept on this device or another.
  const kept = usePlace(ek);
  const keptAt = kept && storyId && kept.storyId === storyId ? kept.at : undefined;
  const [recapAtOpen, setRecapAtOpen] = useState<ReaderRecapAtOpen>(null);
  if (storyId && liveView && kept !== undefined && recapAtOpen?.storyId !== storyId) {
    setRecapAtOpen(
      captureReaderRecapAtOpen(
        recapAtOpen,
        storyId,
        keptAt !== undefined || hasStoredChoices,
        liveView.chapters.some((chapter) => chapter.chosen !== null),
      ),
    );
  }
  const given = seq.slice(0, shown);
  const movedRef = useKeepPlace(
    given.map((p) => p.id),
    keptAt,
    (id) => {
      if (persist && storyId) savePlace(ek, storyId, id);
    },
  );

  useEffect(() => {
    if (persist && edition?.name && edition.set) markOpened(ek);
  }, [persist, edition?.name, edition?.set, ek]);

  useEffect(() => {
    const hide = () => {
      if (document.visibilityState !== "visible") {
        readingAttempt.current += 1;
        pendingReading.current = null;
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      readingAttempt.current += 1;
      pendingReading.current = null;
    };
  }, []);

  useEffect(() => {
    const pending = pendingReading.current;
    if (
      !readingEligible ||
      (pending &&
        ((pending.storyId !== null && pending.storyId !== storyId) ||
          (pageChapter !== undefined && pageChapter > pending.chapter)))
    ) {
      pendingReading.current = null;
    }
  }, [readingEligible, storyId, pageChapter]);

  useEffect(() => {
    if (!pageSeenKey || !measuredStoryId || pageChapter === undefined || !firstProseId || seenPages.current.has(pageSeenKey)) return;
    const target = firstProseNode;
    if (!target?.isConnected) return;

    return observeVisible(target, () => {
      if (document.visibilityState !== "visible" || seenPages.current.has(pageSeenKey)) return;
      seenPages.current.add(pageSeenKey);
      const pending = pendingReading.current;
      let elapsedMs: number | undefined;
      if (
        firstProseIsFirstPassage &&
        pending?.storyId === measuredStoryId &&
        pending.chapter === pageChapter &&
        pending.confirmed &&
        pending.attempt === readingAttempt.current
      ) {
        const elapsed = Math.round(performance.now() - pending.startedAt);
        if (elapsed >= 0 && elapsed <= 600_000) elapsedMs = elapsed;
      }
      if (
        pending?.chapter === pageChapter &&
        (pending.storyId === null || pending.storyId === measuredStoryId)
      ) {
        pendingReading.current = null;
      }
      sendReadingMilestone({
        storyId: measuredStoryId,
        kind: "page_seen",
        chapter: pageChapter,
        ...(elapsedMs === undefined ? {} : { elapsedMs }),
      });
    });
  }, [pageSeenKey, measuredStoryId, pageChapter, firstProseId, firstProseNode, firstProseIsFirstPassage]);

  // Watched again when the missing-story screen goes: that screen unmounts the bound page, and the page that returns has a new end line.
  useEffect(() => {
    if (unavailableEdition || !measuredStoryId || !finished || !ending || seenFinishes.current.has(measuredStoryId)) return;
    const target = boundEndLineRef.current;
    if (!target) return;

    return observeVisible(target, () => {
      if (
        seenFinishes.current.has(measuredStoryId) ||
        !shouldRecordFinished(Boolean(ending), target.isConnected && document.visibilityState === "visible")
      ) {
        return;
      }
      seenFinishes.current.add(measuredStoryId);
      sendReadingMilestone({ storyId: measuredStoryId, kind: "finished", chapter: 0 });
    });
  }, [unavailableEdition, measuredStoryId, finished, ending]);

  // A live title begins its story once the edition is set, on a plan made ahead; while none is ready, it asks again.
  // The edition carries one begin key, so two tabs, a reload or a retry all reach the same story.
  const beginKey = isLive ? edition?.beginKey : undefined;
  useEffect(() => {
    if (!isLive || t.retired || !ready || !edition?.set || storyId) return;
    if (!beginKey) {
      saveEdition(ek, { beginKey: crypto.randomUUID() });
      return;
    }
    if (beginning.current) return;
    beginning.current = true;
    let gone = false;
    const waitIdentity = JSON.stringify([ek, "first", beginKey]);
    const waitStartedAt = Date.now();
    setWaitClock({ identity: waitIdentity, startedAt: waitStartedAt, now: waitStartedAt });
    const timingAttempt = ++readingAttempt.current;
    const startedAt = performance.now();
    if (readingEligible && document.visibilityState === "visible") {
      pendingReading.current = { storyId: null, chapter: 1, startedAt, attempt: timingAttempt, confirmed: false };
    }
    // The terms the title takes of the reader's choices (permittedTerms, from its start policy); a term it does not take is left out.
    const sent: OpenTerms = policy ? permittedTerms(policy, edition) : {};
    const terms = {
      slug: t.slug,
      beginKey,
      tone: sent.tone,
      canon: sent.canon ?? undefined,
      narration: sent.narration ?? undefined,
      protagonistPronouns: sent.protagonistPronouns ?? undefined,
      protagonistAbout: sent.protagonistAbout ?? undefined,
      printedFor: edition.name,
    };
    const attempt = async () => {
      const result: BeginResult = await beginLiveStory(terms, readingEligible).catch(() => ({ error: "The story could not be begun. Try again in a moment." }));
      if (gone) return;
      // The answer belongs to this edition only: if the reader began a new one meanwhile, it is dropped.
      if (readEdition(ek)?.beginKey !== beginKey) return;
      if (beginRetryFocus.current === "pending") {
        beginRetryFocus.current = "storyId" in result ? "anchor" : "button";
      }
      if ("storyId" in result) {
        if (
          readingEligible &&
          document.visibilityState === "visible" &&
          readingAttempt.current === timingAttempt &&
          pendingReading.current?.attempt === timingAttempt
        ) {
          pendingReading.current = { storyId: result.storyId, chapter: 1, startedAt, attempt: timingAttempt, confirmed: true };
        }
        saveEdition(ek, { storyId: result.storyId, made: [], beat: 0, chapter: 1 });
        setLiveNote(null);
        setBeginStuck(false);
        setBeginAtEdition(false);
      } else {
        if (pendingReading.current?.attempt === timingAttempt) pendingReading.current = null;
        // Not retried by itself: the reader asks again with Try again, so a press that stays busy is not asked for every few seconds.
        setLiveNote(
          "busy" in result
            ? "The story could not start just now. Your edition is still set; try again in a moment."
            : result.error,
        );
        setBeginStuck(true);
        setBeginAtEdition("edition" in result);
      }
    };
    void attempt();
    return () => {
      gone = true;
      beginning.current = false;
    };
  }, [isLive, ready, edition, storyId, beginKey, t.slug, ek, policy, t.retired, beginTry, readingEligible]);

  useLayoutEffect(() => {
    const target = beginRetryFocus.current;
    if (target === null || target === "pending") return;
    if (document.activeElement !== document.body) {
      beginRetryFocus.current = null;
      return;
    }
    const element = target === "anchor" ? document.getElementById("reading-anchor") : beginRetryButton.current;
    if (!element) return;
    beginRetryFocus.current = null;
    element.focus({ preventScroll: true });
  }, [beginStuck, journalOpen, liveView, storyId]);

  // A live story is read often while a chapter is being set, and now and then once it is settled, so a choice made
  // in another tab shows here too. A change in the stored choices (another tab) reads it again at once.
  const liveCurrent = liveView?.chapters.at(-1);
  const liveSettled = Boolean(liveView && (liveView.closed || (liveCurrent?.complete && (liveView.ending || liveCurrent.choices.length || liveCurrent.chosen))));
  const storedMade = stored.made.join(">");
  // A poll that brings the story already held leaves the page alone.
  const heldLive = useRef("");
  // Each read is numbered when asked; one that comes back after a later one was applied is stale.
  const reads = useRef({ asked: 0, applied: 0 });
  const [statusReads] = useState(createStatusReadScheduler);
  const frontPolls = useRef(0);
  // The story's mark when it was last read whole, and when that was.
  const wholeRead = useRef({ storyId: "", stamp: "", at: 0 });
  const holdLive = useCallback((id: string, next: LiveReaderStory) => {
    const json = JSON.stringify({ id, next });
    if (json === heldLive.current) return;
    heldLive.current = json;
    setLiveRead({ storyId: id, view: next });
  }, []);
  const clearRefusedChoiceNote = useCallback((
    read: number,
    chapters?: ReadonlyArray<Pick<StoryView["chapters"][number], "number" | "chosen">>,
  ) => {
    const refusal = refusedChoiceNote;
    if (!refusal) return;
    if (refusal.storyId !== storyId) {
      setRefusedChoiceNote(null);
      setLiveNote((current) => (current === refusal.text ? null : current));
      return;
    }
    if (read <= refusal.afterRead || (chapters !== undefined && !choiceFailureIsStale(refusal, storyId, read, chapters))) return;
    setRefusedChoiceNote(null);
    setLiveNote((current) => (current === refusal.text ? null : current));
  }, [storyId, refusedChoiceNote]);
  useEffect(() => {
    // An ended story is read no more, but for a while while its frontispiece is on its way (about two minutes).
    const missing = missingStory === storyId;
    const recheckingMissing = missing && missingRecheck === storyId;
    const stillPolling = () => shouldPollLiveStory(Boolean(liveView?.ending), Boolean(liveView?.frontispiecePending), frontPolls.current);
    if (!storyId || (missing && !recheckingMissing) || (!recheckingMissing && !stillPolling())) {
      return;
    }
    let stop = false;
    const tick = async (timed: boolean): Promise<boolean> => {
      if (document.hidden && !recheckingMissing) return true;
      const turn = ++reads.current.asked;
      const attempt = recheckingMissing ? ++missingRecheckAttempt.current : 0;
      if (liveView?.ending) frontPolls.current += 1;
      try {
        if (document.hidden) return true;
        // A timed read asks for the mark first, and reads the story only if it moved. Not while a choice or a picture is awaited: the mark does not tell of those.
        const asks = timed && !liveView?.ending && !liveView?.headpiecePending && !choiceReconcileAfter.current && !refusedChoiceNote;
        const stamp = asks ? await readLiveStamp(storyId) : null;
        const whole = wholeRead.current;
        if (stamp && whole.storyId === storyId && whole.stamp === stamp && Date.now() - whole.at < (liveSettled ? LIVE_WHOLE.settled : LIVE_WHOLE.waiting)) {
          if (stop || turn < reads.current.applied) return true;
          reads.current.applied = turn;
          setReadIssue((current) => (current === storyId ? null : current));
          return true;
        }
        const next = await readLiveStory(storyId);
        if (stop || turn < reads.current.applied) return true;
        reads.current.applied = turn;
        wholeRead.current = { storyId, stamp: stamp ?? "", at: Date.now() };
        setReadIssue((current) => (current === storyId ? null : current));
        if (choiceReconcileAfter.current?.storyId === storyId && turn > choiceReconcileAfter.current.read) {
          choiceReconcileAfter.current = null;
          setChoicePending((pending) => (pending === storyId ? null : pending));
        }
        if (!next) {
          clearRefusedChoiceNote(turn);
          pendingReading.current = null;
          const active = document.activeElement;
          if (active instanceof HTMLElement && readerPage.current?.contains(active)) {
            moveFocusToUnavailableExit.current = true;
          }
          setMissingStory(storyId);
          return true;
        }
        if (missing && document.activeElement?.id === "unavailable-edition-exit") restoreFocusAfterRecovery.current = true;
        setMissingStory(null);
        // Only a story has chapters; the other answer says its world is closed.
        if (!("chapters" in next)) {
          clearRefusedChoiceNote(turn);
          pendingReading.current = null;
          setChoicePending((pending) => (pending === storyId ? null : pending));
          setClosedStory(storyId);
          return true;
        }
        if (next.failed) pendingReading.current = null;
        clearRefusedChoiceNote(turn, next.chapters);
        setClosedStory(null);
        holdLive(storyId, next);
        return true;
      } catch {
        if (!stop && turn >= reads.current.applied) {
          pendingReading.current = null;
          setReadIssue(storyId);
        }
        return false;
      } finally {
        if (recheckingMissing && attempt === missingRecheckAttempt.current) {
          if (missingRecheckStarted.current === storyId) missingRecheckStarted.current = null;
          setMissingRecheck((current) => (current === storyId ? null : current));
        }
      }
    };
    statusReads.start({
      read: tick,
      canRead: () => recheckingMissing || (!document.hidden && stillPolling()),
      cadence: () => (missing ? null : liveSettled ? LIVE_POLL * 6 : LIVE_POLL),
    });
    // A hidden tab reads nothing; coming back reads at once, or as soon as the read in flight has answered.
    const back = () => statusReads.refresh();
    if (!missing) document.addEventListener("visibilitychange", back);
    return () => {
      stop = true;
      statusReads.stop();
      if (!missing) document.removeEventListener("visibilitychange", back);
    };
  }, [storyId, missingStory, missingRecheck, liveSettled, liveView?.ending, liveView?.frontispiecePending, liveView?.headpiecePending, storedMade, refresh, holdLive, refusedChoiceNote, clearRefusedChoiceNote, statusReads]);

  useLayoutEffect(() => {
    if (unavailableEdition) {
      if (!moveFocusToUnavailableExit.current) return;
      moveFocusToUnavailableExit.current = false;
      document.getElementById("unavailable-edition-exit")?.focus({ preventScroll: true });
    } else if (restoreFocusAfterRecovery.current) {
      // The exit link held focus and has left the page with the recovery: focus goes back into the reader, not to the body.
      restoreFocusAfterRecovery.current = false;
      if (!document.activeElement || document.activeElement === document.body) {
        (document.getElementById("reading-anchor") ?? document.getElementById("continue"))?.focus({ preventScroll: true });
      }
    }
  }, [unavailableEdition]);

  // A pending choice disables the choices, which takes focus from the button that had it. A refused choice returns focus once its
  // reconciling read has cleared that: to the choices (or the page's anchor if they have gone), but only if they held focus when the
  // choice was made, the reader is still on that chapter of that story, and focus has fallen to the body. The record is used once.
  useLayoutEffect(() => {
    const refused = refusedChoice.current;
    if (!refused) return;
    if (refused.storyId !== storyId) {
      refusedChoice.current = null;
      return;
    }
    if (choicePending) return;
    refusedChoice.current = null;
    if (!refused.held || refused.chapter !== current?.number || document.activeElement !== document.body) return;
    (document.getElementById("reading-choices") ?? document.getElementById("reading-anchor"))?.focus({ preventScroll: true });
  }, [choicePending, storyId, current?.number]);

  // The route's title is "Reading"; while the edition is missing the tab says so, and the route's title returns with the edition,
  // unless another title has been set since.
  useEffect(() => {
    if (!unavailableEdition) return;
    const was = document.title;
    const missingTitle = "Unavailable edition · ifstori";
    document.title = missingTitle;
    return () => {
      if (document.title === missingTitle) document.title = was;
    };
  }, [unavailableEdition]);

  // A missing story stops regular polling. Give it one fresh read when the reader returns online and to this tab.
  useEffect(() => {
    if (!storyId || missingStory !== storyId) return;
    const recheck = () => {
      if (
        document.visibilityState !== "visible" ||
        !navigator.onLine ||
        missingRecheckStarted.current === storyId
      ) {
        return;
      }
      missingRecheckStarted.current = storyId;
      setMissingRecheck(storyId);
    };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("online", recheck);
    return () => {
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("online", recheck);
    };
  }, [storyId, missingStory]);

  // The kept place follows the engine: when the engine is ahead of the stored choices, they are brought up to it.
  // When the store is ahead (another tab chose), the effect above reads the story again instead.
  useEffect(() => {
    if (!isLive || !liveView || sameMade || liveMade.length <= stored.made.length) return;
    saveEdition(ek, { made: liveMade, beat: 0, chapter: liveMade.length + 1 });
  }, [isLive, liveView, sameMade, liveMade, stored.made.length, ek]);

  // The opening's flood settles into the world's own ground.
  useEffect(() => {
    if (!arriving) return;
    const forget = () => {
      try {
        window.sessionStorage.removeItem(ARRIVE_KEY);
      } catch {}
    };
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    // The flag is read on every render, so it stays until the settle has played; then the page is told it is over.
    const timer = window.setTimeout(() => {
      forget();
      setArrived(true);
    }, arriveMs + 600);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      forget();
    };
  }, [arriving, arriveMs]);

  // A write is made against the choices this page was showing. If another tab has moved the
  // story on since, the write is dropped and this page follows the other tab instead.
  function apply(patch: Partial<Progress> & { chapter?: number }) {
    if (!persist) {
      setLocal((p) => ({ ...p, ...patch }));
      return true;
    }
    return saveIfCurrent(ek, basis, { made: progress.made, ...patch });
  }

  // Text once shown stays shown: whole-chapter reading raises the kept place, so turning it
  // off later hides nothing.
  useEffect(() => {
    if (!persist || !showAll || !ready || !current) return;
    if (progress.beat < set) saveIfCurrent(ek, basis, { beat: set });
  }, [persist, showAll, ready, current, progress.beat, set, ek, basis]);

  // A passage that closed while the reader waited is revealed; keep it revealed.
  useEffect(() => {
    if (!persist || !ready || showAll || shown <= progress.beat) return;
    saveIfCurrent(ek, basis, { beat: shown });
  }, [persist, ready, showAll, shown, progress.beat, ek, basis]);

  // The first chapter's arrival starts the writing ahead of its choices.
  useEffect(() => {
    if (!persist || !ready || progress.arrivedAt !== undefined || !current) return;
    const at = Date.now();
    saveIfCurrent(ek, basis, { arrivedAt: at });
  }, [persist, ready, progress.arrivedAt, current, ek, basis]);

  // A finished book is passed for press once, and stays finished.
  useEffect(() => {
    if (!persist || !finished || !ending || edition?.ended) return;
    const d = new Date();
    const on = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    saveIfCurrent(ek, basis, { ended: ending.tone, endedOn: on });
  }, [persist, finished, ending, edition?.ended, ek, basis]);

  // The sample's writer: while a chapter is being set, read the clock; once it is all set,
  // the turn is over. The turn's start is kept, so a reload mid-turn carries on from there.
  const total = seq.length;
  useEffect(() => {
    if (turnAt === undefined || unavailable) return;
    const tick = () => {
      const at = Date.now();
      // A sample turn opens as a real one does: its first paragraph comes after the usual wait, and a long wait opens just
      // past the point where its line appears.
      if (turnAt < 0)
        return setLocal((p) => ({ ...p, turnAt: at - (sample === "slow" ? LONG_WAIT + 1000 : 0) }));
      // The clock is read often, but the page changes only when a paragraph lands or the long wait begins.
      const moment = (t: number) => `${setBy(t - turnAt, total)}|${t - turnAt > LONG_WAIT}`;
      setNow((was) => (was && moment(was) === moment(at) ? was : at));
      if (sample !== "slow" && setBy(at - turnAt, total) >= total) {
        if (persist) saveIfCurrent(ek, basis, { turnAt: undefined });
        else setLocal((p) => ({ ...p, turnAt: undefined }));
      }
    };
    const first = window.setTimeout(tick, 0);
    const every = window.setInterval(tick, 250);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [turnAt, unavailable, sample, total, persist, ek, basis]);

  // Bring a new passage and what follows it into view; if both cannot fit, the passage's top
  // wins, so a new plate is never half above the screen.
  const newestLast = fresh.at(-1)?.id;
  // The last passage followed, so closing the Journal does not scroll again when nothing new has arrived.
  const followed = useRef<string | number | undefined>(undefined);
  useEffect(() => {
    if (!newest || !newestLast || journalOpen) return;
    if (followed.current === newestLast) return;
    followed.current = newestLast;
    if (!atLiveEdge.current) return;
    const first = document.getElementById(`beat-${newest}`);
    const last = document.getElementById(`beat-${newestLast}`);
    if (!first || !last) return;
    const height = last.getBoundingClientRect().bottom - first.getBoundingClientRect().top;
    const follow = followRef.current?.isConnected ? followRef.current : null;
    const behavior = reduced ? "auto" : "smooth";
    autoFollowing.current = true;
    if (autoFollowTimer.current !== null) window.clearTimeout(autoFollowTimer.current);
    autoFollowTimer.current = window.setTimeout(() => {
      autoFollowing.current = false;
      autoFollowTimer.current = null;
    }, reduced ? 200 : 2_000);
    if (height + (follow?.offsetHeight ?? 0) + 64 > window.innerHeight) {
      first.scrollIntoView({ block: "start", behavior });
    } else {
      (follow ?? last).scrollIntoView({ block: "nearest", behavior });
    }
  }, [newest, newestLast, reduced, journalOpen]);

  // Focus is decided once for each explicit continuation (Continue, or Space), in the commit that press causes: to the choices' legend,
  // the bound edition, or the page's anchor, which stays mounted through every wait; and left where it is while Continue is still
  // there. A poll never moves focus, so an anchor that holds focus keeps it while the choices, the next Continue or the ending arrive.
  useEffect(() => {
    const answering = presses !== decidedPress.current;
    decidedPress.current = presses;
    const active = document.activeElement;
    const move = focusMove(
      { continued: answering },
      { free: !active || active === document.body || active.id === "reading-anchor", ending: finished && Boolean(boundRef.current), choices: choosing, continues: canContinueInFlow },
    );
    const target =
      move === "ending"
        ? boundRef.current
        : move === "legend"
          ? document.getElementById("reading-choices")
          : move === "anchor"
            ? document.getElementById("reading-anchor")
            : null;
    target?.focus({ preventScroll: true });
    // The question is named by the live region unless this effect has just moved focus to the legend that names it (the legend is
    // rendered whenever the choices are). Decided again when the edition returns or the chapter changes.
    setQuestionSpoken(choosing && move !== "legend");
  }, [presses, finished, choosing, canContinueInFlow, unavailableEdition, ci]);

  useEffect(() => {
    const request = waitReturn;
    if (!request) return;
    const target =
      request.destination === "ending"
        ? boundRef.current ?? document.getElementById(request.target)
        : document.getElementById(request.target);
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  }, [waitReturn, reduced]);

  // A returning reader lands at the kept place: the paragraph they last had in view, else the last one revealed. Until they
  // move the page themselves, it goes on following the kept place, which another device's arrives late, from the account.
  const landing = `${ek}|${current?.number ?? 0}|${keptAt ?? ""}`;
  useEffect(() => {
    if (!ready || landedRef.current === landing || (landedRef.current !== null && movedRef.current)) return;
    // Mid-turn, wait for the clock, so the paragraphs already set are on the page to land on.
    if (persist && turnAt !== undefined && !now && !unavailable) return;
    // A live story lands once its pages have come from the engine.
    if (isLive && storyId && !liveView) return;
    landedRef.current = landing;
    if (again) return;
    if (sample === "resume" || sample === "elsewhere") {
      keptRef.current?.scrollIntoView({ block: "center" });
      return;
    }
    if (!persist || !current || (progress.made.length === 0 && shown <= (ends[0] ?? 0))) return;
    const target = landingOf(given, keptAt);
    const at = target ? document.getElementById(`beat-${target}`) : document.getElementById(`chapter-${ci + 1}`);
    at?.scrollIntoView({ block: target ? "center" : "start" });
  });

  function advance() {
    if (!canContinueInFlow) return;
    pendingReading.current = null;
    setPresses((n) => n + 1);
    setLive(true);
    const next = ends.find((e) => e > shown);
    if (next) {
      setAsked(null);
      apply({ beat: next });
    } else {
      setAsked({ path: basis, from: shown, startedAt: Date.now() }); // wait for the next passage to close
    }
  }

  function returnFromWait() {
    const destination = visibleWait?.phase === "ready" ? visibleWait.destination : "passage";
    const cursor = waitLatchMatches ? waitCursor : null;
    const firstUnreadTarget = waitLatchMatches ? waitLatch?.firstUnreadTarget ?? null : null;
    const target = waitReturnTargetFor(destination, cursor, firstUnreadTarget, current?.number, seq);
    setWaitReturn({ destination, target });
    dispatchWaitLatch({ type: "return" });
    setWaitCursor(null);
  }

  // Once the page has re-rendered after a choice, focus moves to the told line only where the press left it, and never over the journal.
  // The press has already spoken the label, so the wording that replaces it is spoken only if a re-render has dropped focus.
  function focusToldAfter(pressed: object | null) {
    requestAnimationFrame(() => {
      const told = toldRef.current;
      if (!told || !shouldMoveToldFocus(document.activeElement, pressed, told, journalOpenRef.current)) return;
      told.focus({ preventScroll: true });
      told.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
    });
  }

  async function chooseLiveStory(id: string, at: number, startedAt: number) {
    if (!storyId || !current || choosingLive.current) return;
    // Read before the choices are disabled: a refusal returns focus to them only if they held it when the choice was made.
    const heldFocus = Boolean(document.getElementById("reading-choices")?.closest("fieldset")?.contains(document.activeElement));
    const pressed = document.activeElement;
    choosingLive.current = true;
    setChoicePending(storyId);
    setLive(true);
    // The choice settles into the story at once, under its label; the engine's wording takes its place when the answer comes.
    const label = current.choices.find((choice) => choice.id === id)?.label;
    if (label !== undefined) {
      const identity = waitIdentity({
        editionKey: ek,
        kind: "choice",
        acceptedChapter: current.number,
        choiceId: id,
      });
      setPicked({ storyId, chapter: current.number, choiceId: id, told: label, startedAt: at });
      setWaitClock({ identity, startedAt: at, now: at });
      requestAnimationFrame(() => toldRef.current?.focus({ preventScroll: true }));
    }
    const timingAttempt = ++readingAttempt.current;
    if (readingEligible && document.visibilityState === "visible") {
      pendingReading.current = {
        storyId,
        chapter: current.number + 1,
        startedAt,
        attempt: timingAttempt,
        confirmed: false,
      };
    }
    let applied = false;
    try {
      const expectedPosition = {
        chapter: current.number,
        branch: liveView?.chapters.find((chapter) => chapter.number === current.number - 1)?.chosen?.id ?? "",
      };
      const result = await chooseLive(storyId, id, expectedPosition, readingEligible).catch(() => ({ error: "That choice could not be made. Try again in a moment." }));
      if ("error" in result) {
        if (pendingReading.current?.attempt === timingAttempt) pendingReading.current = null;
        dispatchWaitLatch({ type: "rejected" });
        setWaitCursor(null);
        // Perhaps another tab chose first: say so beside the choices, and read the story again.
        setLiveNote(result.error);
        choiceReconcileAfter.current = { storyId, read: reads.current.asked };
        setRefusedChoiceNote({ storyId, chapter: current.number, afterRead: reads.current.asked, text: result.error });
        refusedChoice.current = { storyId, chapter: current.number, held: heldFocus };
        setRefresh((n) => n + 1);
        return;
      }
      // A slow answer may come after another tab moved on or began a new edition: apply it only where it still fits.
      const now = readEdition(ek);
      if (now?.storyId !== storyId) {
        if (choiceReconcileAfter.current?.storyId === storyId) choiceReconcileAfter.current = null;
        return;
      }
      const choiceAccepted = result.story.chapters.find((part) => part.number === current.number)?.chosen?.id === id;
      const timing = pendingReading.current;
      if (
        readingEligible &&
        choiceAccepted &&
        timing?.storyId === storyId &&
        timing.chapter === current.number + 1 &&
        timing.attempt === timingAttempt &&
        timing.attempt === readingAttempt.current
      ) {
        pendingReading.current = { ...timing, confirmed: true };
      }
      setLiveNote(null);
      setRefusedChoiceNote(null);
      if (choiceReconcileAfter.current?.storyId === storyId) choiceReconcileAfter.current = null;
      reads.current.applied = ++reads.current.asked;
      holdLive(storyId, result.story);
      const made = result.story.chapters.flatMap((c) => (c.chosen ? [c.chosen.id] : []));
      if (made.length <= readProgress(now).made.length) return;
      saveEdition(ek, { made, beat: 0, chapter: made.length + 1, arrivedAt: at });
      setAsked(null);
      applied = true;
      focusToldAfter(pressed);
    } finally {
      if (!applied && pendingReading.current?.attempt === timingAttempt) pendingReading.current = null;
      choosingLive.current = false;
      setPicked(null);
      setChoicePending((pending) => (pending === storyId ? null : pending));
    }
  }

  function choose(id: string, at: number, startedAt: number, pressedLine: HTMLElement) {
    const words = pressedLine.querySelector<HTMLElement>("[data-words]");
    if (words) setLine(words, () => (toldRef.current?.isConnected ? toldRef.current : null));
    if (isLive) {
      void chooseLiveStory(id, at, startedAt);
      return;
    }
    const pressed = document.activeElement;
    if (!story || !current) return;
    // Only the choices this page walked count; anything stored after them is dropped.
    const made = [...progress.made.slice(0, ci), id];
    const chosen = compile(story, made).chapters[ci]?.chosen;
    if (!chosen) return;
    setLive(true);
    // The chapter behind each choice is written while the reader reads, from the moment this
    // chapter arrived; usually it is ready, and only a quick reader meets the wait.
    if (!apply({ made, beat: 0, chapter: made.length + 1, turnAt: progress.arrivedAt ?? at, arrivedAt: at })) return;
    setNow(at);
    setAsked(null);
    focusToldAfter(pressed);
  }

  /** An edition begun under the earlier rules: read as far as it was written, never carried on. */
  function closedNotice() {
    return (
      <div className={styles.unavailable} ref={follow} tabIndex={-1}>
        <p className={styles.waiting}>{CLOSED_EDITION_TEXT}</p>
        <button type="button" className={styles.textControl} onClick={newEdition}>
          Begin a new edition of {t.title}
        </button>
      </div>
    );
  }

  /** While the next words are being set, or held back: one plain line, and two quiet actions beside it. */
  function waitNote(text: string) {
    return (
      <>
        <p className={styles.waiting}>{text}</p>
        <div className={styles.waitActions}>
          <button type="button" className={styles.textControl} onClick={(e) => openSofar(e.currentTarget)}>
            Read the story so far
          </button>
          <Link href="/books" className={styles.textControl}>
            Your books
          </Link>
        </div>
      </>
    );
  }

  function newEdition() {
    dispatchWaitLatch({ type: "new-edition" });
    setWaitCursor(null);
    writeStoryCookie(t.slug, null);
    // The terms the title still takes are kept; a check that fails keeps the earlier edition's terms as they were.
    void permittedEditionTerms(t.slug, readEdition(t.slug))
      .catch(() => undefined)
      .then((permitted) => {
        beginNewEdition(t.slug, permitted);
        router.push(`${root}/${t.slug}/title-page`);
      });
  }

  // The control that opened the journal takes focus back when it closes; a press that names none (the J key) keeps what had focus.
  const waitingAtLiveEdge = visibleWait?.phase === "waiting";
  const openJournal = useCallback((from?: HTMLElement) => {
    if (waitingAtLiveEdge) engageWaitRef.current();
    openerRef.current = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setJournalOpen(true);
    setJournalUsed(true);
  }, [waitingAtLiveEdge]);

  // The reading settings open the journal at its type and lighting controls, or move an open journal to them.
  const openSettings = (from: HTMLElement) => {
    if (!journalOpen) openJournal(from);
    setSettingsAsk((n) => n + 1);
  };

  // Read the story so far: the journal opens at its story-so-far section.
  const openSofar = (from: HTMLElement) => {
    if (!journalOpen) openJournal(from);
    setSofarAsk((n) => n + 1);
  };

  // A person's entry in the journal, asked for by tapping their name in the prose or on the part-end page; the name that was pressed
  // takes focus back when the journal closes.
  const openWho = useCallback(
    (who: string, from?: HTMLElement) => {
      setWhoAsk((was) => ({ name: who, n: (was?.n ?? 0) + 1 }));
      openJournal(from);
    },
    [openJournal],
  );

  // Focus goes back to the control that opened the journal, without moving the page. If that control has left the page, focus goes to
  // the journal's own button rather than to the body.
  const closeJournal = useCallback(() => {
    setJournalOpen(false);
    requestAnimationFrame(() => {
      const opener = openerRef.current;
      if (opener && opener !== document.body && document.contains(opener)) opener.focus({ preventScroll: true });
      else if (opener && opener !== document.body) document.getElementById("journal-toggle")?.focus();
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }, []);

  useEffect(() => {
    journalOpenRef.current = journalOpen;
  }, [journalOpen]);

  // The browser's own surfaces (overscroll, scrollbar, form controls) take the world's colours too, by day or night.
  useEffect(() => {
    const root = document.documentElement;
    const { ground, ink2 } = night ? nightOf(look).colors : look.colors;
    root.style.background = ground;
    root.style.scrollbarColor = `${ink2} ${ground}`;
    root.style.colorScheme = night ? "dark" : "";
    return () => {
      root.style.background = "";
      root.style.scrollbarColor = "";
      root.style.colorScheme = "";
    };
  }, [look, night]);

  // Space continues and J opens the journal. Typing is left alone; a focused control keeps its own Space (spaceContinues).
  // The journal as a sheet is modal and takes every key; as a leaf beside the column it leaves the page alive, so Space
  // goes on continuing from the page itself.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (unavailableEdition) return;
      if (journalOpen) {
        if (e.key === "Escape") closeJournal();
        if (e.key !== " " || !window.matchMedia(JOURNAL_LEAF).matches) return;
      }
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        openJournal();
      } else if ((canContinueInFlow || readyPassage) && spaceContinues(e, !el.closest(SPACE_OWNERS), window.getSelection()?.toString() ?? "")) {
        e.preventDefault();
        document.getElementById(readyPassage ? "wait-return" : "continue")?.click();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [journalOpen, closeJournal, openJournal, canContinueInFlow, readyPassage, unavailableEdition]);

  const seenPlaces = new Set<string>();
  // The chapters and parts a plate has been set in, for the kit's picture frequency (the places seen are above).
  const plated = { chapters: new Set<number>(), parts: new Set<number>() };
  const read: Paragraph[] = view
    ? [...view.chapters.slice(0, ci).flatMap((c) => c.paragraphs), ...seq.slice(0, shown)]
    : [];
  const here = peopleMet(read, view, t.cast);
  const met = g.marginalia.whosWho === "margin" ? here : [];
  // The people with something to tell: the first mention of each, in each chapter, opens their entry in the journal.
  const told = here.filter((p) => whoIs(p.name, view, world).length > 0);
  const forms = nameForms(told.map((p) => p.name), [...t.cast.map((c) => c.name), ...Object.keys(view?.people ?? {})]);
  const linked = new Map<number, Set<string>>();
  const worldName = edition?.world ?? (t.world ? (WORLDS[t.world]?.name ?? null) : null);
  const interludeChapters = view
    ? [...view.chapters.slice(0, ci), ...(chapterRead && current ? [current] : [])]
    : [];
  const readEndingForInterlude =
    finished && current && ending && view?.ending
      ? {
          read: true as const,
          number: current.number,
          title: current.title,
          part: current.part,
          paragraphs: current.paragraphs,
          sections: current.sections,
          line: view.ending.line,
          epilogue: view.ending.epilogue,
          epilogueSections: view.ending.sections,
        }
      : null;
  const shownPlates = shownInterludePlates(
    interludeChapters,
    // Live ReadingPlace and sample Place share the name/plate fields this selector consumes.
    places as Readonly<Record<string, Place>>,
    g.pictures.frequency,
    failedPlates,
    readEndingForInterlude,
  );
  const interludeMaterial = selectInterludeMaterial({
    chapters: interludeChapters,
    readerName: name,
    journalNames: here.map((person) => person.name),
    placeNames: Object.fromEntries(Object.entries(places).map(([id, place]) => [id, place.name])),
    shownPlates,
    readEnding: readEndingForInterlude,
  });

  /**
   * The place whose plate is set at a paragraph of a chapter, by the kit's picture frequency: by place, the first time the
   * reader arrives; by chapter, once in each; by part, once in each part (a story of one part has one). Only a plate that
   * exists is set. `take` notes that it is set, for the paragraphs after it.
   */
  function plateAt(placeId: string | undefined, ch: ChapterView, take: boolean) {
    const place = placeId ? places[placeId] : undefined;
    if (!placeId || !place?.plate) return undefined;
    const part = ch.part ?? 1;
    if (!platesHere(g.pictures.frequency, { hasPlate: true, placeSeen: seenPlaces.has(placeId), chapterPlated: plated.chapters.has(ch.number), partPlated: plated.parts.has(part) })) return undefined;
    if (take) {
      plated.chapters.add(ch.number);
      plated.parts.add(part);
    }
    return place;
  }

  /** `scene`: a new scene begins at this paragraph, which the kit marks (a plate already marks one). */
  function renderBeat(b: Paragraph, ch: ChapterView, scene = false) {
    const placeId = b.place ?? b.plate;
    const place = plateAt(placeId, ch, true);
    const plate = place?.plate;
    if (placeId) seenPlaces.add(placeId);
    return (
      <div
        key={b.id}
        id={`beat-${b.id}`}
        className={styles.beat}
        tabIndex={waitReturnTarget === `beat-${b.id}` ? -1 : undefined}
        data-new={fresh.includes(b) || undefined}
      >
        {scene && !place ? <SceneBreak kind={g.breaks.scene} /> : null}
        {place && plate && !failedPlates.has(plate.src) ? (
          <figure className={styles.plate}>
            <Image
              src={plate.src}
              alt={plate.alt}
              width={plate.width}
              height={plate.height}
              sizes="(max-width: 700px) 100vw, 40rem"
              loading="lazy"
              decoding="async"
              unoptimized
              onError={() => setFailedPlates((failed) => new Set(failed).add(plate.src))}
            />
            <figcaption>{place.name}</figcaption>
          </figure>
        ) : null}
        <p className={styles.prose} ref={ch.number === pageChapter && b.id === firstProseId ? firstProseRef : undefined}>
          {(b.inline ?? [{ text: b.text }]).map((piece, pieceIndex) => {
            const content = nameRuns(fill(piece.text, name), forms, linked.get(ch.number) ?? linked.set(ch.number, new Set()).get(ch.number)!).map((run, k) =>
              run.who ? (
                <span
                  key={k}
                  role="button"
                  tabIndex={0}
                  aria-haspopup="dialog"
                  className={styles.nameLink}
                  onClick={(e) => openWho(run.who!, e.currentTarget)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      openWho(run.who!, e.currentTarget);
                    }
                  }}
                >
                  {run.text}
                </span>
              ) : (
                run.text
              ),
            );
            return piece.emphasis === "italic" ? <em key={pieceIndex}>{content}</em> : <Fragment key={pieceIndex}>{content}</Fragment>;
          })}
        </p>
      </div>
    );
  }

  /**
   * A chapter's paragraphs, or its epilogue's, as the reader has been given them. A chapter told in sections or forms
   * (`sections`) is set section by section, each as its form is set; any other chapter is plain paragraphs, with a scene
   * break where it moves to another place. `opens` is the paragraph the kit's first line and initial belong to.
   */
  function renderBody(
    list: Paragraph[],
    sections: SectionView[] | undefined,
    ch: ChapterView,
    { opens, keptAt, epilogue = false }: { opens?: string; keptAt?: number; epilogue?: boolean },
  ) {
    if (sections) {
      const kit = { scene: g.breaks.scene, sections: g.breaks.sections, documents: g.documents };
      return sectionRuns(list).map((run) => (
        <SectionRun
          key={run.items[0].id}
          items={run.items}
          section={sections[run.section] ?? { form: "prose", teller: null }}
          kit={kit}
          fresh={(p) => fresh.includes(p)}
          prose={(p) => renderBeat(p, ch)}
          say={(text) => fill(text, name)}
          opens={opens}
        />
      ));
    }
    // A chapter's paragraphs stand each in a wrapper, with the note of a kept place beside; an epilogue's, bare.
    if (epilogue) return list.map((b) => renderBeat(b, ch));
    let lastPlace: string | undefined;
    return list.map((b, j) => {
      const scene = startsScene(lastPlace, b.place);
      if (b.place) lastPlace = b.place;
      return (
        <div key={b.id} data-opens={j === 0 || undefined}>
          {renderBeat(b, ch, scene)}
          {j === keptAt ? (
            <p className={styles.kept} ref={keptRef}>
              {sample === "elsewhere" ? "You last read this on another device. Your place is kept here." : "Your place is kept here."}
            </p>
          ) : null}
        </div>
      );
    });
  }

  function renderWaitLeaf(wait: InterludeWait, partStage?: "planning" | "writing", partEnd = false) {
    const partPlate =
      partEnd && view?.interludeArt
        ? {
            src: view.interludeArt,
            alt: "",
            placeName: "",
            width: 1536,
            height: 1024,
            unoptimized: true,
          }
        : undefined;
    return (
      <div
        ref={follow}
        tabIndex={-1}
        onFocusCapture={(event) => {
          if (event.target !== event.currentTarget) engageWait();
        }}
      >
        <InterludeLeaf
          key={activeWaitIdentity ?? "waiting"}
          wait={wait}
          mode={pinnedWait?.interlude ?? "memory"}
          effect={pinnedWait?.effect ?? waitingEffectFor(t.genre)}
          interior={pinnedWait?.interior ?? "existing"}
          material={interludeMaterial}
          pictures={liveView?.memoryArt}
          partEnd={partEnd}
          partPlate={partPlate}
          partStage={partStage}
          stageReached={waitStageReached}
          placeSaved={Boolean(persist && storyId)}
          reducedMotion={reduced}
          onEngage={engageWait}
          onOpenPerson={(person, from) => {
            engageWait();
            openWho(person, from);
          }}
          onRecap={(from) => {
            engageWait();
            openSofar(from);
          }}
          onReturn={returnFromWait}
        />
      </div>
    );
  }

  function renderChapter(chapter: ChapterView, i: number) {
    const ch = chapter as ChapterView & ChapterExtras;
    const isCurrent = i === ci;
    const paragraphs = isCurrent ? seq.slice(0, Math.min(shown, ch.paragraphs.length)) : ch.paragraphs;
    const epilogue = isCurrent && ending ? seq.slice(ch.paragraphs.length, shown) : [];
    const beingSet = isCurrent && !unavailable && (!allSet || awaitingOffer || pending);
    // A part opens on its title page, which holds the told line that led into it; the chapter before leaves that line to it.
    const chapters = view?.chapters ?? [];
    // Between the acts: the part has ended, the reader has chosen, and the next part is not in the book yet.
    const partEnd = Boolean(ch.endsPart || view?.actBreak);
    const startsPart = opensPart(chapters, i);
    const toldIn = startsPart && i > 0 ? chapters[i - 1].chosen : null;
    const toldAfter = opensPart(chapters, i + 1) ? null : (ch.chosen ?? (isCurrent && pickedHere ? { told: pickedHere.told } : null));
    // The place of the paragraph being written is known from the brief, so its plate can be
    // set before the prose; the paragraph then arrives under it. Read after the paragraphs
    // above have marked their places seen.
    const upcoming = () => (isLive ? undefined : plateAt(seq[shown]?.place, ch, false));
    // The chapter's own opening in prose, which the kit's first line and initial belong to, even when a heading or a letter comes first.
    const opens = ch.paragraphs.find((p) => (p.kind ?? "prose") === "prose" && (ch.sections?.[p.section ?? 0]?.form ?? "prose") === "prose")?.id;
    // Notes stand at the foot of a chapter, once it is written and read to its end.
    const notes = g.marginalia.footnotes === "on" && ch.complete && (!isCurrent || shown >= ch.paragraphs.length) ? notesOf(ch) : [];
    return (
      <section key={ch.number} className={styles.chapter} aria-labelledby={`chapter-${ch.number}`}>
        {i > 0 ? <CloseMark kind={closeMark} /> : null}
        {i === 0 ? <div className={styles.band} aria-hidden="true" /> : null}
        {startsPart ? (
          <PartPage number={ch.part ?? 1} title={ch.partTitle ?? ""} headpiece={g.openings.headpiece} picture={ch.headpiece}>
            {toldIn ? (
              <p className={styles.told} ref={i === ci ? (el) => void (toldRef.current = el) : undefined} tabIndex={-1}>
                {fill(toldIn.told, name)}
              </p>
            ) : null}
          </PartPage>
        ) : (
          <Headpiece kind={g.openings.headpiece} />
        )}
        <div className={styles.headingRow}>
          <h2
            className={styles.heading}
            id={`chapter-${ch.number}`}
            tabIndex={waitReturnTarget === `chapter-${ch.number}` ? -1 : undefined}
          >
            <ChapterNumber style={g.openings.number} n={ch.number} last={ch.last} /> <span>{ch.title}</span>
          </h2>
          {beingSet ? (
            <p className={styles.slug} aria-hidden="true">
              Being set
            </p>
          ) : null}
          {isCurrent && met.length ? <MarginPeople people={met} /> : null}
        </div>
        <Epigraph kind={g.openings.epigraph} epigraph={epigraphOf(ch)} />
        {isCurrent && !(pending && partEnd) ? (
          <ReaderRecap
            chapters={chapters.slice(0, i + 1)}
            live={isLive}
            returning={Boolean(recapAtOpen && recapAtOpen.storyId === storyId && recapAtOpen.returning)}
            name={name}
          />
        ) : null}
        {i === 0 && samples && !isLive ? <p className={styles.sampleLabel}>Sample prose, synthetic</p> : null}

        <div className={styles.beats}>
          {renderBody(paragraphs, ch.sections, ch, { opens, keptAt: i === 0 && (sample === "resume" || sample === "elsewhere") ? KEPT_AT - 1 : undefined })}
        </div>

        {epilogue.length ? (
          <div className={styles.epilogue}>
            <CloseMark kind={closeMark} />
            <h2 className={styles.epilogueHeading}>Epilogue</h2>
            <div className={styles.beats}>{renderBody(epilogue, ending?.sections, ch, { epilogue: true })}</div>
          </div>
        ) : null}

        {notes.length ? <Footnotes notes={notes} /> : null}
        {/* A parking place for focus through a wait: nothing in it, no role, and not in the Tab order. */}
        <div id={isCurrent ? "reading-anchor" : undefined} className={styles.anchor} tabIndex={-1} />

        {toldAfter ? (
          <p
            className={styles.told}
            ref={i === ci - 1 || (pending && i === ci) ? (el) => void (toldRef.current = el) : undefined}
            tabIndex={-1}
          >
            {fill(toldAfter.told, name)}
          </p>
        ) : null}

        {isCurrent && blank
          ? (() => {
              const place = upcoming();
              return place?.plate ? (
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
              ) : null;
            })()
          : null}

        {isCurrent && blank ? (
          <div className={styles.blank} ref={visibleWait ? undefined : follow} tabIndex={-1}>
            <span className={styles.blankRule} aria-hidden="true" />
            {!visibleWait
              ? blockedWhy
                ? waitNote(paused(false))
                : set === 0
                  ? waitNote(waitElapsedMs >= LONG_WAIT ? LONG_WAIT_TEXT : PLACE_KEPT_TEXT)
                  : null
              : null}
          </div>
        ) : null}

        {isCurrent && closed && !ending && shown >= set ? (
          closedNotice()
        ) : isCurrent && unavailable && !closed && shown >= set ? (
          <div className={styles.unavailable} ref={follow} tabIndex={-1}>
            <p className={styles.waiting}>
              {blockedWhy ? paused(true) : "We could not finish the next chapter. Everything you have read is still here."}
            </p>
            {isLive ? (
              <>
                {liveNote ? <p className={styles.waiting}>{liveNote}</p> : null}
                {blockedWhy ? (
                  <Link href="/books" className={styles.textControl}>
                    Your books
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={styles.textControl}
                    onClick={async (e) => {
                      const button = e.currentTarget;
                      const heldFocus = document.activeElement === button;
                      pendingReading.current = null;
                      const again = storyId ? await retryLiveChapter(storyId).catch(() => false) : false;
                      if (again && heldFocus && document.activeElement === button) {
                        document.getElementById("reading-anchor")?.focus({ preventScroll: true });
                      }
                      setLiveNote(again ? null : "The chapter could not be restarted just now. Your place is kept; come back later.");
                      setRefresh((n) => n + 1);
                    }}
                  >
                    Try again
                  </button>
                )}
              </>
            ) : (
              <Link href={`${root}/${t.slug}/read?state=turn`} className={styles.textControl}>
                Try again
              </Link>
            )}
          </div>
        ) : null}

        {isCurrent && canContinueInFlow ? (
          <button type="button" id="continue" ref={follow} className={styles.continue} aria-keyshortcuts="Space" onClick={() => advance()}>
            {words.continue} <span className={styles.key}>Space</span>
          </button>
        ) : null}
        {isCurrent && canContinueInFlow && ch.number === 1 && !live ? <p className={styles.cue}>At the end of the chapter, you choose what happens next.</p> : null}

        {isCurrent && awaitingOffer && !visibleWait ? (
          <div className={`${styles.blank} ${styles.offerBlank}`} ref={follow} tabIndex={-1}>
            <span className={styles.blankRule} aria-hidden="true" />
          </div>
        ) : null}

        {isCurrent && choosing && visibleWait?.phase !== "ready" ? (
          <fieldset
            className={styles.choices}
            ref={follow}
            disabled={isLive && choicePending === storyId}
            aria-busy={isLive && choicePending === storyId}
          >
            <legend id="reading-choices" className={styles.choicesLegend} tabIndex={-1}>
              {legend === question ? (
                question
              ) : (
                <>
                  <span aria-hidden="true">{legend}</span>
                  <span className="visually-hidden">{question}</span>
                </>
              )}
            </legend>
            {isLive && liveNote ? (
              <p className={styles.waiting}>
                {liveNote}
              </p>
            ) : null}
            <ol>
              {ch.choices.map((c, k) => (
                <li key={c.id}>
                  <button type="button" className={styles.choice} onClick={(e) => choose(c.id, Math.round(performance.timeOrigin + e.timeStamp), e.timeStamp, e.currentTarget)}>
                    <span className={styles.marker} aria-hidden="true">
                      <ChoiceMark kind={choiceMark} index={k} />
                    </span>
                    <span className={styles.choiceText}>
                      <span className={styles.choiceLabel} data-words="">{fill(c.label, name)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </fieldset>
        ) : null}

        {isCurrent && pending && partEnd ? (
          <>
            <PartEnd
              recap={recapOf(chapters).map((line) => fill(line, name))}
              people={here.map((p) => ({ name: p.name, entry: told.some((x) => x.name === p.name) }))}
              picture={visibleWait ? null : view?.interludeArt}
              stage={view?.actBreak?.stage}
              onWho={openWho}
              blankRef={follow}
              hideWait={Boolean(visibleWait)}
            />
            {!visibleWait && blockedWhy ? <p className={styles.waiting}>{paused(false)}</p> : null}
          </>
        ) : isCurrent && pending && !visibleWait ? (
          <div className={`${styles.blank} ${styles.offerBlank}`} ref={follow} tabIndex={-1}>
            <span className={styles.blankRule} aria-hidden="true" />
            {blockedWhy ? waitNote(paused(false)) : null}
          </div>
        ) : null}

        {isCurrent && visibleWait
          ? renderWaitLeaf(visibleWait, view?.actBreak?.stage, partEnd)
          : null}
      </section>
    );
  }

  if (unavailableEdition) {
    return (
      <main
        id="main"
        className={styles.page}
        style={{ ...lookStyle(look), ...nightStyle(look), ...textStyle(look, textStep), ...bandStyle(t) }}
      >
        <p className="visually-hidden" role="status">
          {READ_MISSING_STORY_NOTICE}
        </p>
        <h1 className="visually-hidden">Unavailable edition</h1>
        <UnavailableEdition />
      </main>
    );
  }

  return (
    <main
      id="main"
      ref={readerPage}
      className={styles.page}
      style={{ ...lookStyle(look), ...nightStyle(look), ...textStyle(look, textStep), ...bandStyle(t) }}
      {...data}
      data-frame={look.marks.plateFrame}
      data-mode={nightChoice}
      data-dark={night || undefined}
      data-arrive={arriving && !arrived && g.motion.arrival !== "none" ? (settled ? "settle" : "flood") : undefined}
      data-ready={ready || undefined}
      data-journal={journalOpen || undefined}
    >
      <header className={styles.running}>
        <Link href={manyBooks ? "/books" : samples ? "/samples/front" : "/"} className={styles.wayOut}>
          {manyBooks ? "Your books" : "Tonight’s titles"}
        </Link>
        <p className={styles.runningTitle}>
          {runningHead(g.words.runningHead, { title: t.title, world: worldName, chapter: current?.title ?? null })}
        </p>
        <div className={styles.runningControls}>
          <button
            type="button"
            className={styles.settingsButton}
            aria-label="Aa reading settings"
            aria-expanded={journalOpen}
            aria-controls="journal"
            aria-haspopup="dialog"
            onClick={(e) => openSettings(e.currentTarget)}
          >
            Aa
          </button>
          <button
            type="button"
            id="journal-toggle"
            className={styles.journalButton}
            aria-expanded={journalOpen}
            aria-controls="journal"
            aria-haspopup="dialog"
            aria-keyshortcuts="J"
            onClick={(e) => (journalOpen ? closeJournal() : openJournal(e.currentTarget))}
          >
            {words.journal}
          </button>
        </div>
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

        {storyId && closedStory === storyId ? (
          <p className={styles.waiting}>
            {WORLD_CLOSED}
          </p>
        ) : null}
        {storyId && readIssue === storyId ? (
          <p className={styles.waiting}>
            {READ_POLL_NOTICE}
          </p>
        ) : null}

        {view ? (
          view.chapters.length || !closed ? (
            view.chapters.map(renderChapter)
          ) : (
            closedNotice()
          )
        ) : (
          <section className={styles.chapter} aria-labelledby="chapter-1">
            <div className={styles.band} aria-hidden="true" />
            <Headpiece kind={g.openings.headpiece} />
            <h2 className={styles.heading} id="chapter-1">
              <ChapterNumber style={g.openings.number} n={1} last={false} />
              {t.chapterOne ? <> <span>{t.chapterOne}</span></> : null}
            </h2>
            {isLive ? (
              <div className={styles.blank}>
                <span className={styles.blankRule} aria-hidden="true" />
                {!visibleWait ? (
                  <p className={styles.waiting}>
                    {!ready
                      ? ""
                      : t.retired
                        ? RETIRED_TEXT
                        : !edition?.set
                          ? "Set your edition from the title’s back cover first, and the story will begin here."
                          : storyId && closedStory === storyId
                            ? ""
                            : (liveNote ?? (storyId ? PLACE_KEPT_TEXT : "Your story is being begun. Its first chapter will be set here as it is written."))}
                  </p>
                ) : null}
                {ready && (t.retired || !edition?.set) ? (
                  <Link href={t.retired ? "/samples" : `${root}/${t.slug}`} className={styles.textControl}>
                    {t.retired ? "The samples" : "The back cover"}
                  </Link>
                ) : null}
                {beginStuck && edition?.set && !t.retired ? (
                  <>
                    {beginAtEdition ? (
                      <Link href={`${root}/${t.slug}/edition`} className={styles.textControl}>
                        Change the edition
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      ref={beginRetryButton}
                      className={styles.textControl}
                      onClick={(e) => {
                        beginRetryFocus.current = document.activeElement === e.currentTarget ? "pending" : null;
                        setLiveNote(null);
                        setBeginStuck(false);
                        setBeginAtEdition(false);
                        setBeginTry((n) => n + 1);
                      }}
                    >
                      Try again
                    </button>
                  </>
                ) : null}
              </div>
            ) : (
              <>
                <p className={styles.sampleLabel}>Sample prose, synthetic</p>
                <p className={`${styles.prose} ${styles.lone}`}>{fill(t.sampleOpening ?? "", name)}</p>
                <p className={styles.waiting}>
                  This title has only its first paragraph written. The sample stories are The Lamplighter’s Ledger
                  and A Winter Engagement.
                </p>
              </>
            )}
          </section>
        )}

        {!current && visibleWait ? renderWaitLeaf(visibleWait, view?.actBreak?.stage) : null}

        {finished && ending && view ? (
          <BoundEdition
            title={t}
            samples={samples}
            samplePaths={samplePaths}
            view={view}
            ending={ending}
            name={name}
            number={number}
            worldName={worldName}
            look={look}
            frontispiece={liveView?.frontispiece ?? null}
            pictures={liveView?.memoryArt}
            end={words.end}
            endedOn={persist ? edition?.endedOn : undefined}
            onNewEdition={persist ? newEdition : undefined}
            after={after}
            askAnother={askedStory(owned, { storyId, viewer: sessionUser, eligible: eligibleToAsk })}
            onAnswerStatusChange={announceAnswerStatus}
            headingRef={boundRef}
            endLineRef={boundEndLineRef}
            question={edition?.question}
            shelve={persist && isLive && storyId ? { id: storyId, go: () => router.push("/books") } : undefined}
          />
        ) : null}

        {samples && view && (sample || preview) ? (
          <nav className={styles.samples} aria-labelledby="sample-states">
            <p id="sample-states">Other states of this page, as samples:</p>
            <ul>
              {SAMPLE_LINKS.filter((s) => !ENDINGS.includes(s.state as EndingTone) || samplePaths[t.slug]?.[s.state as EndingTone]).map((s) => (
                <li key={s.label}>
                  <Link
                    href={s.state ? `${root}/${t.slug}/read?state=${s.state}` : `${root}/${t.slug}/read`}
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

      {isLive ? (
        <footer className={styles.privacy}>
          <Link href="/privacy">Privacy</Link>
        </footer>
      ) : null}

      {/* One live region announces a short cue for what changed; the prose itself stays in the reading column. */}
      <p className="visually-hidden" role="status">
        {readIssue === storyId
          ? READ_POLL_NOTICE
          : storyId && closedStory === storyId
            ? WORLD_CLOSED
            : answerNoteFor(answerStatus, storyId) ??
              liveNote ??
              (blockedWhy
                ? paused(unavailable)
                : visibleWait
                  ? interludeStatusFor(visibleWait, view?.actBreak?.stage, Boolean(persist && storyId))
                  : finished
                  ? `${fresh.length ? "Passage added. " : ""}${words.end.replace(/[.!]+$/, "")}. The bound edition follows.`
                  : choosing
                    ? questionSpoken
                      ? `${question} ${capital(numberWord(current?.choices.length ?? 0))} choices below.`
                      : ""
                    : pending
                        ? current?.endsPart || view?.actBreak
                          ? partEndWords(view?.actBreak?.stage)
                          : NEXT_CHAPTER_TEXT
                        : unavailable && !closed
                          ? "We could not finish the next chapter. Everything you have read is still here."
                          : fresh.length
                            ? `Passage ${Math.max(1, ends.filter((e) => e <= shown).length)} added.`
                            : blank
                              ? SETTING_TEXT
                              : awaitingOffer
                                ? OFFER_TEXT
                                : !view && isLive && ready
                                  ? t.retired
                                    ? RETIRED_TEXT
                                    : !edition?.set
                                      ? "Set your edition from the title’s back cover first, and the story will begin here."
                                      : storyId
                                        ? PLACE_KEPT_TEXT
                                        : "Your story is being begun. Its first chapter will be set here as it is written."
                                : closed && !ending && current && shown >= set
                                  ? CLOSED_EDITION_TEXT
                                  : "")}
      </p>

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
        onWholeChapter={
          persist
            ? setWholeChapter
            : (on) => {
                if (!on) setLocal((p) => ({ ...p, beat: Math.max(p.beat, set) }));
                setLocalWhole(on);
              }
        }
        reduced={reduced}
        journalName={words.journal}
        night={night}
        nightChoice={nightChoice}
        onNight={persist ? setNightChoice : setLocalNight}
        textStep={textStep}
        onTextStep={persist ? setTextStep : setLocalStep}
        world={world}
        ask={whoAsk}
        settingsAsk={settingsAsk}
        sofarAsk={sofarAsk}
      />
    </main>
  );
}

const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const ANSWER_LABEL: Record<ReadingAnswer, string> = { yes: "Yes", maybe: "Maybe", no: "No" };
export const ANSWER_NOTE: Record<AnswerStatus | "idle", string> = {
  idle: "",
  saving: "Saving your answer…",
  saved: "Thank you for answering.",
  failed: "Your answer didn’t save. Choose it again to retry.",
  unconfirmed: "We couldn't confirm your answer. Choose it again to try once more.",
};

/** Ending-answer feedback belongs in the Reader's single live region, and only for the edition that asked. */
export function answerNoteFor(
  announcement: { storyId: string; status: AnswerStatus } | null,
  storyId: string | undefined,
): string | null {
  return announcement && announcement.storyId === storyId ? ANSWER_NOTE[announcement.status] : null;
}

/** Would you read another? A press saves that answer; a press of another answer corrects it in the same row. */
function Another({
  storyId,
  onStatusChange,
}: {
  storyId: string;
  onStatusChange?: (storyId: string, status: AnswerStatus) => void;
}) {
  const [chosen, setChosen] = useState<ReadingAnswer | null>(null);
  const [status, setStatus] = useState<AnswerStatus | "idle">("idle");
  const saver = useMemo(
    () =>
      answerSaver((answer) => sendReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer }), (next) => {
        setStatus(next);
        onStatusChange?.(storyId, next);
      }),
    [storyId, onStatusChange],
  );
  return (
    <div className={styles.another}>
      <p className={styles.anotherQuestion} id="another-question">
        Would you read another?
      </p>
      <div className={styles.anotherChoices} role="group" aria-labelledby="another-question" aria-busy={status === "saving" || undefined}>
        {READING_ANSWERS.map((answer) => (
          <button
            key={answer}
            type="button"
            aria-pressed={chosen === answer}
            onClick={() => {
              setChosen(answer);
              void saver.choose(answer);
            }}
          >
            {ANSWER_LABEL[answer]}
          </button>
        ))}
      </div>
      <p className={styles.anotherStatus}>
        {ANSWER_NOTE[status]}
      </p>
    </div>
  );
}

/** The owner's edition, with the way to its page, where its audience is set, and who may open it now. */
export function EditionShare({ storyId, state }: { storyId: string; state: ShareState }) {
  return (
    <div className={styles.shareEnding}>
      <Link href={`/e/${state.publicId ?? storyId}`} className={styles.textControl}>
        Review who can read this edition
      </Link>
      <p className={styles.shareAudience}>{editionAudience(state)}</p>
    </div>
  );
}

/** Read only once the server confirms the reader owns this story (askAnother); nothing is read or shown for anyone else. */
function ShareEdition({ storyId }: { storyId: string }) {
  const [shared, setShared] = useState<{ storyId: string; state: ShareState } | null>(null);
  useEffect(() => {
    let stop = false;
    void readShare(storyId)
      .then((state) => {
        if (!stop && state) setShared({ storyId, state });
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [storyId]);
  return shared && shared.storyId === storyId ? <EditionShare storyId={storyId} state={shared.state} /> : null;
}

/** The title's public sample, to send instead, where a visitor with no account may sample it (readSampleLink); nothing elsewhere. */
function ShareSample({ slug, title }: { slug: string; title: string }) {
  const [sample, setSample] = useState<{ slug: string; url: string } | null>(null);
  useEffect(() => {
    let stop = false;
    void readSampleLink(slug)
      .then((url) => {
        if (!stop && url) setSample({ slug, url });
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [slug]);
  return sample && sample.slug === slug ? (
    <div className={styles.shareEnding}>
      <CopySampleLink url={sample.url} title={title} label="Share a sample instead" />
    </div>
  ) : null;
}

/** After the bound edition: the next available title, the question, and the quiet ways on. */
function Onward({
  after,
  askAnother,
  slug,
  title,
  onAnswerStatusChange,
}: {
  after?: After;
  askAnother?: string;
  slug: string;
  title: string;
  onAnswerStatusChange?: (storyId: string, status: AnswerStatus) => void;
}) {
  const next = after?.next;
  return (
    <div className={styles.onward}>
      {next ? (
        <section aria-labelledby="next-heading">
          <h2 className={styles.nextHeading} id="next-heading">
            Next, in {next.world}
          </h2>
          <div className={styles.feature}>
            <Link href={`/t/${next.slug}`} className={styles.afterLink} aria-hidden="true" tabIndex={-1}>
              <Cover title={next.cover} heading="p" sizes="(max-width: 700px) 8.5rem, 11rem" />
            </Link>
            <div>
              <p className={styles.featureTitle}>{next.cover.title}</p>
              <p className={styles.featureLead}>{next.lead}</p>
              <Link href={`/t/${next.slug}`} className={styles.textControl}>
                Read next: {next.cover.title}
              </Link>
            </div>
          </div>
        </section>
      ) : null}
      <ShareSample slug={slug} title={title} />
      {askAnother ? <Another storyId={askAnother} onStatusChange={onAnswerStatusChange} /> : null}
      <p className={styles.ways}>
        <Link href="/">Browse tonight’s titles</Link>
        <Link href="/books">Your books, where this one now stands finished</Link>
        {after?.yours ? <Link href={after.yours.href}>Your world in {after.yours.world}, as this story left it</Link> : null}
      </p>
    </div>
  );
}

/** Passed for press: the finished book, as one copy of one edition. */
export function BoundEdition({
  title: t,
  samples,
  samplePaths,
  view,
  ending,
  name,
  number,
  worldName,
  look,
  frontispiece,
  pictures,
  end,
  endedOn,
  onNewEdition,
  after,
  askAnother,
  onAnswerStatusChange,
  headingRef,
  endLineRef,
  question = "",
  shelve,
}: {
  title: ReadTitle;
  samples: boolean;
  samplePaths: SamplePaths;
  after?: After;
  /** The story whose ending may be asked about: an owner's own live edition, read for the first time. */
  askAnother?: string;
  view: StoryView;
  ending: EndingView;
  name: string;
  number?: number;
  worldName?: string | null;
  look: Look | Kit;
  frontispiece: Frontispiece | null;
  pictures?: InterludePicture[];
  end: string;
  endedOn?: string;
  onNewEdition?: () => void;
  onAnswerStatusChange?: (storyId: string, status: AnswerStatus) => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  endLineRef?: React.RefObject<HTMLParagraphElement | null>;
  /** The title's question, for a cover with no picture. */
  question?: string;
  /** The way to the shelf its owner's finished book stands on. */
  shelve?: { id: string; go: () => void };
}) {
  const root = samples ? "/samples" : "/t";
  const chapters = view.chapters.length;
  const others = allTitles().filter((x) => x.batch === "tonight" && x.slug !== t.slug);
  const faces =
    look.heading.family === look.body.family ? look.body.family : `${look.heading.family} and ${look.body.family}`;
  const finishedOn = endedOn ? DATE.format(new Date(`${endedOn}T00:00:00Z`)) : null;
  const first = view.chapters[0];
  const firstTaken = first?.chosen ? first.choices.find((choice) => choice.id === first.chosen?.id) : undefined;
  const roadNotTaken = firstTaken && first ? first.choices.find((choice) => choice.id !== firstTaken.id)?.label.trim() : undefined;
  let line = 0;
  const step = () => ({ "--i": line++ }) as CSSProperties;

  return (
    <section className={styles.bound} aria-labelledby="bound-heading">
      <p className={styles.endLine} style={step()} ref={endLineRef}>
        {end}
      </p>

      <div className={styles.boundBook} style={step()}>
        <BoundBook
          title={coverOf({ ...t, hook: "", question })}
          number={number}
          printedFor={ownName(name)}
          chapters={chapters}
          ending={fill(ending.line, name)}
          finishedOn={finishedOn}
          shelve={shelve}
        />
      </div>

      <div className={styles.boundPage}>
        <span className={styles.boundMark} style={step()}>
          <Mark />
        </span>
        {frontispiece ? (
          <figure className={styles.frontispiece} style={step()}>
            <Image src={frontispiece.src} alt={frontispiece.alt} width={1024} height={1536} sizes="(max-width: 700px) 70vw, 18rem" unoptimized />
          </figure>
        ) : null}
        <h2 className={styles.boundTitle} id="bound-heading" style={step()} ref={headingRef} tabIndex={-1}>
          {t.title}
        </h2>
        <p className={styles.boundOutcome} style={step()}>
          {fill(ending.line, name)}
        </p>
        <p className={styles.boundLength} style={step()}>
          {capital(numberWord(chapters))} {chapters === 1 ? "chapter" : "chapters"}.
        </p>

        <h3 className={styles.boundSub} style={step()}>
          Contents
        </h3>
        <ol className={styles.boundChoices}>
          {view.chapters.map((c) => {
            const picture = pictures?.find((shown) => shown.chapter === c.number);
            return (
              <li key={c.number} style={step()}>
                <span className={styles.boundChapter}>{capital(numberWord(c.number))}.</span> {c.title}
                {c.chosen ? <span className={styles.boundTold}>{fill(c.chosen.told, name)}</span> : null}
                {picture ? <MemoryPicture picture={picture} variant="thumbnail" /> : null}
              </li>
            );
          })}
        </ol>

        <div className={styles.boundColophon} style={step()}>
          <p className={styles.imprint}>
            ifstori{number !== undefined ? ` · ${formatNumber(number)}` : ""}
          </p>
          <p>
            One copy, printed for {name}. Set in {faces}.{finishedOn ? ` Finished ${finishedOn}.` : ""}
          </p>
        </div>
      </div>

      {!samples && roadNotTaken ? (
        <p className={styles.roadNotTaken} style={step()}>
          A road not taken: “{roadNotTaken}”.
        </p>
      ) : null}

      {samples ? (
      <div className={styles.after} style={step()}>
        <h2 className={styles.afterHeading}>Tonight’s titles</h2>
        <ul className={styles.afterCovers}>
          {others.map((x) => (
            <li key={x.slug}>
              <Link href={`${root}/${x.slug}`} className={styles.afterLink}>
                <Cover title={x} heading="p" sizes="(max-width: 700px) 42vw, 12rem" />
              </Link>
              <p className={styles.afterCaption}>
                {samplePaths[x.slug] ? "Sample story, synthetic" : "First page only, synthetic"}
              </p>
            </li>
          ))}
        </ul>
        {onNewEdition ? (
          <button type="button" className={styles.textControl} onClick={onNewEdition}>
            Begin a new edition of {t.title}
          </button>
        ) : (
          <Link href={`${root}/${t.slug}`} className={styles.textControl}>
            Begin a new edition of {t.title}
          </Link>
        )}
      </div>
      ) : (
        <>
          <div className={styles.endingActions}>
            {onNewEdition ? (
              <button type="button" className={`${styles.textControl} ${styles.endingPrimary}`} onClick={onNewEdition}>
                Begin a new edition of {t.title}
              </button>
            ) : null}
            {askAnother ? <ShareEdition storyId={askAnother} /> : null}
            {askAnother && number !== undefined && endedOn && worldName && canDrawEditionCard(t.title, worldName, t.genre) ? (
              <a
                href={`/t/${t.slug}/cover.png?edition=${askAnother}&number=${number}&finished=${encodeURIComponent(endedOn)}`}
                download={`${t.slug}-edition-card.png`}
                className={`${styles.textControl} ${styles.endingCard}`}
              >
                Save your edition card
              </a>
            ) : null}
          </div>
          <Onward after={after} askAnother={askAnother} slug={t.slug} title={t.title} onAnswerStatusChange={onAnswerStatusChange} />
        </>
      )}
    </section>
  );
}
