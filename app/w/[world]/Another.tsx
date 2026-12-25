"use client";

// "Start your own": a ruled slot under the world's ready titles. Asking plans a title for this reader
// alone; a blank cover develops in the slot while it is planned, and turns into the title's cover when it is ready.
// The ask is kept in this browser as an edition record under askSlug(key), so leaving and coming back finds it and
// Your books lists it; once the title is ready the record becomes the title's own edition.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Cover, type CoverTitle } from "@/components/Cover";
import { knownGenre } from "@/lib/catalogue";
import { askSlug, keepAskedTitle, removeEdition, saveEdition, useEditions } from "@/lib/edition";
import { askedStatus, askForAnother } from "@/app/w/actions";
import { authClient } from "@/src/auth/client";
import { GENRE_BANDS } from "@/src/packs/genres.generated";
import { isCustomCast, type CastSettings } from "@/src/story/cast-policy";
import { ADULT_LEAD_REFUSAL, ageOf } from "@/src/story/age";
import { leadAgeStorageKey } from "@/app/t/[slug]/edition/terms";
import { WaitingType } from "@/app/t/[slug]/read/WaitingType";
import type { Length, NarrationTerms } from "@/src/story/terms";
import { askPhase, POLL_MAX_MS, POLL_MS, type AskPhase, type StartAsk } from "./rules";
import styles from "./world.module.css";

/** How long, and when it is set: one choice, because a story after the book is a short one. The ids are the page's own `?ask=`. */
const SHAPES: { ask: StartAsk; words: string }[] = [
  { ask: "short", words: "as a short story" },
  { ask: "medium", words: "as a longer story" },
  { ask: "novel", words: "as a novel" },
  { ask: "after", words: "that begins after the book ends" },
];
const a = (label: string) => `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label.toLowerCase()}`;

/** What an ask may want that changes what is planned: after the book, or a longer story (one or the other), its genre, and its own cast and way in; and how it is told, which goes with it to the begin. */
type Terms = {
  canon?: "after";
  length?: "medium" | "novel";
  cast?: CastSettings;
  seat?: string;
  genre?: string;
  narration?: NarrationTerms;
  protagonistAbout?: string;
  emailWhenReady?: boolean;
};
type Kept = { key: string; world: string; at: number } & Terms;
type AskProblem = { message: string; key?: string };

/** An action error is a finished answer, not a request that can become ready by polling again. */
export function askStatusError(next: Awaited<ReturnType<typeof askedStatus>>): string | null {
  if (next === null) return "That request could not be found. Try again to submit it.";
  return "error" in next ? next.error : null;
}

/** `startWith`: an ask the page was opened with (`?ask=`, from the edition page), made once when none is pending, with the genre, cast, way in and narration the reader set there. `genres` are the ids of the genres the world offers. */
type Props = { world: string; worldName: string; startWith?: StartAsk | null; startTerms?: Pick<Terms, "cast" | "seat" | "genre" | "narration">; genres?: string[]; adultGenres?: string[] };

/** A planned title, as the page is told of it. */
type ReadyTitle = CoverTitle & { tellingLine: string; length?: Length };

const BLANK: CoverTitle = { slug: "asked-for", title: "", hook: "", question: "", genre: "mystery" };
/** The blank cover of a title being planned, printed in the band of the genre it was asked for in. */
const blankFor = (genre?: string): CoverTitle => ({ ...BLANK, genre: knownGenre(genre) });
const ASKED = "ask:";
const newAsk = (world: string, terms: Terms) => ({ key: crypto.randomUUID(), world, at: Date.now(), ...terms });
const termsOf = (start: StartAsk, own: Pick<Terms, "cast" | "seat" | "genre" | "narration"> = {}): Terms => ({ ...(start === "after" ? { canon: "after" as const } : start === "short" ? {} : { length: start }), ...keptCast(own), ...keptKind(own) });
/** The cast and way in only when they are the reader's own: the default cast and the story's own opening are the plain title. */
const keptCast = ({ cast, seat }: { cast?: CastSettings; seat?: string }): Terms => (isCustomCast({ cast, seat }) ? { ...(cast ? { cast } : {}), ...(seat ? { seat } : {}) } : {});
/** The genre and the narration the reader asked for, when there is one. */
const keptKind = ({ genre, narration }: Pick<Terms, "genre" | "narration">): Terms => ({ ...(genre ? { genre } : {}), ...(narration && Object.keys(narration).length ? { narration } : {}) });
const keptTerms = ({ canon, length, cast, seat, genre, narration, protagonistAbout, emailWhenReady }: Terms): Terms => ({
  ...(canon ? { canon } : {}),
  ...(length ? { length } : {}),
  ...keptCast({ cast, seat }),
  ...keptKind({ genre, narration }),
  ...(protagonistAbout?.trim() ? { protagonistAbout: protagonistAbout.trim() } : {}),
  ...(emailWhenReady ? { emailWhenReady: true } : {}),
});

