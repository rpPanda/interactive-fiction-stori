import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AUTHOR_STEPS, CHOOSE, ENDINGS, ENDINGS_CAPTION, SPREAD, type Run } from "@/lib/landing";
import { bandStyle, Cover, lightInk, type CoverTitle } from "./Cover";
import { CoverPicture } from "./CoverPicture";
import { LandingChoice } from "./LandingChoice";
import { Masthead } from "./Masthead";
import styles from "./Landing.module.css";

export type LandingCover = { title: CoverTitle; href: string; kind: string; note: string };
export type LandingWorld = { name: string; from: string | null; about: string | null; picture: { src: string; alt: string } | null };
/** The title a visitor with no account can read the first chapter of: its slug and the title as readers see it. */
export type LandingPreview = { slug: string; title: string };

/** `lead` is the title whose cover the first screen is built as; none, and that screen is plain board. */
type Props = { lead?: CoverTitle | null; covers: LandingCover[]; worlds: LandingWorld[]; preview: LandingPreview | null; signUpOpen: boolean; picks?: LandingCover[] };

const signUp = (next?: string) => (next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up");

/** The covers the front page's row shows: three, as DESIGN.md asks. */
const COVERS = 3;

/**
 * The signed-out front page: its first screen is a cover (band, picture, band) that says what ifstori does, and below it a
 * book stands beside the story written from it. It is the way in's own look; the one new surface is the cream page a book is
 * printed on, used for the two passages.
 */
export function Landing({ lead = null, covers, worlds, preview, signUpOpen, picks = [] }: Props) {
  const account = signUpOpen ? { href: "/sign-up", label: "Make an account" } : { href: "/sign-in", label: "Sign in" };
  const previewAction = preview
    ? { href: `/t/${preview.slug}/first`, label: `Read chapter one of ${preview.title}` }
    : null;
  const begin = signUpOpen ? "Make an account or sign in to begin." : "Sign-up is closed for now. Sign in to begin.";
  const band = lead ? { style: bandStyle(lead), "data-lead": lead.genre, "data-ink": lightInk(lead) ? "light" : undefined } : {};
  const question = lead ? <p className={styles.leadLine}>{lead.question}</p> : null;
  return (
    <>
      <div className={styles.topBand} {...band}>
        <Masthead
          aside={
            <a className="textlink" href="#authors">
              Bring your book, by invitation
            </a>
          }
        />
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
              A story written for you, in the world of a real&nbsp;book.
            </h1>
            <div>
              <p className={styles.lede}>
                ifstori reads a real book into a world, then writes a story there for one reader, one chapter at a time. After each chapter you choose what happens next.{" "}
                <strong>Every story ends, and the world keeps it to the book’s people and places.</strong>
              </p>
              <div className={styles.actions}>
                {previewAction ? (
                  <Link className="button" href={previewAction.href}>
                    {previewAction.label}
                  </Link>
                ) : (
                  <Link className="button" href={account.href}>
                    {account.label}
                  </Link>
                )}
                {preview ? (
                  <Link className="textlink" href={account.href}>
                    {account.label}
                  </Link>
                ) : (
                  <a className="textlink" href="#authors">
                    Bring your book, by invitation
                  </a>
                )}
              </div>
              <p className={styles.entry}>
                {preview ? (
                  <>
                    Chapter one of <b>{preview.title}</b> needs no account. Going on needs an account.
                  </>
                ) : (
                  begin
                )}
              </p>
            </div>
          </div>
        </section>

        <section className={styles.spreadWrap} aria-label="A book beside the story written from it">
          <div className={styles.spread}>
            <Page page={SPREAD.book} />
            <Page page={SPREAD.story} letter={SPREAD.story.letter} />
          </div>
          <ul className={styles.notes}>
            {SPREAD.notes.map((n) => (
              <li key={n.name}>
                <b>{n.name}</b> {n.body}
              </li>
            ))}
          </ul>
          <p className={styles.spreadCaption}>{SPREAD.caption}</p>
        </section>

        <div className={styles.rows}>
          {worlds.length ? (
            <Row id="r1" num="One" heading="A real book is read into a world." say="Its people, its places, its period, each fact pointing back to a passage. These worlds are open today.">
              <ul className={styles.plates}>
                {worlds.map((w, i) => (
                  <li key={w.name}>
                    {w.picture ? (
                      <div className={styles.plate}>
                        <Image src={w.picture.src} alt={w.picture.alt} fill sizes="(max-width: 700px) 90vw, 22vw" priority={i === 0} unoptimized />
                      </div>
                    ) : null}
                    <b>{w.name}</b>
                    {w.from ? <span>{w.from}</span> : null}
                    {w.about ? <p>{w.about}</p> : null}
                  </li>
                ))}
              </ul>
            </Row>
          ) : null}

          {picks.length ? (
            <section className={styles.row} aria-labelledby="start-h">
              <div>
                <h2 id="start-h">Start with these stories</h2>
              </div>
              <CoverShelf covers={picks} />
            </section>
          ) : null}

          {covers.length ? (
            <Row
              id="r2"
              num="Two"
              heading="A story is written there, for you."
              say={
                <>
                  The setting is the book’s and the plot is new. <strong>Choose a short story, a longer read or a novel.</strong> Each is written as you read, for one reader.
                </>
              }
              action={
                signUpOpen ? (
                  <Link className="button" href={signUp()}>
                    Start reading
                  </Link>
                ) : (
                  <Link className="button" href="/sign-in">
                    Sign in
                  </Link>
                )
              }
            >
              <CoverShelf covers={covers.slice(0, COVERS)} />
            </Row>
          ) : null}

          <Row id="r3" num="Three" heading="After every chapter, you choose." say="What a person does or says, or where the story goes. No score, no risk labels. The next chapter is written after you choose, and it remembers.">
            <div className={styles.pages}>
              <BookPage label={CHOOSE.page.label} title={CHOOSE.page.title} text={CHOOSE.page.text} />
              <LandingChoice
                action={previewAction ?? account}
                caption={CHOOSE.caption}
                choices={CHOOSE.choices}
                question={CHOOSE.question}
              />
            </div>
          </Row>

          <Row id="r4" num="Four" heading="Every ending is a real ending." say="Hopeful, bittersweet or dark, a story closes properly. These are the last lines of three stories.">
            <div>
              <ul className={styles.endings}>
                {ENDINGS.map((e) => (
                  <li key={e.tone}>
                    <b>{e.tone}</b>
                    <blockquote>{e.line}</blockquote>
                    <cite>{e.story}</cite>
                  </li>
                ))}
              </ul>
              <p className={styles.spreadCaption}>{ENDINGS_CAPTION}</p>
            </div>
          </Row>
        </div>

        <section className={styles.authors} id="authors" aria-labelledby="authors-h">
          <div className={styles.authorsIn}>
            <div>
              <h2 id="authors-h">Have a book of your own?</h2>
              <p className={styles.authorsLede}>
                <strong>Authors join by invitation.</strong> An author brings a book in, it is read into a world, and readers can have a story set in it. Your book stays private until you publish it.
              </p>
            </div>
            <div>
              <ol className={styles.steps}>
                {AUTHOR_STEPS.map((s) => (
                  <li key={s.name}>
                    <b>{s.name}</b>
                    <p>{s.body}</p>
                  </li>
                ))}
              </ol>
              <div className={styles.authorsActions}>
                <Link className={`button ${styles.light}`} href="/sign-in?next=%2Fworlds%2Fnew">
                  Sign in
                </Link>
                <p>Invited? Open the link you were sent. Already an author? Sign in.</p>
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
      {covers.map((c, i) => (
        <li key={c.title.slug}>
          <Link href={c.href} className={styles.coverLink}>
            <Cover title={c.title} heading="h3" sizes="(max-width: 700px) 78vw, 22vw" priority={i === 0} />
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

function Row({ id, num, heading, say, action, children }: { id: string; num: string; heading: string; say: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.row} aria-labelledby={id}>
      <div>
        <p className={styles.num}>{num}</p>
        <h2 id={id}>{heading}</h2>
        <p className={styles.say}>{say}</p>
        {action ? <div className={styles.rowAction}>{action}</div> : null}
      </div>
      {children}
    </section>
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

function BookPage({ label, title, text }: { label: string; title: string; text: string }) {
  return (
    <div className={styles.proof}>
      <p className={styles.proofLabel}>{label}</p>
      <p className={styles.proofTitle}>{title}</p>
      <p className={styles.proofText}>{text}</p>
    </div>
  );
}
