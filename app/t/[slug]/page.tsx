import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { bandStyle, Cover } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { YourBooksLink } from "@/components/YourBooksLink";
import { TitleTags } from "@/components/TitleTags";
import { GENRES } from "@/lib/catalogue";
import { AGES, coverOf, defaultsLine } from "@/lib/titles";
import { currentViewer } from "@/src/auth/access";
import { getSessionUser } from "@/src/auth/session";
import { signupOpen, siteSigninRequired } from "@/src/auth/site";
import { plateFor } from "@/src/plates";
import { worldAccess } from "@/src/publishing/visibility";
import { cardOf } from "@/src/story/card";
import { titleRobots } from "@/src/story/discovery";
import { previewOf } from "@/src/story/prepared";
import { publicOrigin, sampleMetadata, sharedSample } from "@/src/story/share";
import { storyDb } from "@/src/story/service";
import { titleBySlug } from "@/src/story/titles";
import { CopySampleLink } from "./CopySampleLink";
import { OpenBook } from "./OpenBook";
import styles from "./back-cover.module.css";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/t/[slug]">): Promise<Metadata> {
  await connection();
  const db = storyDb();
  const slug = (await params).slug;
  const metadata = await sampleMetadata(db, slug, "", { title: "The back cover" });
  const robots = await titleRobots(db, slug);
  return robots ? { ...metadata, robots } : metadata;
}

export default async function BackCover({ params }: PageProps<"/t/[slug]">) {
  await connection();
  const slug = (await params).slug;
  const signedOut = siteSigninRequired() && !(await getSessionUser());
  // A visitor with no account sees a title only as its prepared first chapter lets them (previewOf). A title that is missing, private,
  // taken off the shelf or not theirs gets the same answer as any other: sign in, then come back.
  if (signedOut && !(await previewOf(storyDb(), slug, await currentViewer()))) redirect(`/sign-in?next=${encodeURIComponent(`/t/${slug}`)}`);
  return (
    <Suspense fallback={<Masthead aside={<YourBooksLink />} />}>
      <Title slug={slug} signedOut={signedOut} />
    </Suspense>
  );
}

/** A title is read per request: it is on the shelf only while its plan is free and its world is ready. */
async function Title({ slug, signedOut }: { slug: string; signedOut: boolean }) {
  await connection();
  const db = storyDb();
  const viewer = await currentViewer();
  const found = await titleBySlug(db, slug, { readerId: viewer.readerId });
  if (!found || !worldAccess(viewer, found.world.gate)) notFound();
  const t = cardOf(found, await plateFor(db, found));
  const cover = coverOf(t);
  const origin = publicOrigin();
  const sample = origin ? await sharedSample(db, slug) : null;
  const shareUrl = origin && sample ? `${origin}/t/${sample.slug}` : null;

  return (
    <>
      <Masthead band={bandStyle(cover)} aside={<YourBooksLink />}>
        <span>The back cover</span>
      </Masthead>
      <main id="main" className={styles.page}>
        <div className={styles.spread}>
          <div className={styles.front} id="front-cover">
            <Cover title={cover} heading="p" priority sizes="(max-width: 760px) 64vw, 28vw" />
          </div>
          <article className={styles.back} style={bandStyle(cover)} aria-label={`${t.title}, back cover`}>
            <h1 className={styles.question}>{t.question}</h1>
            <p className={styles.stakes}>{t.stakes}</p>
            <p className={styles.blurb}>{t.blurb}</p>

            {t.firstSentence ? (
              <section className={styles.begins} aria-labelledby="begins">
                <h2 id="begins">It begins</h2>
                <blockquote>{t.firstSentence}</blockquote>
              </section>
            ) : null}

            <h2 className={styles.castHeading}>Cast</h2>
            <ul className={styles.cast}>
              {t.viewpoints.map((v) => (
                <li key={v.name}>
                  <span className={styles.name}>{v.name}</span> <span className={styles.part}>{v.about}</span>
                </li>
              ))}
              {t.cast.filter((c) => !t.viewpoints.some((v) => v.name === c.name)).map((c) => (
                <li key={c.name}>
                  <span className={styles.name}>{c.name}</span>{" "}
                  <span className={styles.part}>{c.inWorld ? c.part : `${c.part.replace(/[.\s]+$/, "")}, new to this story`}</span>
                </li>
              ))}
            </ul>

            <dl className={styles.facts}>
              <div>
                <dt>Set in</dt>
                <dd>
                  <Link href={`/w/${t.world.slug}`}>{t.world.name}</Link>
                  {t.book && t.book.toLowerCase() !== t.world.name.toLowerCase() ? `, after ${t.book}` : ""}
                </dd>
              </div>
              <div>
                <dt>Kind</dt>
                <dd>{GENRES[t.genre].label}</dd>
              </div>
              <div>
                <dt>Told</dt>
                <dd>{t.telling}</dd>
              </div>
              <div>
                <dt>Length</dt>
                <dd>{t.chapters} chapters</dd>
              </div>
              <div>
                <dt>For</dt>
                <dd>{AGES[t.rating]}</dd>
              </div>
            </dl>
            <p className={styles.made}>Planned for you, then written chapter by chapter while you read.</p>
          </article>
        </div>
        <div className={styles.open}>
          <TitleTags tags={found.tags} rating={found.rating} className={styles.tags} />
          <p className={styles.terms}>{defaultsLine(t)}</p>
          <div className={styles.actions}>
            {signedOut ? (
              <>
                <Link href={`/t/${t.slug}/first`} className="button">
                  Read the first chapter
                </Link>
                {signupOpen() ? (
                  <Link href={`/sign-up?next=${encodeURIComponent(`/t/${t.slug}`)}`} className="textlink">
                    Sign up to open the book
                  </Link>
                ) : null}
                <Link href={`/sign-in?next=${encodeURIComponent(`/t/${t.slug}`)}`} className="textlink">
                  Sign in to open the book
                </Link>
              </>
            ) : (
              <OpenBook title={t} cover="front-cover" />
            )}
            {shareUrl ? <CopySampleLink url={shareUrl} title={t.title} /> : null}
            <Link href="/" className="textlink">
              Back to tonight’s titles
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