export function Another({ world, worldName, startWith, startTerms, genres = [], adultGenres = [] }: Props) {
  const editions = useEditions();
  const { data: session } = authClient.useSession();
  const stored = (editions ?? [])
    .filter(([slug, e]) => slug.startsWith(ASKED) && e.ask?.world === worldName)
    .map(([, e]) => e.ask!)
    .sort((a, b) => b.at - a.at)[0];
  // Storage can be unavailable (private mode); the ask is then kept for as long as the page is open.
  const [kept, setKept] = useState<Kept | null>(null);
  const [ready, setReady] = useState<CoverTitle | null>(null);
  const [problem, setProblem] = useState<AskProblem | null>(null);
  const [adultAsk, setAdultAsk] = useState<Terms | null>(null);
  const [protagonistAbout, setProtagonistAbout] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      const key = leadAgeStorageKey(world);
      const about = window.sessionStorage.getItem(key) ?? "";
      window.sessionStorage.removeItem(key);
      return about;
    } catch {
      return "";
    }
  });
  const [adultMessage, setAdultMessage] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [emailWhenReady, setEmailWhenReady] = useState(false);
  const [genre, setGenre] = useState("mystery");
  const [shape, setShape] = useState<StartAsk>("short");
  const [, start] = useTransition();
  const ask = stored ?? kept;
  const canEmailWhenReady = session?.user.emailVerified === true;

  function submit(next: Kept) {
    const { key } = next;
    setProblem(null);
    setReady(null);
    setKept(next);
    setSending(key);
    setEmailWhenReady(false);
    saveEdition(askSlug(key), { ask: next });
    start(async () => {
      let result: Awaited<ReturnType<typeof askForAnother>>;
      try {
        result = await askForAnother(world, key, keptTerms(next));
      } catch {
        setSending(null);
        setProblem({ key, message: "We could not confirm the request. Check your connection and try again; this request key is kept." });
        return;
      }
      setSending(null);
      if ("busy" in result) setProblem({ key, message: "Too many titles have been asked for just now. Try again in a little while." });
      else if ("error" in result && result.error === ADULT_LEAD_REFUSAL && next.genre && adultGenres.includes(next.genre)) {
        removeEdition(askSlug(key));
        setKept(null);
        setAdultAsk(keptTerms(next));
        setProtagonistAbout(next.protagonistAbout ?? "");
        setAdultMessage(result.error);
      } else if ("error" in result) setProblem({ key, message: result.error });
      else if (result.status === "ready" && result.title) done(key, result.title, result.picture ?? null, next.narration);
      else if (result.status === "failed") fail(key, "It could not be planned.");
    });
  }

  function launch(terms: Terms, about?: string) {
    const next = newAsk(worldName, {
      ...keptTerms({ ...terms, protagonistAbout: about }),
      emailWhenReady: canEmailWhenReady && emailWhenReady,
    });
    if (ask) removeEdition(askSlug(ask.key));
    submit(next);
  }

  function again(terms: Terms = {}) {
    const about = terms.protagonistAbout?.trim() || protagonistAbout.trim();
    const chosen = { ...keptTerms(terms), emailWhenReady: canEmailWhenReady && emailWhenReady };
    if (terms.genre && adultGenres.includes(terms.genre) && ageOf(about) !== "adult") {
      setAdultAsk(chosen);
      setProtagonistAbout(about);
      setAdultMessage(null);
      return;
    }
    launch(chosen, adultGenres.includes(terms.genre ?? "") ? about : undefined);
  }

  function fail(key: string, message: string) {
    removeEdition(askSlug(key));
    setKept(null);
    setSending(null);
    setProblem({ message });
  }

  function done(key: string, title: ReadyTitle, picture: { src: string; alt: string; unoptimized?: boolean } | null, narration = ask?.narration) {
    keepAskedTitle(key, worldName, title, narration, ask?.emailWhenReady ? key : undefined);
    setKept(null);
    setProblem(null);
    setReady(picture ? { ...title, cover: picture } : title);
  }

  const statusError = useCallback((key: string, message: string) => setProblem({ key, message }), []);

  const started = useRef(false);
  useEffect(() => {
    if (!startWith || started.current || editions === undefined) return;
    started.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (!ask) queueMicrotask(() => again(termsOf(startWith, startTerms)));
  });

  if (ready) return <Developed title={ready} onAsk={() => again()} />;
  if (adultAsk) {
    return (
      <form
        className={`${styles.slot} ${styles.agePrompt}`}
        onSubmit={(event) => {
          event.preventDefault();
          const about = protagonistAbout.trim();
          if (ageOf(about) !== "adult") {
            setAdultMessage(ADULT_LEAD_REFUSAL);
            return;
          }
          setAdultAsk(null);
          setAdultMessage(null);
          launch(adultAsk, about);
        }}
      >
        <label className={styles.ageLabel} htmlFor="protagonist-about">
          Describe the protagonist
        </label>
        <input
          autoFocus
          autoComplete="off"
          className={styles.ageInput}
          id="protagonist-about"
          maxLength={400}
          onChange={(event) => {
            setProtagonistAbout(event.currentTarget.value);
            setAdultMessage(null);
          }}
          placeholder="I am 23 years old."
          value={protagonistAbout}
          aria-describedby="protagonist-about-hint"
        />
        <p className={styles.ageHint} id="protagonist-about-hint">
          This story is for adult characters. State the character’s age or say clearly that they are an adult. Examples include: I am 23 years old, about 23, over 18, between 20 and 30, middle-aged, or I am an adult.
        </p>
        {adultMessage ? <p className={styles.slotNote} role="alert">{adultMessage}</p> : null}
        <button className={`textlink ${styles.ask}`} disabled={sending !== null} type="submit">
          Ask for this story
        </button>
        <button className={`textlink ${styles.ask}`} onClick={() => setAdultAsk(null)} type="button">
          Back
        </button>
      </form>
    );
  }
  if (problem) {
    const retry = ask?.key === problem.key;
    return (
      <div className={styles.slot}>
        <p className={styles.slotNote} role="status">
          {problem.message}
        </p>
        <button type="button" className={`textlink ${styles.ask}`} onClick={() => (retry && ask ? submit(ask) : again())}>
          {retry ? "Try again" : "Ask again"}
        </button>
        {retry ? (
          <Link href="/books" className={`textlink ${styles.ask}`}>
            Your books
          </Link>
        ) : null}
      </div>
    );
  }
  if (ask) return <Developing ask={ask} shouldPoll={sending !== ask.key} onAsk={() => again(ask)} onReady={done} onError={statusError} />;

  return (
    <div>
      <p className={styles.sentence}>
        Tell me{" "}
        <select aria-label="Kind of story" value={genre} onChange={(event) => setGenre(event.currentTarget.value)}>
          {GENRE_BANDS.filter((g) => g.id === "mystery" || genres.includes(g.id)).map((g) => (
            <option key={g.id} value={g.id}>
              {a(g.label)}
            </option>
          ))}
        </select>{" "}
        <select aria-label="Length and time" value={shape} onChange={(event) => setShape(event.currentTarget.value as StartAsk)}>
          {SHAPES.map((s) => (
            <option key={s.ask} value={s.ask}>
              {s.words}
            </option>
          ))}
        </select>
        .
      </p>
      <p className={styles.noticeHint}>
        It is written for you. It waits in <Link href="/books">Your books</Link>
        {canEmailWhenReady || !session?.user ? "." : <>, and once you <Link href="/account">verify your email</Link> we can write to you when it is ready.</>}
      </p>
      {canEmailWhenReady ? (
        <label className={styles.noticeChoice}>
          <input
            type="checkbox"
            checked={emailWhenReady}
            onChange={(event) => setEmailWhenReady(event.currentTarget.checked)}
          />
          <span>Email me once when this is ready</span>
        </label>
      ) : null}
      <button type="button" className={`button ${styles.askFor}`} onClick={() => again(termsOf(shape, genre === "mystery" ? {} : { genre }))}>
        Ask for a story
      </button>
    </div>
  );
}

