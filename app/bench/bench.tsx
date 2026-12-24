"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { revealRun } from "./actions";
import s from "./bench.module.css";
import type { BlindScene, Revealed } from "./types";

type Verdict = "print" | "work" | "reject";
const VERDICTS: { id: Verdict; label: string }[] = [
  { id: "print", label: "Would print" },
  { id: "work", label: "Needs work" },
  { id: "reject", label: "Reject" },
];
const VERDICT_LABEL = Object.fromEntries(VERDICTS.map((v) => [v.id, v.label])) as Record<Verdict, string>;

interface Saved {
  verdicts: Record<string, Verdict>;
  /** Chapters that broke the brief: a must missed, or a must-not on the page. */
  broke?: Record<string, true>;
  revealed: boolean;
}

// The owner's marks live in this browser only, per run.
const CHANGE = "edition-of-one:bench";
const storageKey = (runId: string) => `edition-of-one:bench:${runId}`;
const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
};

function useSaved(runId: string): [Saved, (next: Saved) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(storageKey(runId)),
    () => null,
  );
  const saved = useMemo<Saved>(() => {
    try {
      return raw ? (JSON.parse(raw) as Saved) : { verdicts: {}, revealed: false };
    } catch {
      return { verdicts: {}, revealed: false };
    }
  }, [raw]);
  const save = (next: Saved) => {
    window.localStorage.setItem(storageKey(runId), JSON.stringify(next));
    window.dispatchEvent(new Event(CHANGE));
  };
  return [saved, save];
}

