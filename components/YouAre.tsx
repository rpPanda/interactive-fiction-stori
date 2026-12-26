"use client";

import Link from "next/link";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { OpenBook } from "@/app/t/[slug]/OpenBook";
import { bindingOf } from "@/lib/cloth";
import { calm } from "@/lib/motion";
import { lengthNote, type Person } from "@/lib/titles";
import { Board } from "./Board";
import { bandStyle } from "./Cover";
import { CoverPicture } from "./CoverPicture";
import styles from "./YouAre.module.css";

/** An article or a preposition never ends a line alone: it is held to the word after it. */
const held = (text: string) => text.replace(/^(\p{L}{1,2}) /u, "$1\u00a0");
const longestWord = (text: string) => Math.max(...text.split(" ").map((w) => w.length));

/** The longest a turn waits for its picture; one slower than this comes in after. */
const PICTURE_WAIT_MS = 500;
const decoded = (img: HTMLImageElement) => Promise.race([img.decode().catch(() => undefined), new Promise((done) => setTimeout(done, PICTURE_WAIT_MS))]);

/** Fetches a person's picture ahead of the turn to them, so the turn has it to show. */
function fetched(p: Person): Promise<unknown> {
  if (!p.picture?.unoptimized) return Promise.resolve();
  const img = new Image();
  img.src = p.picture.src;
  return decoded(img);
}

/**
 * The first screen: who the reader could be tonight, in whose world, and the moment they are in, on that book's cloth beside its picture.
 * The night's other books lie in one row under it, which never moves: choosing one turns the cloth, the words and the picture into it
 * where they stand. `people` has the one to open on first. It holds the page's masthead, which wears the same cloth, and its `main`,
 * in which `children` follow.
 */
export function YouAre({ people, masthead, children }: { people: [Person, ...Person[]]; masthead: ReactNode; children?: ReactNode }) {
  const [now, setNow] = useState(people[0]);
  const stage = useRef<HTMLDivElement>(null);
  const wanted = useRef(now.slug);

  async function become(next: Person) {
    if (next.slug === wanted.current) return;
    wanted.current = next.slug;
    await fetched(next);
    // Another was chosen while this one's picture came.
    if (wanted.current !== next.slug) return;
    const turn = () => {
      flushSync(() => setNow(next));
      // On a phone the books are below the screen they change.
      if (stage.current && stage.current.getBoundingClientRect().top < -innerHeight / 4) stage.current.scrollIntoView({ block: "start", behavior: "instant" });
    };
    if (calm() || !document.startViewTransition) return turn();
    document.startViewTransition(async () => {
      turn();
      const picture = stage.current?.querySelector<HTMLImageElement>("[data-picture] img");
      if (picture) await decoded(picture);
    });
  }

  const who = held(now.who);
  const where = `${held(now.where)}.`;
  return (
    <div ref={stage} className={styles.stage}>
      <Board of={now} deep>
        {masthead}
      </Board>
      <main id="main">
        <Board of={now} deep className={styles.screen}>
          <div className={styles.words} aria-live="polite">
            <h1 className={styles.you} style={{ "--word": Math.max(longestWord(who), longestWord(where)) } as CSSProperties}>
              <span className={styles.say}>{now.opens ? "Tonight, you open" : "Tonight, you are"} </span>
              <span className={styles.who}>{who} </span>
              <span className={styles.where}>{where}</span>
            </h1>
            <p className={styles.now}>{now.now}</p>
            <div className={styles.acts}>
              {now.card ? (
                <OpenBook key={now.slug} title={now.card} open={now.act}>
                  <Link href={`/t/${now.slug}`} className="textlink">
                    See the back cover
                  </Link>
                </OpenBook>
              ) : (
                <Link href={now.href} className="button">
                  {now.act}
                </Link>
              )}
            </div>
            <p className={styles.how}>
              Read a chapter. Choose what you do. The next chapter is written for you.
              <span>
                {now.title}
                {now.card ? `, ${lengthNote(now.card.length, now.card.chapters)}` : ". Chapter one needs no account"}.
              </span>
            </p>
          </div>
          <div className={styles.picture} data-picture="">
            {now.picture ? <CoverPicture key={now.slug} src={now.picture.src} alt={now.picture.alt} unoptimized={now.picture.unoptimized} sizes="(max-width: 900px) 100vw, 46vw" priority fallback={null} /> : null}
          </div>
        </Board>
        {people.length > 1 ? (
          <ul className={styles.books} aria-label="Who you could be tonight" style={bandStyle(now, true)}>
            {people.map((p) => (
              <li key={p.slug} style={bandStyle(p, p === now)}>
                <button
                  type="button"
                  className={styles.book}
                  aria-pressed={p === now}
                  aria-label={`${p.opens ? "Open" : "Be"} ${p.who} ${p.where}: ${p.title}`}
                  data-stamped={bindingOf(p.slug, p.cloth)?.border ? "" : undefined}
                  onPointerEnter={() => void fetched(p)}
                  onFocus={() => void fetched(p)}
                  onClick={() => void become(p)}
                >
                  <span>
                    <b>{p.who}</b>
                    <small>{p.world}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {children}
      </main>
    </div>
  );
}