export function Developing({ ask, shouldPoll, onAsk, onReady, onError }: { ask: Kept; shouldPoll: boolean; onAsk: () => void; onReady: (key: string, title: ReadyTitle, picture: { src: string; alt: string; unoptimized?: boolean } | null) => void; onError: (key: string, message: string) => void }) {
  const [phase, setPhase] = useState<AskPhase>(() => askPhase(undefined, ask.at, Date.now(), ask.length));
  const ready = useRef(onReady);
  const error = useRef(onError);
  useEffect(() => {
    ready.current = onReady;
  });
  useEffect(() => {
    error.current = onError;
  });

  useEffect(() => {
    if (!shouldPoll) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = POLL_MS;
    const poll = async () => {
      try {
        const next = await askedStatus(ask.key);
        if (!live) return;
        const message = askStatusError(next);
        if (message !== null) {
          error.current(ask.key, message);
          return;
        }
        if (!next || "error" in next) return;
        setPhase(askPhase(next.status, new Date(next.startedAt).getTime(), Date.now(), ask.length));
        if (next.status === "ready" && next.title) return ready.current(ask.key, next.title, next.picture ?? null);
        if (next.status === "failed") return;
      } catch {
        // The connection dropped; the title is still being planned. Ask again shortly.
      }
      if (live) {
        timer = setTimeout(poll, wait);
        wait = Math.min(wait * 2, POLL_MAX_MS);
      }
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ask.key, ask.length, shouldPoll]);

  const own = isCustomCast({ cast: ask.cast, seat: ask.seat });

  if (phase === "failed") {
    return (
      <div className={styles.slot}>
        <p role="status">
          <strong className={styles.statusLead}>It could not be planned.</strong>
          <span className={styles.statusNote}>You can ask again.</span>
        </p>
        <button type="button" className={`textlink ${styles.ask}`} onClick={onAsk}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div>
      <Cover title={blankFor(ask.genre)} stage="blank" live heading="p" />
      <WaitingType kind="planning" ready={false} genre={knownGenre(ask.genre)} storyTitle="A story of your own" />
      <p className={styles.status} role="status">
        {phase === "slow" ? (
          <>
            <strong className={styles.statusLead}>Taking longer than usual.</strong>
            <span className={styles.statusNote}>
              It will be in <Link href="/books">Your books</Link> when it is ready. If it cannot be planned, it says so there.
            </span>
          </>
        ) : (
          <>
            <strong className={styles.statusLead}>{own ? "Your book is being prepared." : "Being prepared for you."}</strong>
            <span className={styles.statusNote}>
              {own ? "The cast is chosen first, then the story is planned around it. " : null}
              If you go, it waits in <Link href="/books">Your books</Link>.
            </span>
          </>
        )}
      </p>
    </div>
  );
}

function Developed({ title, onAsk }: { title: CoverTitle; onAsk: () => void }) {
  return (
    <div>
      <Link href={`/t/${title.slug}`} className={styles.coverLink} aria-label={`${title.title}. Planned for you. Read the back cover.`}>
        <Cover title={title} heading="h3" />
      </Link>
      <p className={styles.status}>
        <strong className={styles.statusLead}>Planned for you.</strong>
        <span className={styles.statusNote}>It is in Your books.</span>
      </p>
      <button type="button" className={`textlink ${styles.ask}`} onClick={onAsk}>
        Ask for another
      </button>
    </div>
  );
}
