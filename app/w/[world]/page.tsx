import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { preload } from "react-dom";
import { Board } from "@/components/Board";
import { Cover, type CoverTitle } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { Paper } from "@/components/Paper";
import { WorldPicture } from "@/components/WorldPicture";
import { YourBooksLink } from "@/components/YourBooksLink";
import { GENRES } from "@/lib/catalogue";
import { allowedGenres, genreHasAdultOnlyRoles } from "@/src/story/genres";
import { currentViewer } from "@/src/auth/access";
import { worldAccess, worldListed } from "@/src/publishing/visibility";
import type { Kit } from "@/lib/kit";
import { lookFontFiles } from "@/lib/look";
import { platesFor } from "@/src/plates";
import { viewerDb } from "@/src/viewer/queries";
import { firstSentence, FOR, lengthNote, sourceLine } from "@/lib/titles";
import { Another } from "./Another";
import { bookFacts, worldBySlug, worldPage } from "./data";
import { worldLook } from "./look";
import { excerpt, startAskOf, startCastOf, startExtrasOf } from "./rules";
import styles from "./world.module.css";

export const metadata: Metadata = { title: "A world" };

const NAMES = new Intl.ListFormat("en-GB", { type: "conjunction" });

export default function WorldRoute({ params, searchParams }: PageProps<"/w/[world]">) {
  return (
    <Suspense fallback={<Frame />}>
      <World params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** A world's page: its first screen is a cover in the world's cloth, masthead and all, and the rest is on its paper. */
function Frame({ look = null, cover, children }: { look?: Kit | null; cover?: { of: Pick<CoverTitle, "slug" | "genre" | "cloth">; pictured: boolean; print: ReactNode }; children?: ReactNode }) {
  const masthead = (
    <Masthead
      aside={
        <>
          <Link href="/" className={`textlink ${styles.home}`}>
            Tonight’s titles
          </Link>
          <YourBooksLink />
        </>
      }
    />
  );
  return (
    <Paper look={look} className={styles.world}>
      {cover ? (
        <Board of={cover.of} deep strip={cover.pictured}>
          {masthead}
        </Board>
      ) : (
        masthead
      )}
      <main id="main">
        {cover ? (
          <Board of={cover.of} deep className={styles.front}>
            {cover.print}
          </Board>
        ) : null}
        {children}
      </main>
    </Paper>
  );
}

async function World({ params, searchParams }: { params: PageProps<"/w/[world]">["params"]; searchParams: PageProps<"/w/[world]">["searchParams"] }) {
  await connection();
  const { world: slug } = await params;
  const query = await searchParams;
  const start = startAskOf(query.ask);
  const startTerms = { ...startCastOf(query.cast, query.seat), ...startExtrasOf(query.genre, query.narration) };
  const db = viewerDb();
  const found = await worldBySlug(db, slug);
  if (!found || !worldAccess(await currentViewer(), found.gate)) notFound();
  const [page, look, facts] = await Promise.all([worldPage(db, found.id), worldLook(db, found.id), bookFacts(db, found.id)]);
  if (!page) notFound();
  const genres = await allowedGenres(db, found.id);
  const plates = await platesFor(db, page.titles);
  if (look) for (const href of lookFontFiles(look)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });

  // The world as its stories have it: the first picture any of them has, and the first line of one of them until there is a picture.
  const picture = page.titles.map((t) => plates[t.slug]).find((p) => p) ?? null;
  const line = page.titles[0]?.firstSentence ?? (facts.passage ? excerpt(facts.passage, 40) : null);
  const source = sourceLine(page.name, page.book, page.author);
  const about = page.setting ?? page.summary;
  const invitation = look?.cover?.invitation;

  return (
    <Frame
      look={look}
      cover={{
        of: { slug: page.slug, genre: "mystery", cloth: page.cloth },
        pictured: Boolean(picture),
        print: (
          <>
            <div className={styles.view}>
              <WorldPicture picture={picture} line={line} cloth={page.cloth} slug={page.slug} sizes="100vw" priority />
            </div>
            <header className={styles.name}>
              <h1>{page.name}</h1>
              <div>
                {invitation || about ? <p className={styles.about}>{invitation ?? firstSentence(about!)}</p> : null}
                <p className={styles.source}>
                  {source ? `${source}${facts.publicDomain ? "" : ", shared by its author"}. ` : ""}
                  {FOR[page.rating]}.
                </p>
              </div>
            </header>
          </>
        ),
      }}
    >
      {worldListed(page.gate) ? null : <meta name="robots" content="noindex" />}
      <div className={styles.page}>
        {page.titles.length ? (
          <section aria-labelledby="ready">
            <h2 id="ready">Ready to read</h2>
            <ol className={styles.ready}>
              {page.titles.map((t) => (
                <li key={t.slug}>
                  <Link href={`/t/${t.slug}`} className={styles.coverLink} aria-label={`${t.title}. ${t.hook} Read the back cover.`}>
                    <Cover title={t} picture={plates[t.slug] ?? null} heading="h3" sizes="(max-width: 700px) 62vw, 17rem" />
                  </Link>
                  {t.firstSentence ? <p className={styles.begins}>{t.firstSentence}</p> : null}
                  <p className={styles.caption}>
                    {t.tellingLine}
                    <br />
                    {GENRES[t.genre].label}, {lengthNote(t.length, t.chapters)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        <section className={styles.own} aria-labelledby="own">
          <h2 id="own">{page.titles.length ? "Or have one written for you" : "Have the first one written for you"}</h2>
          <Another world={slug} worldName={page.name} startWith={start} startTerms={startTerms} genres={genres} adultGenres={genres.filter((genre) => genreHasAdultOnlyRoles(genre))} />
        </section>
        <dl className={styles.known}>
          {page.people.length ? (
            <div>
              <dt>You may meet</dt>
              <dd>{NAMES.format(page.people.map((p) => p.name))}</dd>
            </div>
          ) : null}
          {page.places.length ? (
            <div>
              <dt>You may go to</dt>
              <dd>{NAMES.format(page.places.map((p) => p.name))}</dd>
            </div>
          ) : null}
          {page.period ? (
            <div>
              <dt>The time</dt>
              <dd>{firstSentence(page.period)}</dd>
            </div>
          ) : null}
        </dl>
      </div>
    </Frame>
  );
}