const usd = (n: number) => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(3)}`;
const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

interface Props {
  run: { id: string; createdAt: string; world: string; totalCostUsd: number; writerCount: number };
  scenes: BlindScene[];
}

export function Bench({ run, scenes }: Props) {
  const [saved, save] = useSaved(run.id);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [picked, setPicked] = useState<Record<string, [string, string]>>({});
  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState<Revealed | null>(null);
  const [revealFailed, setRevealFailed] = useState(false);

  // The writers are fetched only once the owner has asked to see them.
  useEffect(() => {
    if (!saved.revealed || reveal) return;
    let live = true;
    revealRun(run.id).then(
      (r) => live && (r ? setReveal(r) : setRevealFailed(true)),
      () => live && setRevealFailed(true),
    );
    return () => {
      live = false;
    };
  }, [saved.revealed, reveal, run.id]);
  const shown = saved.revealed ? reveal : null;

  const scene = scenes[sceneIndex];
  const [left, right] = picked[scene.id] ?? [scene.entries[0]?.letter ?? "A", scene.entries[1]?.letter ?? "A"];
  const pick = (side: 0 | 1, letter: string, from: HTMLElement) => {
    setPicked({ ...picked, [scene.id]: side === 0 ? [letter, right] : [left, letter] });
    // A new chapter starts at its first line, not where the last one was left.
    const pane = from.closest("section");
    if (pane && pane.getBoundingClientRect().top < 0) pane.scrollIntoView({ block: "start" });
  };

  const verdictOf = (entryId: string) => saved.verdicts[entryId];
  const brokeBrief = (entryId: string) => Boolean(saved.broke?.[entryId]);
  const toggleBroke = (entryId: string) => {
    const broke = { ...saved.broke };
    if (broke[entryId]) delete broke[entryId];
    else broke[entryId] = true;
    save({ ...saved, broke });
  };
  const setVerdict = (entryId: string, v: Verdict) => {
    const verdicts = { ...saved.verdicts };
    if (verdicts[entryId] === v) delete verdicts[entryId];
    else verdicts[entryId] = v;
    save({ ...saved, verdicts });
  };

  const all = scenes.flatMap((sc) => sc.entries.map((e) => ({ scene: sc, entry: e })));
  const total = all.length;
  const marked = all.filter(({ entry }) => verdictOf(entry.id)).length;

  const tally = (shown?.writers ?? []).map((w) => {
    const mine = all.flatMap(({ entry }) => {
      const r = shown!.entries[entry.id];
      return r && r.writerId === w.id ? [{ r, v: verdictOf(entry.id), broke: brokeBrief(entry.id) }] : [];
    });
    const ok = mine.filter(({ r }) => !r.error).map(({ r }) => r);
    return {
      ...w,
      print: mine.filter((x) => x.v === "print").length,
      work: mine.filter((x) => x.v === "work").length,
      reject: mine.filter((x) => x.v === "reject").length,
      broke: mine.filter((x) => x.broke).length,
      chapters: mine.length,
      failed: mine.length - ok.length,
      cost: mean(ok.map((r) => r.costUsd)),
      firstWords: mean(ok.flatMap((r) => (r.firstWordsMs === null ? [] : [r.firstWordsMs]))),
      latency: mean(ok.map((r) => r.latencyMs)),
      words: Math.round(mean(ok.map((r) => r.words))),
      offTarget: Math.round(100 * mean(ok.map((r) => Math.abs(r.words - r.targetWords) / r.targetWords))),
    };
  });

  const copyVerdict = async () => {
    if (!shown) return;
    const lines = [
      `Prose bench ${run.id.slice(0, 8)} (${run.createdAt.slice(0, 10)}): ${marked} of ${total} chapters marked.`,
      ...tally.map(
        (t) =>
          `${t.label}: ${t.print} would print, ${t.work} need work, ${t.reject} rejected, ${t.broke} broke the brief; ${usd(t.cost)} a chapter, first words after ${secs(t.firstWords)}.`,
      ),
      "",
      ...scenes.flatMap((sc) => [
        `${sc.title}:`,
        ...sc.entries.map((e) => {
          const r = shown.entries[e.id];
          const v = verdictOf(e.id);
          return `  ${e.letter} ${r?.writer ?? "?"} #${r?.sample ?? "?"}: ${v ? VERDICT_LABEL[v] : "not marked"}${brokeBrief(e.id) ? ", broke the brief" : ""}`;
        }),
      ]),
    ];
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
  };

  const pane = (side: 0 | 1) => {
    const letter = side === 0 ? left : right;
    const entry = scene.entries.find((e) => e.letter === letter) ?? scene.entries[0];
    if (!entry) return null;
    const verdict = verdictOf(entry.id);
    const who = shown?.entries[entry.id];
    return (
      <section className={s.pane} data-side={side} aria-label={`Chapter ${entry.letter}`}>
        <div className={s.letters} role="group" aria-label="Choose a chapter">
          {scene.entries.map((e) => {
            const v = verdictOf(e.id);
            return (
              <button
                key={e.id}
                type="button"
                className={s.letter}
                aria-pressed={e.letter === entry.letter}
                aria-label={`Chapter ${e.letter}${v ? `, marked ${VERDICT_LABEL[v]}` : ""}`}
                onClick={(event) => pick(side, e.letter, event.currentTarget)}
              >
                {e.letter}
                <span className={s.letterMark} data-verdict={v} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <header className={s.paneHead}>
          <h3 className={s.paneTitle}>Chapter {entry.letter}</h3>
          {who ? (
            <p className={s.reveal}>
              <strong>{who.writer}</strong>, sample {who.sample}
              <br />
              {who.words} words · {usd(who.costUsd)} · first words after {secs(who.firstWordsMs)} · done in {secs(who.latencyMs)}
              {who.stockPhrases ? ` · ${who.stockPhrases} stock phrase${who.stockPhrases > 1 ? "s" : ""}` : ""}
              {who.error ? ` · failed: ${who.error}` : ""}
            </p>
          ) : null}
        </header>
        {entry.failed ? (
          <p className={s.failed}>This chapter could not be written.</p>
        ) : (
          <article className={s.prose}>
            {entry.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </article>
        )}
        <div className={s.verdicts} role="group" aria-label={`Your verdict on chapter ${entry.letter}`}>
          {VERDICTS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={s.verdict}
              aria-pressed={verdict === v.id}
              onClick={() => setVerdict(entry.id, v.id)}
            >
              {v.label}
            </button>
          ))}
          <button type="button" className={`${s.verdict} ${s.broke}`} aria-pressed={brokeBrief(entry.id)} onClick={() => toggleBroke(entry.id)}>
            Broke the brief
          </button>
        </div>
      </section>
    );
  };

  const samples = Math.round(total / scenes.length / run.writerCount);
  const times = samples === 1 ? "once" : samples === 2 ? "twice" : `${samples} times`;
  const b = scene.brief;
  return (
    <main id="main" className={s.page}>
      <div className={s.intro}>
        <h1 className={s.title}>Which writer should tell the stories?</h1>
        <p className={s.lede}>
          Five test scenes from one invented story, set in the world built from {run.world}. Each writer wrote every scene {times}, and the chapters are lettered at random in every scene. Read them side by
          side, mark each one, and reveal the writers when you are done.
        </p>
        <p className={s.meta}>
          Sample chapters, model-written. Run of {run.createdAt.slice(0, 10)}, {total} chapters, {usd(run.totalCostUsd)} in all. {marked} of {total}{" "}
          marked.
        </p>
      </div>

      <nav className={s.scenes} aria-label="Scenes">
        {scenes.map((sc, i) => {
          const done = sc.entries.filter((e) => verdictOf(e.id)).length;
          return (
            <button key={sc.id} type="button" className={s.sceneTab} aria-current={i === sceneIndex ? "true" : undefined} onClick={() => setSceneIndex(i)}>
              <span className={s.sceneNumber}>{i + 1}</span>
              <span className={s.sceneName}>{sc.title}</span>
              <span className={s.sceneCount}>
                {done}/{sc.entries.length}
              </span>
            </button>
          );
        })}
      </nav>

      <section className={s.scene} aria-labelledby="scene-title">
        <div className={s.sceneHead}>
          <h2 id="scene-title" className={s.sceneTitle}>
            {scene.title}
          </h2>
          <p className={s.meta}>
            Tests: {scene.tests}. Chapter {b.chapter.number} of {b.chapter.of}; {scene.narration.person} person, {scene.narration.tense} tense; tone {scene.tone}.
          </p>
        </div>
        <details className={s.brief} open>
          <summary>The brief each writer was given</summary>
          <dl>
            {(
              [
                ["Where and when", `${b.setting.place}. ${b.setting.time}.`],
                ["Present", b.present.join(", ")],
                ["Must", b.must],
                ["Should", b.should],
                ["May", b.may],
                ["Must not", b.mustNot],
                ["Ends on", b.hook],
                ["Length", `About ${b.targetWords} words`],
              ] as const
            ).map(([label, value]) =>
              value.length ? (
                <div key={label} className={s.briefRow}>
                  <dt>{label}</dt>
                  <dd>
                    {typeof value === "string" ? (
                      value
                    ) : (
                      <ul>
                        {value.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
        </details>
        <div className={s.compare}>
          {pane(0)}
          {pane(1)}
        </div>
      </section>

      <section className={s.results} aria-labelledby="results-title">
        <div className={s.resultsHead}>
          <h2 id="results-title" className={s.sceneTitle}>
            {saved.revealed ? "The writers" : "When you have marked them"}
          </h2>
          <div className={s.actions}>
            {saved.revealed ? (
              <>
                <button type="button" className={s.button} onClick={copyVerdict} disabled={!shown}>
                  {copied ? "Copied" : "Copy my verdict"}
                </button>
                <button type="button" className={s.textButton} onClick={() => save({ ...saved, revealed: false })}>
                  Hide the writers again
                </button>
              </>
            ) : (
              <button type="button" className={s.button} onClick={() => save({ ...saved, revealed: true })}>
                Reveal the writers
              </button>
            )}
          </div>
        </div>
        {shown ? (
          <div className={s.tableScroll} role="region" aria-labelledby="results-title" tabIndex={0}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Writer</th>
                  <th scope="col" className={s.num}>Would print</th>
                  <th scope="col" className={s.num}>Needs work</th>
                  <th scope="col" className={s.num}>Reject</th>
                  <th scope="col" className={s.num}>Broke the brief</th>
                  <th scope="col" className={s.num}>A chapter</th>
                  <th scope="col" className={s.num}>First words</th>
                  <th scope="col" className={s.num}>Done in</th>
                  <th scope="col" className={s.num}>Words</th>
                  <th scope="col" className={s.num}>Off target</th>
                </tr>
              </thead>
              <tbody>
                {tally.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">
                      <strong>{t.label}</strong>
                      <span className={s.meta}>
                        {t.description}
                        {t.failed ? `; ${t.failed} of ${t.chapters} failed` : ""}
                      </span>
                    </th>
                    <td className={s.num}>{t.print}</td>
                    <td className={s.num}>{t.work}</td>
                    <td className={s.num}>{t.reject}</td>
                    <td className={s.num}>{t.broke}</td>
                    <td className={s.num}>{usd(t.cost)}</td>
                    <td className={s.num}>{secs(t.firstWords)}</td>
                    <td className={s.num}>{secs(t.latency)}</td>
                    <td className={s.num}>{t.words}</td>
                    <td className={s.num}>{t.offTarget}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {shown ? (
          <p className={s.meta}>
            Averages per chapter. Off target is how far the length strayed from the brief’s, either way. First words is how long a reader would wait for the first paragraph: earlier steps in full, then the last call until
            its first text. Your marks are kept in this browser only; Copy my verdict puts them on the clipboard to send on.
          </p>
        ) : saved.revealed ? (
          <p className={s.lede}>{revealFailed ? "The writers could not be loaded. Reload the page to try again." : "Looking up the writers."}</p>
        ) : (
          <p className={s.lede}>
            Revealing shows which writer wrote each chapter, what it cost and how long a reader would wait. Your marks stay; you can hide the names again.
          </p>
        )}
      </section>
    </main>
  );
}
