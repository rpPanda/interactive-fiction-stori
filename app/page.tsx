import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Colophon } from "@/components/Colophon";
import { Landing } from "@/components/Landing";
import { Masthead } from "@/components/Masthead";
import { ShelfFilters } from "@/components/ShelfFilters";
import { Shelf, type ShelfTitle } from "@/components/Shelf";
import { Welcome } from "@/components/Welcome";
import { YourBooksLink } from "@/components/YourBooksLink";
import { GENRES } from "@/lib/catalogue";
import { filterShelfTitles, genreFilterOptions, lengthFilterOptions, shelfFilterState, shelfTagOptions, tagsForRating } from "@/lib/shelf-filter";
import { coverOf, FOR, lengthNote, planningTime, sourceLine } from "@/lib/titles";
import "@/lib/font-faces.css";
import { getSessionUser } from "@/src/auth/session";
import { siteSigninRequired } from "@/src/auth/site";
import { platesFor } from "@/src/plates";
import { cardOf } from "@/src/story/card";
import { landingData } from "@/src/story/front";
import { storyDb } from "@/src/story/service";
import { nightOf, readyWorldsWithTitles, tonightsTitles } from "@/src/story/titles";
import styles from "./front.module.css";

const NIGHT = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });

type SearchParams = Record<string, string | string[] | undefined>;

export default function TonightsTitles({ searchParams = Promise.resolve({}) }: { searchParams?: Promise<SearchParams> }) {
  return (
    <Suspense fallback={<Masthead account={false} />}>
      <Tonight searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Where a visitor starts. When the site needs an account to read (SITE_SIGNIN_REQUIRED), someone not signed in is shown what
 * ifstori is (the proxy lets this one page through for them, and only the cookie's signature is checked there, so the real
 * session is read here); everyone else, and every visitor when reading is open, gets tonight's shelf. The shelf and the
 * worlds are read per request: the titles change with the night and with what has been made.
 */
async function Tonight({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await connection();
  const user = await getSessionUser();
  if (siteSigninRequired() && !user) return <Landing {...await landingData(storyDb(), new Date())} />;
  const now = new Date();
  const db = storyDb();
  const [tonight, worlds, query] = await Promise.all([tonightsTitles(db, now), readyWorldsWithTitles(db), searchParams]);
  const filters = shelfFilterState(tonight, query);
  const matchingTonight = filterShelfTitles(tonight, filters);
  const emptyState = tonight.length === 0 ? <p>No stories are ready tonight. Come back soon.</p> : undefined;
  const worldOptions = Array.from(new Map(tonight.map(({ world }) => [world.slug, world.name] as const)), ([value, label]) => ({ value, label }));
  const tagOptions = shelfTagOptions(tonight, filters);
  const plates = await platesFor(db, tonight);
  const titles: ShelfTitle[] = matchingTonight.map((t) => {
    const card = cardOf(t, plates[t.slug]);
    return {
      ...coverOf(card),
      planId: t.planId,
      world: t.world,
      tags: tagsForRating(t.tags, t.rating),
      href: `/t/${card.slug}`,
      kind: `${GENRES[card.genre].label} · ${card.world.name}`,
      note: lengthNote(card.length, card.chapters),
    };
  });

  return (
    <>
      <Masthead aside={<YourBooksLink />}>
        <h1>Tonight’s titles</h1>
        <span>{NIGHT.format(new Date(`${nightOf(now).date}T12:00:00Z`))}</span>
      </Masthead>
      <main>
        <Shelf
          titles={titles}
          label="Tonight’s titles"
          inProgress="browser"
          save={Boolean(user)}
          welcome={<Welcome />}
          emptyState={emptyState}
          filters={
            tonight.length ? (
              <ShelfFilters
                filters={filters}
                genres={genreFilterOptions}
                lengths={lengthFilterOptions}
                worlds={worldOptions}
                tagOptions={tagOptions}
                resultCount={titles.length}
              />
            ) : null
          }
        />

        {worlds.length ? (
          <section className={styles.worlds} aria-labelledby="worlds">
            <div className={styles.head}>
              <h2 id="worlds">Or start your own, in a world</h2>
              <p>
                Each world was built from a book, and its stories keep to it. Open one to read what is ready there, or ask for a story planned for you alone: a short story takes{" "}
                {planningTime("short")} before its first chapter is ready, and a novel takes {planningTime("novel")}.
              </p>
            </div>
            <ul className={styles.list}>
              {worlds.map((w) => {
                const source = sourceLine(w.name, w.book, w.author);
                const about = w.setting ?? w.summary;
                return (
                  <li key={w.id}>
                    <Link href={`/w/${w.slug}`} className={styles.world}>
                      <div>
                        <h3 className={styles.name}>{w.name}</h3>
                        {source ? <p className={styles.from}>{source}</p> : null}
                        {about ? <p className={styles.about}>{about}</p> : null}
                      </div>
                      <p className={styles.meta}>
                        <b>{w.titles === 0 ? "No stories ready yet" : `${w.titles} ${w.titles === 1 ? "story" : "stories"} ready`}</b>
                        <span>{FOR[w.rating]}</span>
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </main>
      <Colophon />
    </>
  );
}
