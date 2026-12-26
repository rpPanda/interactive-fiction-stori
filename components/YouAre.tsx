"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { OpenBook } from "@/app/t/[slug]/OpenBook";
import { bindingOf } from "@/lib/cloth";
import { calm } from "@/lib/motion";
import { lengthNote, type Person } from "@/lib/titles";
import { Board } from "./Board";
import { bandStyle } from "./Cover";
import { CoverPicture } from "./CoverPicture";
import styles from "./YouAre.module.css";

const TURN = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
/** The great line, in two: as wide as the window. The server sets it by its length; its real width is measured once its face has loaded. */
function Line({ who, where }: { who: string; where: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const fit = () => {
      el.style.setProperty("--fit", "100px");
      const width = Math.max(...[...el.children].map((line) => line.getBoundingClientRect().width));
      if (width) el.style.setProperty("--fit", `${((box.clientWidth / width) * 99).toFixed(2)}px`);
    };
    fit();
    void document.fonts.ready.then(fit);
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [who, where]);
  // An article never ends a line alone, so it counts as part of the word it is held to.
  const held = who.replace(/^(an?) /, "$1\u00a0");
  return (
    <span ref={ref} className={styles.line} style={{ "--letters": Math.max(who.length, where.length), "--word": Math.max(...`${held} ${where}`.split(" ").map((w) => w.length)) } as CSSProperties}>
      <span>{held} </span>
      <span className={styles.where}>{where}.</span>
    </span>
  );
}

/**
 * The first screen: who the reader could be tonight, and in whose world. One book stands open on a shelf of others, and the whole window is
 * its cloth; pulling another off the shelf turns the window into that one. `people` has the one to open on first.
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
                <span className={styles.say}>{now.opens ? "Tonight, you open" : "Tonight, you are"} </span>
                <Line key={now.slug} who={now.who} where={now.where} />
              </h1>
              <p className={styles.how}>Read a chapter. Choose what you do. The next chapter is written for you.</p>
            </div>
            <ul className={styles.shelf} aria-label="Who you could be tonight">
              {shelf.map((p) => (
                <li key={p.slug} data-open={p === now || undefined} style={{ ...bandStyle(p, p === now), "--short": bindingOf(p.slug, p.cloth)?.short ?? 0 } as CSSProperties}>
                  {p === now ? (
                    <div className={styles.open} ref={opened} tabIndex={-1} role="group" aria-label={`${p.who} ${p.where}: ${p.title}`}>
                      <div className={styles.words}>
                        {p.name && p.who !== p.name ? <p className={styles.name}>{p.name}</p> : null}
                        <p className={styles.now}>{p.now}</p>
                        <div className={styles.acts}>
                          {p.card ? (
                            <OpenBook title={p.card} open={p.act}>
                              <Link href={`/t/${p.slug}`} className="textlink">
                                See the back cover
                              </Link>
                            </OpenBook>
                          ) : (
                            <Link href={p.href} className="button">
                              {p.act}
                            </Link>
                          )}
                        </div>
                        <p className={styles.from}>
                          <b>{p.title}</b>
                          {p.card ? `, ${lengthNote(p.card.length, p.card.chapters)}` : ". Chapter one needs no account"}.
                        </p>
                      </div>
                      <div className={styles.picture} data-stamped={bindingOf(p.slug, p.cloth)?.border ? "" : undefined}>
                        {p.picture ? <CoverPicture src={p.picture.src} alt={p.picture.alt} unoptimized={p.picture.unoptimized} sizes="(max-width: 900px) 100vw, 36vw" priority={p === lead} fallback={null} /> : null}
                      </div>
                    </div>
                  ) : (
                    <button type="button" className={styles.spine} onClick={() => pull(p)} aria-label={`${p.opens ? "Open" : "Be"} ${p.who} ${p.where}: ${p.title}`}>
                      <span>
                        <b>{p.who}</b>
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
