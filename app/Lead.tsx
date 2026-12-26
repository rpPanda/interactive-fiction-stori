import Link from "next/link";
import { Cover } from "@/components/Cover";
import { GENRES } from "@/lib/catalogue";
import { coverOf, lengthNote, type TitleCard } from "@/lib/titles";
import { OpenBook } from "./t/[slug]/OpenBook";
import styles from "./front.module.css";

/** One new book, already open: its cover to the edges of the screen, facing the first thing it says and the way on. */
export function Lead({ title: t, opening }: { title: TitleCard; opening: string }) {
  const back = `/t/${t.slug}`;
  return (
    <section className={styles.lead} aria-labelledby="lead">
      <Link href={back} className={styles.leadCover} data-front="" aria-label={`${t.title}. ${t.hook} Read the back cover.`}>
        <Cover title={coverOf(t)} heading="p" priority sizes="(max-width: 760px) 100vw, 44vw" />
      </Link>
      <div className={styles.leadPage}>
        <h2 className="visually-hidden" id="lead">
          {t.title}, chapter one
        </h2>
        <p className={styles.opening}>{opening}</p>
        <div className={styles.leadActions}>
          <OpenBook title={t} open="Read on">
            <p>Then you choose what happens next.</p>
          </OpenBook>
        </div>
        <p className={styles.leadNote}>
          {GENRES[t.genre].label}, {lengthNote(t.length, t.chapters)}. Set in {t.world.name}.
        </p>
      </div>
    </section>
  );
}
