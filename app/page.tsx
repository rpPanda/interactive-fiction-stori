import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { preload } from "react-dom";
import { Board } from "@/components/Board";
import { Colophon } from "@/components/Colophon";
import { KeptPlace } from "@/components/KeptPlace";
import { Landing } from "@/components/Landing";
import { Masthead } from "@/components/Masthead";
import { Paper } from "@/components/Paper";
import { ShelfFilters } from "@/components/ShelfFilters";
import { Shelf, type ShelfTitle } from "@/components/Shelf";
import { Welcome } from "@/components/Welcome";
import { WorldPicture } from "@/components/WorldPicture";
import { YourBooksLink } from "@/components/YourBooksLink";
import { GENRES } from "@/lib/catalogue";
import type { Kit } from "@/lib/kit";
import { lookFontFiles } from "@/lib/look";
import { activeFilterCount, filterShelfTitles, genreFilterOptions, lengthFilterOptions, shelfFilterState, shelfTagOptions, tagsForRating } from "@/lib/shelf-filter";
import { coverOf, lengthNote, type TitleCard } from "@/lib/titles";
import { currentViewer } from "@/src/auth/access";
import { getSessionUser } from "@/src/auth/session";
import { siteSigninRequired } from "@/src/auth/site";
import type { Db } from "@/src/db";
import { openedBooks } from "@/src/library/store";
import { platesFor, type Plate } from "@/src/plates";
import { cardOf } from "@/src/story/card";
import { landingData } from "@/src/story/front";
import { previewOf } from "@/src/story/prepared";
import { storyDb } from "@/src/story/service";
import { listedTitles, nightOf, readyWorldsWithTitles, tonightsTitles, type Title } from "@/src/story/titles";
import { Lead } from "./Lead";
import { worldLook } from "./w/[world]/look";
import { excerpt } from "./w/[world]/rules";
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

/** The masthead's ground: the open book's top band, or with no book open the greyboard. */
function Top({ lead, children }: { lead: TitleCard | null; children: ReactNode }) {
  if (!lead) return children;
  return (
    <Board of={lead} strip={Boolean(coverOf(lead).cover?.src)}>
      {children}
    </Board>
  );
}

/** The most covers and worlds the front page shows; the rest are a search away. */
const COVERS = 5;
const WORLDS = 3;

/** About how much of its first chapter the open book shows: a sentence or two, to be read at a glance. */
const OPENING_WORDS = 45;

/** How many of tonight's titles are tried for the open book before the page goes without one. */
const LEADS = 4;

/** The book the page opens at: the first of these whose opening the reader may read, one with a picture before one without. */
async function leadOf(db: Db, unread: Title[], plates: Record<string, Plate | null>): Promise<{ title: TitleCard; look: Kit | null; opening: string } | null> {
  const viewer = await currentViewer();
  const pictured = unread.toSorted((a, b) => Number(Boolean(plates[b.slug])) - Number(Boolean(plates[a.slug])));
  for (const t of pictured.slice(0, LEADS)) {
    const preview = await previewOf(db, t.slug, viewer, t);
    if (preview) return { title: cardOf(t, plates[t.slug]), look: await worldLook(db, t.world.id), opening: excerpt(preview.paragraphs[0] ?? "", OPENING_WORDS) };
  }
  return null;
}

