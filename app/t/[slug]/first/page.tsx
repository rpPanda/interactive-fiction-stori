import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { YourBooksLink } from "@/components/YourBooksLink";
import { currentViewer } from "@/src/auth/access";
import { getSessionUser } from "@/src/auth/session";
import { siteSigninRequired } from "@/src/auth/site";
import { worldAccess } from "@/src/publishing/visibility";
import { preparedFirstChapter } from "@/src/story/prepared";
import { storyDb } from "@/src/story/service";
import { titleBySlug } from "@/src/story/titles";
import styles from "./first.module.css";

export const metadata: Metadata = { title: "The first chapter" };

export default function FirstChapter({ params }: PageProps<"/t/[slug]/first">) {
  return (
    <Suspense fallback={<Masthead aside={<YourBooksLink />} />}>
      <Chapter params={params} />
    </Suspense>
  );
}

/**
 * The first chapter a shelf title was prepared with, read as it stands. Nothing here begins, writes or generates a story, so a
 * visitor with no account may read it; the rest of the book needs one, and the page says so where the next chapter would be.
 */
async function Chapter({ params }: Pick<PageProps<"/t/[slug]/first">, "params">) {
  await connection();
  const { slug } = await params;
  const db = storyDb();
  const viewer = await currentViewer();
  const title = await titleBySlug(db, slug, { readerId: viewer.readerId });
  if (!title || !worldAccess(viewer, title.world.gate)) notFound();
  const paragraphs = await preparedFirstChapter(db, title.planId);
  if (!paragraphs) notFound();
  const signedOut = siteSigninRequired() && !(await getSessionUser());
  const backCover = `/t/${slug}`;

  return (
    <>
      <Masthead aside={<YourBooksLink />}>
        <span>Chapter one</span>
      </Masthead>
      <main className={styles.page}>
        <article className={styles.chapter} aria-label={`${title.title}, chapter one`}>
          <h1 className={styles.title}>{title.title}</h1>
          <p className={styles.number}>Chapter one</p>
          {paragraphs.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </article>
        <div className={styles.after}>
          {signedOut ? (
            <>
              <p>The next chapter is written as you choose, so it needs an account.</p>
              <div className={styles.actions}>
                <Link href={`/sign-up?next=${encodeURIComponent(backCover)}`} className="button">
                  Sign up to go on
                </Link>
                <Link href={`/sign-in?next=${encodeURIComponent(backCover)}`} className="textlink">
                  Sign in
                </Link>
                <Link href={backCover} className="textlink">
                  Back to the back cover
                </Link>
              </div>
            </>
          ) : (
            <div className={styles.actions}>
              <Link href={backCover} className="textlink">
                Back to the back cover
              </Link>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
