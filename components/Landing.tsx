import Image from "next/image";
import Link from "next/link";
import { SPREAD, type Run } from "@/lib/landing";
import type { FirstChoice } from "@/src/story/prepared";
import { bandStyle, Cover, lightInk, type CoverTitle } from "./Cover";
import { CoverPicture } from "./CoverPicture";
import { FirstMove } from "./FirstMove";
import { Masthead } from "./Masthead";
import styles from "./Landing.module.css";

export type LandingCover = { title: CoverTitle; href: string; kind: string; note: string };
/** The title a visitor with no account can read the first chapter of: its slug and the title as readers see it. */
export type LandingPreview = { slug: string; title: string };

/** `lead` is the title whose cover the first screen is built as (none, and that screen is plain board), and `choices` are the ones its first chapter ends on. */
type Props = {
  lead?: (CoverTitle & { world?: string }) | null;
  choices?: FirstChoice[];
  covers: LandingCover[];
  preview: LandingPreview | null;
  signUpOpen: boolean;
  picks?: LandingCover[];
};

/** The covers the front page's row shows: three, as DESIGN.md asks. */
const COVERS = 3;

/**
 * The signed-out front page. Its first screen is a cover that says what ifstori does in one line and lets a visitor do it: one story's
 * hook and the real choices its first chapter ends on. Below it, three covers, a book beside the story written from it, and authors.
 */
export function Landing({ lead = null, choices = [], covers, preview, signUpOpen, picks = [] }: Props) {
  const account = signUpOpen ? { href: "/sign-up", label: "Make an account" } : { href: "/sign-in", label: "Sign in" };
  const chapter = preview ? `/t/${preview.slug}/first` : null;
  const moves = chapter && lead?.slug === preview?.slug ? choices : [];
  const band = lead ? { style: bandStyle(lead), "data-lead": lead.genre, "data-ink": lightInk(lead) ? "light" : undefined } : {};
  const question = lead ? <p className={styles.leadLine}>{lead.question}</p> : null;
  // The story the page opens on is not offered again in the row under it.
  const others = covers.filter((c) => c.title.slug !== lead?.slug);
  const shown = picks.length ? picks : others.slice(0, COVERS);
  return (
    <>
      <div className={styles.topBand} {...band}>
        <Masthead />
      </div>
      <main id="main">
        <section className={styles.hero} aria-labelledby="landing-h1" {...band}>
          {lead ? (
            <div className={styles.leadPicture}>
              {lead.cover?.src ? (
                <CoverPicture src={lead.cover.src} alt={lead.cover.alt} unoptimized={lead.cover.unoptimized} sizes="100vw" priority fallback={question} />
              ) : (
                question
              )}
            </div>
          ) : null}
          <div className={styles.heroIn}>
            <h1 className={styles.display} id="landing-h1">
              <span>Read a chapter.</span> <span>Choose what happens next.</span>
            </h1>
            {lead && preview && chapter ? (
              <div className={styles.moment}>
                <p className={styles.hook}>{lead.hook}</p>
                <p className={styles.entry}>
                  <b>{preview.title}</b>
                  {lead.world ? `, a story in the world of ${lead.world}` : ""}. Chapter one needs no account.
                </p>
              </div>
            ) : (
              <p className={styles.hook}>A story written for you, in the world of a real book.{signUpOpen ? "" : " Sign-up is closed for now. Sign in to begin."}</p>
            )}
            {moves.length ? null : (
              <div className={styles.actions}>
                <Link className="button" href={chapter ?? account.href}>
                  {preview ? `Read chapter one of ${preview.title}` : account.label}
                </Link>
              </div>
            )}
          </div>
          {chapter && moves.length ? <FirstMove chapter={chapter} choices={moves} /> : null}
        </section>

        {shown.length ? (
          <section className={styles.tonight} aria-labelledby="tonight-h">
            <div className={styles.head}>
              <h2 id="tonight-h">{picks.length ? "Start with these stories" : "Tonight’s stories"}</h2>
              <Link className="textlink" href={account.href}>
                {account.label}
              </Link>
            </div>
            <CoverShelf covers={shown} />
          </section>
        ) : null}

        <section className={styles.spreadWrap} aria-labelledby="spread-h">
          <h2 id="spread-h">The world is a real book’s. The story is yours.</h2>
          <div className={styles.spread}>
            <Page page={SPREAD.book} />
            <Page page={SPREAD.story} letter={SPREAD.story.letter} />
          </div>
          <p className={styles.spreadCaption}>
            <span className={styles.fromBook}>In the book</span> <span className={styles.added}>New to the story</span> {SPREAD.caption}
          </p>
        </section>

        <section className={styles.authors} id="authors" aria-labelledby="authors-h">
          <div className={styles.authorsIn}>
            <h2 id="authors-h">Have a book of your own?</h2>
            <div>
              <p className={styles.authorsLede}>
                <strong>Authors join by invitation.</strong> Your book is read into a world, and readers can have stories set in it. It stays private until you publish it.
              </p>
              <div className={styles.authorsActions}>
                <Link className={`button ${styles.light}`} href="/sign-in?next=%2Fworlds%2Fnew">
                  Sign in
                </Link>
                <p>Invited? Open the link you were sent.</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.colophonWrap}>
        <div className={styles.colophon}>
          <div className={styles.id}>
            <Image src="/logo.svg" alt="ifstori" width={96} height={36} unoptimized />
            <p>Every book an edition of one.</p>
          </div>
          <p className={styles.who}>
            <b>Who writes it?</b> A language model writes each chapter from a plan it cannot change. The world, built from the book, keeps the story true to it.
          </p>
          <nav aria-label="More">
            <Link href="/sign-in">Sign in</Link>
            {signUpOpen ? <Link href="/sign-up">Make an account</Link> : null}
            <a href="#authors">Bring your book, by invitation</a>
          </nav>
        </div>
      </footer>
    </>
  );
}

function CoverShelf({ covers }: { covers: LandingCover[] }) {
  return (
    <ol className={styles.shelf}>
      {covers.map((c) => (
        <li key={c.title.slug}>
          <Link href={c.href} className={styles.coverLink}>
            <Cover title={c.title} heading="h3" sizes="(max-width: 700px) 78vw, 30vw" />
          </Link>
          <p className={styles.coverNote}>
            <b>{c.kind}</b>
            <small>{c.note}</small>
          </p>
        </li>
      ))}
    </ol>
  );
}

function Runs({ runs }: { runs: readonly Run[] }) {
  return (
    <p>
      {runs.map((r, i) =>
        r.mark ? (
          <span key={i} className={r.mark === "book" ? styles.fromBook : styles.added}>
            {r.text}
            <span className="visually-hidden">{r.mark === "book" ? " (in the book)" : " (added by the story)"}</span>
          </span>
        ) : (
          r.text
        ),
      )}
    </p>
  );
}

function Page({ page, letter }: { page: { label: string; source: string; paragraphs: readonly (readonly Run[])[] }; letter?: string }) {
  return (
    <div className={styles.page}>
      <p className={styles.tag}>{page.label}</p>
      <p className={styles.source}>{page.source}</p>
      <div className={styles.text}>
        {page.paragraphs.map((runs, i) => (
          <Runs key={i} runs={runs} />
        ))}
        {letter ? <p className={styles.letter}>{letter}</p> : null}
      </div>
    </div>
  );
}