/**
 * Where a visitor starts. When the site needs an account to read (SITE_SIGNIN_REQUIRED), someone not signed in is shown what
 * ifstori is (the proxy lets this one page through for them, and only the cookie's signature is checked there, so the real
 * session is read here); everyone else, and every visitor when reading is open, gets a new book open at its first page, the rest of
 * tonight's under it and the worlds. Searching (`?find=1`, or any filter) is the same page with the search in the open book's place.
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
  const plates = await platesFor(db, tonight);
  const unread = tonight.filter((t) => !mine?.slugs.has(t.slug));
  const lead = finding ? null : await leadOf(db, unread, plates);
  if (lead?.look) for (const href of lookFontFiles(lead.look)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  // A search looks through everything; otherwise the shelf is what they have not begun, unless that leaves nothing on it.
  const titles: ShelfTitle[] = filterShelfTitles(finding || unread.length < 2 ? tonight : unread, filters)
    .filter((t) => t.slug !== lead?.title.slug)
    .slice(0, finding ? undefined : COVERS)
    .map((t) => {
      const card = cardOf(t, plates[t.slug]);
      return {
        ...coverOf(card),
        planId: t.planId,
        world: t.world,
        tags: tagsForRating(t.tags, t.rating),
        href: `/t/${card.slug}`,
        kind: finding ? `${GENRES[card.genre].label}, ${lengthNote(card.length, card.chapters)}` : `${GENRES[card.genre].label} · ${card.world.name}`,
        note: finding ? card.world.name : null,
      };
    });
  // Tonight's titles take turns by world, so the worlds whose turn comes first are tonight's worlds.
  const turn = new Map([...new Set(tonight.map((t) => t.world.id))].map((id, i) => [id, i]));
  const open = worlds.toSorted((a, b) => (turn.get(a.id) ?? Infinity) - (turn.get(b.id) ?? Infinity) || 0).slice(0, finding ? undefined : WORLDS);
  const cards = await Promise.all(
    open.map(async (w) => {
      const own = tonight.filter((t) => t.world.id === w.id);
      // The open book's picture is already on the page.
      const pictured = own.filter((t) => plates[t.slug]);
      const shown = pictured.find((t) => t.slug !== lead?.title.slug) ?? pictured[0];
      return { ...w, look: await worldLook(db, w.id), picture: shown ? plates[shown.slug] : null, line: own[0]?.firstSentence ?? null };
    }),
  );
  const night = NIGHT.format(new Date(`${nightOf(now).date}T12:00:00Z`));

  return (
    <>
      <Top lead={lead?.title ?? null}>
        <Masthead
          aside={<YourBooksLink />}
        >
          <KeptPlace kept={mine?.reading ?? null} />
        </Masthead>
      </Top>
      <main id="main">
        {lead ? (
          <Paper look={lead.look}>
            <h1 className="visually-hidden">Tonight’s titles</h1>
            <Lead {...lead} />
          </Paper>
        ) : null}
        <div className={styles.head}>
          {lead ? <h2>Also tonight</h2> : <h1>{finding ? "Find a story" : "Tonight’s titles"}</h1>}
          {lead ? null : <p>{night}</p>}
          {finding ? null : (
            <Link href="/?find=1" className="textlink">
              Find a story
            </Link>
          )}
        </div>
        <Shelf
          titles={titles}
          label={lead ? "More of tonight’s titles" : "Tonight’s titles"}
          inProgress={finding ? null : "browser"}
          save={finding && Boolean(user)}
          small
          welcome={lead ? null : <Welcome />}
          emptyState={tonight.length === 0 ? <p>No stories are ready tonight. Come back soon.</p> : undefined}
          filters={
            finding && tonight.length ? (
              <ShelfFilters
                filters={filters}
                genres={genreFilterOptions}
                lengths={lengthFilterOptions}
                worlds={Array.from(new Map(tonight.map(({ world }) => [world.slug, world.name] as const)), ([value, label]) => ({ value, label }))}
                tagOptions={shelfTagOptions(tonight, filters)}
                resultCount={titles.length}
              />
            ) : null
          }
        />

        {cards.length ? (
          <section className={styles.worlds} aria-labelledby="worlds">
            <div className={styles.worldsHead}>
              <h2 id="worlds">Or walk into a world</h2>
              {open.length < worlds.length ? (
                <Link href="/?find=1#worlds" className="textlink">
                  All {worlds.length} worlds
                </Link>
              ) : null}
            </div>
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
                      </div>
                    </Paper>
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
