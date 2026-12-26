import Link from "next/link";
import { Cover } from "@/components/Cover";
import { GENRES } from "@/lib/catalogue";
import { coverOf, lengthNote, type TitleCard } from "@/lib/titles";
import { OpenBook } from "./t/[slug]/OpenBook";
import styles from "./front.module.css";

/** One new book, already open: its cover to the edges of the screen, facing how its first chapter begins and the way on. */
export function Lead({ title: t, chapter, opening }: { title: TitleCard; chapter: string | null; opening: string[] }) {
  const back = `/t/${t.slug}`;
  return (
    <section className={styles.lead} aria-labelledby="lead">
      <Link href={back} className={styles.leadCover} data-front="" aria-label={`${t.title}. ${t.hook} Read the back cover.`}>
        <Cover title={coverOf(t)} heading="p" priority sizes="(max-width: 760px) 100vw, 44vw" />
      </Link>
      <div className={styles.leadPage}>
        <h2 className={styles.chapter} id="lead">
          <span>Chapter one</span>
          <b>{chapter ?? t.title}</b>
        </h2>
        <div className={styles.opening}>
          {opening.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <div className={styles.leadOn}>
          <div className={styles.leadActions}>
            <OpenBook title={t} open="Read on">
              <Link href={back} className="textlink">
                See the back cover
              </Link>
            </OpenBook>
          </div>
          <p>
            {GENRES[t.genre].label}, {lengthNote(t.length, t.chapters)}. Set in {t.world.name}.
          </p>
        </div>
      </div>
    </section>
  );
}
