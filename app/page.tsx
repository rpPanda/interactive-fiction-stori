import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Colophon } from "@/components/Colophon";
import { KeptPlace } from "@/components/KeptPlace";
import { Landing } from "@/components/Landing";
import { Masthead } from "@/components/Masthead";
import { Paper } from "@/components/Paper";
import { ShelfFilters } from "@/components/ShelfFilters";
import { Shelf, type ShelfTitle } from "@/components/Shelf";
import { Welcome } from "@/components/Welcome";
import { WorldPicture } from "@/components/WorldPicture";
import { YouAre } from "@/components/YouAre";
import { YourBooksLink } from "@/components/YourBooksLink";
import { GENRES } from "@/lib/catalogue";
import { activeFilterCount, filterShelfTitles, genreFilterOptions, lengthFilterOptions, shelfFilterHref, shelfFilterState, shelfTagOptions, shownCount, tagsForRating } from "@/lib/shelf-filter";
import { coverOf, FOR, lengthNote, type Person } from "@/lib/titles";
import { getSessionUser } from "@/src/auth/session";
import { siteSigninRequired } from "@/src/auth/site";
import { openedBooks } from "@/src/library/store";
import { platesFor } from "@/src/plates";
import { cardOf, personOf } from "@/src/story/card";
import { landingData, PEOPLE } from "@/src/story/front";
import { storyDb } from "@/src/story/service";
import { listedTitles, nightOf, readyWorldsWithTitles, tonightsTitles } from "@/src/story/titles";
import { worldLook } from "./w/[world]/look";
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

/** The most worlds the front page shows; the rest are a search away. */
const WORLDS = 6;
/** A search shows this many titles and worlds at first; "Show more" adds that many again. */
const TITLES_PAGE = 30;
const WORLDS_PAGE = 12;

/**
 * Where a visitor starts. When the site needs an account to read (SITE_SIGNIN_REQUIRED), someone not signed in is shown what
 * ifstori is (the proxy lets this one page through for them, and only the cookie's signature is checked there, so the real
 * session is read here); everyone else, and every visitor when reading is open, gets tonight's books
 * as people to be (YouAre) and the worlds. Searching (`?find=1`, or any filter), and a night with nothing new left, is the covers instead.
 * All of it is read per request: the titles change with the night and with what has been made.
 */
