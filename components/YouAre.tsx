"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { OpenBook } from "@/app/t/[slug]/OpenBook";
import { bindingOf } from "@/lib/cloth";
import { calm } from "@/lib/motion";
import type { Person } from "@/lib/titles";
import { Board } from "./Board";
import { bandStyle } from "./Cover";
import { CoverPicture } from "./CoverPicture";
import styles from "./YouAre.module.css";

const TURN = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
/** The longest name set on one line; a longer one takes two. */
const ONE_LINE = 20;

/** The name in lines, each a list of words: one line, or two of about the same length. On a narrow screen every word has its own. */
function linesOf(name: string): string[][] {
  const words = name.split(/\s+/);
  if (name.length <= ONE_LINE || words.length < 2) return [words];
  const length = (from: string[]) => from.join(" ").length;
  const at = words.slice(1).reduce((best, _, i) => (Math.max(length(words.slice(0, i + 1)), length(words.slice(i + 1))) < Math.max(length(words.slice(0, best)), length(words.slice(best))) ? i + 1 : best), 1);
  return [words.slice(0, at), words.slice(at)];
}

/** A name as wide as the window. The server sets it by its length; its real width is measured once its face has loaded. */
function BigName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const lines = linesOf(name);
  const longest = (parts: string[]) => Math.max(...parts.map((p) => p.length));
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const fit = () => {
      el.style.setProperty("--fit", "100px");
      const width = el.getBoundingClientRect().width;
      if (width) el.style.setProperty("--fit", `${((box.clientWidth / width) * 99).toFixed(2)}px`);
    };
    fit();
    void document.fonts.ready.then(fit);
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [name]);
  return (
    <span ref={ref} className={styles.name} style={{ "--line": longest(lines.map((l) => l.join(" "))), "--word": longest(lines.flat()), "--lines": lines.length, "--words": lines.flat().length } as CSSProperties}>
      {lines.map((words, i) => (
        <span key={i} className={styles.line}>
          {words.map((word, j) => (
            <span key={j}>{word} </span>
          ))}
        </span>
      ))}
    </span>
  );
}

const calledBy = (p: Person) => p.name ?? p.title;

/**
 * The first screen: who the reader could be tonight. One book stands open on a shelf of others, and the whole window is its cloth, with
 * its character's name across it; pulling another off the shelf turns the window into that one. `people` has the one to open on first.
 * It holds the page's masthead, which wears the same cloth, and its `main`, in which `children` follow the shelf.
 */
export function YouAre({ people, masthead, children }: { people: [Person, ...Person[]]; masthead: ReactNode; children?: ReactNode }) {
  const [lead, ...rest] = people;
  // The open one stands among the others, not at the end of the row.
  const shelf = [...rest.slice(0, 2), lead, ...rest.slice(2)];
  const [slug, setSlug] = useState(lead.slug);
  const [before, setBefore] = useState<Person | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const opened = useRef<HTMLDivElement>(null);
  const now = shelf.find((p) => p.slug === slug) ?? lead;

  function pull(next: Person) {
    setBefore(now);
    setSlug(next.slug);
  }

  useEffect(() => {
    if (!before) return;
    opened.current?.focus({ preventScroll: true });
    hero.current?.closest("main")?.parentElement?.scrollIntoView?.({ block: "start", behavior: calm() ? "auto" : "smooth" });
    for (const el of [top.current, hero.current]) el?.firstElementChild?.animate(calm() ? [{ opacity: 0.4 }, { opacity: 1 }] : [{ clipPath: "inset(0 0 0 100%)" }, { clipPath: "inset(0)" }], TURN);
  }, [before, slug]);

  const under = before ? { background: bindingOf(before.slug, before.cloth, true)?.band } : undefined;
  return (
    <div>
      <div ref={top} style={under}>
        <Board of={now} deep>{masthead}</Board>
      </div>
      <main id="main">
        <div ref={hero} style={under}>
          <Board of={now} deep className={styles.hero}>
            <div className={styles.head}>
              <h1 className={styles.you}>
                <span className={styles.say}>{now.name ? "Tonight, you are" : "Tonight, you open"} </span>
                <BigName key={now.slug} name={calledBy(now)} />
              </h1>
              <p className={styles.how}>Read a chapter. Choose what you do. The next chapter is written for you.</p>
            </div>
            <ul className={styles.shelf} aria-label="Who you could be tonight">
              {shelf.map((p) => (
                <li key={p.slug} data-open={p === now || undefined} style={{ ...bandStyle(p, p === now), "--short": bindingOf(p.slug, p.cloth)?.short ?? 0 } as CSSProperties}>
                  {p === now ? (
                    <div className={styles.open} ref={opened} tabIndex={-1} role="group" aria-label={`${calledBy(p)}: ${p.title}`}>
                      <div className={styles.words}>
                        {p.who ? <p className={styles.who}>{p.who}.</p> : null}
                        <p className={styles.now}>{p.now}</p>
                        <div className={styles.acts}>
                          {p.card ? (
                            <OpenBook title={p.card} open={begin(p)}>
                              <Link href={`/t/${p.slug}`} className="textlink">
                                See the back cover
                              </Link>
                            </OpenBook>
                          ) : (
                            <Link href={p.href} className="button">
                              {begin(p)}
                            </Link>
                          )}
                        </div>
                        <p className={styles.from}>
                          <b>{p.title}</b>, a story in the world of {p.world}.
                        </p>
                      </div>
                      <div className={styles.picture} data-stamped={bindingOf(p.slug, p.cloth)?.border ? "" : undefined}>
                        {p.picture ? <CoverPicture src={p.picture.src} alt={p.picture.alt} unoptimized={p.picture.unoptimized} sizes="(max-width: 900px) 100vw, 36vw" priority={p === lead} fallback={null} /> : null}
                      </div>
                    </div>
                  ) : (
                    <button type="button" className={styles.spine} onClick={() => pull(p)} aria-label={`${p.name ? "Be" : "Open"} ${calledBy(p)}, in the world of ${p.world}`}>
                      <span>
                        <b>{calledBy(p)}</b>
                        <small>{p.world}</small>
                      </span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Board>
        </div>
        {children}
      </main>
    </div>
  );
}

const begin = (p: Person) => (p.name ? `Begin as ${p.name}` : "Begin the story");
