import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { preload } from "react-dom";
import { worldLook } from "@/app/w/[world]/look";
import { Board } from "@/components/Board";
import { Masthead } from "@/components/Masthead";
import { Paper } from "@/components/Paper";
import { YourBooksLink } from "@/components/YourBooksLink";
import type { Kit } from "@/lib/kit";
import { lookFontFiles } from "@/lib/look";
import { currentViewer } from "@/src/auth/access";
import { getSessionUser } from "@/src/auth/session";
import { signupOpen, siteSigninRequired } from "@/src/auth/site";
import { preparedFirstChoices, previewOf, type FirstChoice as Choice, type Preview } from "@/src/story/prepared";
import { titleRobots } from "@/src/story/discovery";
import { sampleMetadata } from "@/src/story/share";
import { storyDb } from "@/src/story/service";
import { FirstChoice } from "./FirstChoice";
import { OpenIntentLink } from "./OpenIntentLink";
import styles from "./first.module.css";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/t/[slug]/first">): Promise<Metadata> {
  await connection();
  const db = storyDb();
  const slug = (await params).slug;
  const metadata = await sampleMetadata(db, slug, "/first", { title: "The first chapter" });
  const robots = await titleRobots(db, slug);
  return robots ? { ...metadata, robots } : metadata;
}

/**
 * The first chapter a shelf title was prepared with, read as it stands. Nothing here begins, writes or generates a story, so a
 * visitor with no account may read it; the rest of the book needs one, and the page says so where the next chapter would be.
 * A visitor with no account who is not shown the chapter is sent to sign in, whatever the reason (missing, private, not theirs).
 */
export default async function FirstChapter({ params, searchParams }: PageProps<"/t/[slug]/first">) {
  await connection();
  const slug = (await params).slug;
  const signedOut = siteSigninRequired() && !(await getSessionUser());
  const preview = await previewOf(storyDb(), slug, await currentViewer());
  if (!preview) {
    if (signedOut) redirect(`/sign-in?next=${encodeURIComponent(`/t/${slug}`)}`);
    notFound();
  }
  const choices = signedOut ? await preparedFirstChoices(storyDb(), preview.title.planId) : [];
  // A choice pressed on the front page waits, made, at the end of the chapter.
  const brought = choices.length ? (await searchParams)?.choice : undefined;
  const made = choices.find((c) => c.id === brought) ?? null;
  const look = await worldLook(storyDb(), preview.title.world.id);
  if (look) for (const href of lookFontFiles(look)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  return (
    <Suspense fallback={<Masthead aside={<YourBooksLink />} />}>
      <Chapter slug={slug} look={look} preview={preview} choices={choices} made={made} signedOut={signedOut} />
    </Suspense>
  );
}

function Chapter({ slug, look, preview: { title, paragraphs }, choices, made, signedOut }: { slug: string; look: Kit | null; preview: Preview; choices: Choice[]; made: Choice | null; signedOut: boolean }) {
  const backCover = `/t/${slug}`;
  const opening = `${backCover}?open=1`;
  const open = signupOpen();
  const signUp = `/sign-up?next=${encodeURIComponent(opening)}`;
  const signIn = `/sign-in?next=${encodeURIComponent(opening)}`;
  return (
    <Paper look={look} className={styles.paper}>
      <Board of={title} deep strip>
        <Masthead aside={<YourBooksLink />}>
          <span>{title.world.name}</span>
        </Masthead>
      </Board>
      <main id="main" className={styles.page}>
        <article className={styles.chapter} aria-label={`${title.title}, chapter one`}>
          <h1 className={styles.title}>{title.title}</h1>
          <p className={styles.number}>Chapter one</p>
          {paragraphs.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </article>
        <div className={styles.after}>
          {signedOut && choices.length ? (
            <>
              <FirstChoice slug={slug} choices={choices} brought={made} signUp={open ? signUp : null} signIn={signIn} />
              <Link href={backCover} className="textlink">
                Back to the back cover
              </Link>
            </>
          ) : signedOut ? (
            <>
              <p>The next chapter is written as you choose, so it needs an account. A new edition begins at the beginning, so the first choice is yours.</p>
              <div className={styles.actions}>
                {open ? (
                  <OpenIntentLink slug={slug} href={signUp} className="button">
                    Sign up to go on
                  </OpenIntentLink>
                ) : null}
                <OpenIntentLink slug={slug} href={signIn} className={open ? "textlink" : "button"}>
                  Sign in to go on
                </OpenIntentLink>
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
          <p className={styles.made}>Written by AI, from a plan made before you read.</p>
        </div>
      </main>
    </Paper>
  );
}