async function Tonight({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await connection();
  const user = await getSessionUser();
  if (siteSigninRequired() && !user) return <Landing {...await landingData(storyDb(), new Date())} />;
  const now = new Date();
  const db = storyDb();
  const listed = await listedTitles(db);
  const [tonight, worlds, query, mine] = await Promise.all([tonightsTitles(db, now, listed), readyWorldsWithTitles(db, listed), searchParams, user ? openedBooks(db, user.id) : null]);
  const filters = shelfFilterState(tonight, query);
  const finding = "find" in query || activeFilterCount(filters) > 0;
  const matching = filterShelfTitles(tonight, filters);
  const titleCount = finding ? shownCount(query.show, TITLES_PAGE) : matching.length;
  const shownTitles = matching.slice(0, titleCount);
  const worldCount = shownCount(query.showWorlds, WORLDS_PAGE);
  // Tonight's titles take turns by world, so the worlds whose turn comes first are tonight's worlds.
  const turn = new Map([...new Set(tonight.map((t) => t.world.id))].map((id, i) => [id, i]));
  const open = worlds.toSorted((a, b) => (turn.get(a.id) ?? Infinity) - (turn.get(b.id) ?? Infinity) || 0).slice(0, finding ? worldCount : WORLDS);
  // The front page sorts its titles by picture, so it reads them all; a search reads only the covers and worlds it draws.
  const toPlate = finding ? tonight.filter((t) => shownTitles.includes(t) || open.some((w) => w.id === t.world.id)) : tonight;
  const plates = await platesFor(db, toPlate);
  const unread = tonight.filter((t) => !mine?.slugs.has(t.slug));
  // The window opens as somebody with a picture.
  const pictured = finding ? [] : unread.toSorted((a, b) => Number(Boolean(plates[b.slug])) - Number(Boolean(plates[a.slug])));
  const [first, ...others] = [...pictured.slice(0, 1), ...unread.filter((t) => t !== pictured[0])].slice(0, finding ? 0 : PEOPLE).map((t): Person => ({ ...personOf(t, plates[t.slug]), card: cardOf(t, plates[t.slug]) }));
  const titles: ShelfTitle[] = shownTitles
    .map((t) => {
      const card = cardOf(t, plates[t.slug]);
      return {
        ...coverOf(card),
        planId: t.planId,
        world: t.world,
        tags: tagsForRating(t.tags, t.rating),
        href: `/t/${card.slug}`,
        kind: `${GENRES[card.genre].label}, ${lengthNote(card.length, card.chapters)}`,
        note: card.world.name,
      };
    });
  const cards = await Promise.all(
    open.map(async (w) => {
      const own = tonight.filter((t) => t.world.id === w.id);
      // The open book's picture is already on the page.
      const drawn = own.filter((t) => plates[t.slug]);
      const shown = drawn.find((t) => t.slug !== first?.slug) ?? drawn[0];
      return { ...w, look: await worldLook(db, w.id), picture: shown ? plates[shown.slug] : null, line: own[0]?.firstSentence ?? null };
    }),
  );
  const night = NIGHT.format(new Date(`${nightOf(now).date}T12:00:00Z`));

  const masthead = (
    <Masthead
      aside={
        <>
          <Link href="/?find=1" className={`textlink ${styles.find}`}>
            Find a story
          </Link>
          <YourBooksLink />
        </>
      }
    >
      <KeptPlace kept={mine?.reading ?? null} />
    </Masthead>
  );
  // "Show more" keeps the filters and the other count; a changed filter starts again from the first page.
  const showHref = (show: number, showWorlds: number) => {
    const params = new URLSearchParams(shelfFilterHref(filters).slice(2));
    // A search of tag words alone has no filter in its address to say a search is open.
    params.set("find", "1");
    params.set("show", String(show));
    params.set("showWorlds", String(showWorlds));
    return `/?${params}`;
  };
  const moreTitles =
    shownTitles.length < matching.length ? (
      <Link href={showHref(titleCount + TITLES_PAGE, worldCount)} scroll={false} className="textlink">
        Show more titles
      </Link>
    ) : undefined;
  const walk = cards.length ? (
          <section className={styles.worlds} aria-labelledby="worlds">
            <h2 id="worlds">Or walk into a world</h2>
            {open.length < worlds.length && !finding ? (
              <Link href="/?find=1#worlds" className="textlink">
                All {worlds.length} worlds
              </Link>
            ) : null}
            <ul className={styles.list}>
              {cards.map((w) => (
                <li key={w.id}>
                  <Link href={`/w/${w.slug}`} className={styles.world}>
                    <Paper look={w.look} className={styles.card}>
                      <div className={styles.view}>
                        <WorldPicture picture={w.picture} line={w.line} cloth={w.cloth} slug={w.slug} sizes="(max-width: 700px) 92vw, 30vw" />
                      </div>
                      <div className={styles.words}>
                        <h3>{w.name}</h3>
                        {w.author ? <p>{w.author}</p> : null}
                        <p className={styles.meta}>
                          {w.titles === 0 ? "No stories ready yet" : `${w.titles} ${w.titles === 1 ? "story" : "stories"} ready`}. {FOR[w.rating]}.
                        </p>
                      </div>
                    </Paper>
                  </Link>
                </li>
              ))}
            </ul>
            {open.length < worlds.length && finding ? (
              <p className={styles.moreWorlds}>
                <Link href={showHref(titleCount, worldCount + WORLDS_PAGE)} scroll={false} className="textlink">
                  Show more worlds
                </Link>
              </p>
            ) : null}
          </section>
        ) : null;

  if (first)
    return (
      <>
        <YouAre people={[first, ...others]} masthead={masthead}>
          <p className={styles.all}>
            <Link href="/?find=1" className="textlink">
              All of tonight’s stories
            </Link>
          </p>
          {walk}
        </YouAre>
        <Colophon />
      </>
    );
  return (
    <>
      {masthead}
      <main id="main">
        <div className={styles.head}>
          <h1>{finding ? "Find a story" : "Tonight’s titles"}</h1>
          <p>{night}</p>
          {finding ? null : (
            <Link href="/?find=1" className={`textlink ${styles.findHere}`}>
              Find a story
            </Link>
          )}
        </div>
        <Shelf
          titles={titles}
          label="Tonight’s titles"
          inProgress={finding ? null : "browser"}
          save={Boolean(user)}
          small
          grid={finding}
          more={moreTitles}
          welcome={<Welcome />}
          emptyState={tonight.length === 0 ? <p>No stories are ready tonight. Come back soon.</p> : undefined}
          filters={
            finding && tonight.length ? (
              <ShelfFilters
                filters={filters}
                genres={genreFilterOptions}
                lengths={lengthFilterOptions}
                worlds={Array.from(new Map(tonight.map(({ world }) => [world.slug, world.name] as const)), ([value, label]) => ({ value, label }))}
                tagOptions={shelfTagOptions(tonight, filters)}
                resultCount={matching.length}
              />
            ) : null
          }
        />
        {walk}
      </main>
      <Colophon />
    </>
  );
}
