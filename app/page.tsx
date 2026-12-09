import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Colophon } from "@/components/Colophon";
import { Masthead } from "@/components/Masthead";
import { Shelf, type ShelfTitle } from "@/components/Shelf";
import { Welcome } from "@/components/Welcome";
import { YourBooksLink } from "@/components/YourBooksLink";
import { coverOf, FOR } from "@/lib/titles";
import { platesFor } from "@/src/plates";
import { cardOf } from "@/src/story/card";
import { storyDb } from "@/src/story/service";
import { nightOf, readyWorldsWithTitles, tonightsTitles, worldSlug } from "@/src/story/titles";
import styles from "./front.module.css";

const NIGHT = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });

export default function TonightsTitles() {
  return (
    <Suspense fallback={<Masthead aside={<YourBooksLink />}><h1>Tonight’s titles</h1></Masthead>}>
      <Tonight />
    </Suspense>
  );
}

/** The shelf and the worlds are read per request: the titles change with the night and with what has been made. */
async function Tonight() {
  await connection();
  const now = new Date();
  const db = storyDb();
  const [tonight, worlds] = await Promise.all([tonightsTitles(db, now), readyWorldsWithTitles(db)]);
  const plates = await platesFor(db, tonight);
  const titles: ShelfTitle[] = tonight.map((t) => {
    const card = cardOf(t, plates[t.slug]);
    return { ...coverOf(card), href: `/t/${card.slug}`, kind: `Mystery · ${card.world.name}`, note: "From about 20 minutes" };
  });

  return (
    <>
      <Masthead aside={<YourBooksLink />}>
        <h1>Tonight’s titles</h1>
        <span>{NIGHT.format(new Date(`${nightOf(now).date}T12:00:00Z`))}</span>
      </Masthead>
      <main>
        {titles.length ? (
          <Shelf titles={titles} label="Tonight’s titles" inProgress="browser" welcome={<Welcome />} />
        ) : (
          <p className={styles.none}>No stories are ready tonight. Come back soon.</p>
        )}

        {worlds.length ? (
          <section className={styles.worlds} aria-labelledby="worlds">
            <div className={styles.head}>
              <h2 id="worlds">The worlds</h2>
              <p>Every title is set in one of these. Each was built from a book, and stories set in it keep to it.</p>
            </div>
            <ul className={styles.list}>
              {worlds.map((w) => (
                <li key={w.id}>
                  <Link href={`/w/${worldSlug(w.name)}`} className={styles.world}>
                    <div>
                      <h3 className={styles.name}>{w.name}</h3>
                      {w.book ? (
                        <p className={styles.from}>
                          From {w.book}
                          {w.author ? `, by ${w.author}` : ""}
                        </p>
                      ) : null}
                      {[w.summary, w.setting].filter(Boolean).map((line) => (
                        <p key={line} className={styles.about}>
                          {line}
                        </p>
                      ))}
                    </div>
                    <p className={styles.meta}>
                      <b>{w.titles === 0 ? "No stories ready yet" : `${w.titles} ${w.titles === 1 ? "story" : "stories"} ready`}</b>
                      <span>{FOR[w.rating]}</span>
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
      <Colophon />
    </>
  );
}
