import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { preload } from "react-dom";
import { Cover } from "@/components/Cover";
import fm from "@/components/FrontMatter.module.css";
import { Masthead } from "@/components/Masthead";
import { genresOffered, GENRES } from "@/lib/catalogue";
import { allowedGenres, genreHasAdultOnlyRoles } from "@/src/story/genres";
import { currentViewer } from "@/src/auth/access";
import { worldAccess, worldListed } from "@/src/publishing/visibility";
import type { Kit } from "@/lib/kit";
import { lookFontFiles, lookStyle, type Look } from "@/lib/look";
import { platesFor, type Plate } from "@/src/plates";
import { viewerDb } from "@/src/viewer/queries";
import { AGES, planningTime, sourceLine } from "@/lib/titles";
import { Another } from "./Another";
import { bookFacts, worldBySlug, worldPage, type WorldPage } from "./data";
import { worldLook } from "./look";
import { excerpt, startAskOf, startCastOf, startExtrasOf, type StartAsk } from "./rules";
import styles from "./world.module.css";
import "@/lib/font-faces.css";

export const metadata: Metadata = { title: "A world" };

export default function WorldRoute({ params, searchParams }: PageProps<"/w/[world]">) {
  return (
    <Suspense fallback={<Frame>{null}</Frame>}>
      <World params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Masthead
        aside={
          <span className={styles.mastLinks}>
            <Link href="/" className="textlink">
              Tonight’s titles
            </Link>
            <Link href="/books" className="textlink">
              Your books
            </Link>
          </span>
        }
      >
        <strong>A world</strong>
        <span>to set a story in</span>
      </Masthead>
      <main className={`${fm.wide} ${styles.page}`}>{children}</main>
    </>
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

  return (
    <Frame>
      {worldListed(page.gate) ? null : <meta name="robots" content="noindex" />}
      <Hero page={page} look={look} facts={facts} genres={genres} />
      <ReadyToRead page={page} slug={slug} plates={plates} start={start} startTerms={startTerms} genres={genres} adultGenres={genres.filter((genre) => genreHasAdultOnlyRoles(genre))} />
      {page.people.length ? (
        <section className={styles.block} aria-labelledby="people">
          <div className={styles.blockHead}>
            <h2 className={styles.sectionTitle} id="people">
              People you may meet
            </h2>
            <p>As the book has them. Most titles add a few people of their own, marked on the back cover.</p>
          </div>
          <ul className={styles.people}>
            {page.people.map((c) => (
              <li key={c.name}>
                <b>{c.name}</b>
                <span>{c.line}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {page.places.length ? (
        <section className={styles.block} aria-labelledby="places">
          <div className={styles.blockHead}>
            <h2 className={styles.sectionTitle} id="places">
              Places
            </h2>
            <p>Where its stories go.</p>
          </div>
          <ul className={styles.places}>
            {page.places.map((p) => (
              <li key={p.name}>
                {p.name}
                <span>{p.line}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Frame>
  );
}

function Hero({ page, look, facts, genres }: { page: WorldPage; look: Look | Kit | null; facts: { publicDomain: boolean; passage: string | null }; genres: string[] }) {
  const lead = page.titles.find((t) => t.firstSentence);
  const proof = !look
    ? null
    : lead?.firstSentence
      ? { running: lead.title, chapter: "Chapter one", text: lead.firstSentence, caption: `How its books are set. The first lines of “${lead.title}”.` }
      : facts.passage
        ? { running: page.book ?? page.name, chapter: null, text: excerpt(facts.passage), caption: `How its books are set. A passage from ${page.book ?? "the book"}.` }
        : null;
  const lede = page.setting ?? page.summary;
  const source = sourceLine(page.name, page.book, page.author);

  return (
    <section className={styles.hero}>
      <div>
        <h1 className={fm.heading}>{page.name}</h1>
        {source ? (
          <p className={styles.source}>
            {source}
            {facts.publicDomain ? "" : ", shared by its author"}
          </p>
        ) : null}
        {lede ? <p className={fm.lede}>{lede}</p> : null}
        {page.period ? <p className={`${fm.lede} ${styles.period}`}>{page.period}</p> : null}
        <dl className={styles.facts}>
          <div>
            <dt>Stories here</dt>
            <dd>{genresOffered(genres)}</dd>
          </div>
          <div>
            <dt>For</dt>
            <dd>{AGES[page.rating]}</dd>
          </div>
          <div>
            <dt>The book</dt>
            <dd>{facts.publicDomain ? "Public domain" : "Shared by its author with the readers they invite"}</dd>
          </div>
        </dl>
      </div>
      {look && proof ? (
        <figure>
          <div className={styles.proof} style={lookStyle(look) as CSSProperties}>
            <p className={styles.running}>
              {proof.running}
            </p>
            <div className={styles.bar} aria-hidden="true" />
            {proof.chapter ? (
              <p className={styles.chapter}>
                {proof.chapter}
              </p>
            ) : null}
            <p className={styles.prose}>
              {proof.text}
            </p>
          </div>
          <figcaption className={styles.proofCaption}>{proof.caption}</figcaption>
        </figure>
      ) : null}
    </section>
  );
}

function ReadyToRead({ page, slug, plates, start, startTerms, genres, adultGenres }: { page: WorldPage; slug: string; plates: Record<string, Plate | null>; start: StartAsk | null; startTerms: ReturnType<typeof startCastOf> & ReturnType<typeof startExtrasOf>; genres: string[]; adultGenres: string[] }) {
  return (
    <>
      {page.titles.length ? (
        <section className={styles.block} aria-labelledby="ready">
          <div className={styles.blockHead}>
            <h2 className={styles.sectionTitle} id="ready">
              Ready to read
            </h2>
            <p>Each title has a story plan. Its chapters are written as you read. Turn a cover over to see what it is about.</p>
          </div>
          <ol className={styles.ready}>
            {page.titles.map((t) => (
              <li key={t.slug}>
                <Link href={`/t/${t.slug}`} className={styles.coverLink} aria-label={`${t.title}. ${t.hook} Read the back cover.`}>
                  <Cover title={t} picture={plates[t.slug] ?? null} heading="h3" sizes="(max-width: 560px) 45vw, 15rem" />
                </Link>
                <p className={styles.caption}>
                  <b>{t.tellingLine}</b>
                  <small>
                    {GENRES[t.genre].label} · {t.chapters} chapters
                  </small>
                </p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <section className={styles.block} aria-labelledby="own">
        <div className={styles.blockHead}>
          <h2 className={styles.sectionTitle} id="own">
            Start your own
          </h2>
          <p>
            {page.titles.length
              ? `A story planned for you alone, set in this world. A short story takes ${planningTime("short")} to plan, a novel ${planningTime("novel")}.`
              : "No stories are waiting in this world yet. Ask for one, and it is planned for you."}
          </p>
        </div>
        <div className={styles.own}>
          <Another world={slug} worldName={page.name} startWith={start} startTerms={startTerms} genres={genres} adultGenres={adultGenres} />
        </div>
      </section>
    </>
  );
}
