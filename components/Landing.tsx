import Image from "next/image";
import Link from "next/link";
import type { Person } from "@/lib/titles";
import type { FirstChoice } from "@/src/story/prepared";
import { bandStyle } from "./Cover";
import { Masthead } from "./Masthead";
import { YouAre } from "./YouAre";
import styles from "./Landing.module.css";

/** `people` has first the one whose first chapter may be read with no account, and `choices` are that chapter's. */
type Props = { people: Person[]; choices: FirstChoice[]; signUpOpen: boolean };

/**
 * The signed-out front page: who the reader could be tonight (YouAre), the first choice that person has to make, and the way in for
 * authors. Everything above the authors comes from the titles on the shelf.
 */
export function Landing({ people, choices, signUpOpen }: Props) {
  const account = signUpOpen ? { href: "/sign-up", label: "Make an account" } : { href: "/sign-in", label: "Sign in" };
  const [lead, ...others] = people;
  const rest = (
    <>
      {lead && choices.length ? (
        <section className={styles.choose} aria-labelledby="choose-h" style={bandStyle(lead, true)}>
          <div>
            <h2 id="choose-h">Chapter one ends. {lead.name ? `What does ${lead.name} do?` : "What happens next?"}</h2>
            <p>Pick one and it waits for you at the end of the chapter. The next chapter is written from it, and every story comes to a real ending.</p>
          </div>
          <ul>
            {choices.map((c) => (
              <li key={c.id}>
                <Link href={`${lead.href}?choice=${encodeURIComponent(c.id)}`}>{c.label}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className={styles.authors} id="authors" aria-labelledby="authors-h">
        <h2 id="authors-h">Have a book of your own?</h2>
        <div>
          <p className={styles.authorsLede}>
            <strong>Authors join by invitation.</strong> An author brings a book in, it is read into a world, and readers can have a story set in it. Your book stays private until you publish it.
          </p>
          <div className={styles.authorsActions}>
            <Link className={`button ${styles.light}`} href="/sign-in?next=%2Fworlds%2Fnew">
              Sign in
            </Link>
            <p>Invited? Open the link you were sent. Already an author? Sign in.</p>
          </div>
        </div>
      </section>
    </>
  );
  return (
    <>
      {lead ? (
        <YouAre people={[lead, ...others]} masthead={<Masthead />}>
          {rest}
        </YouAre>
      ) : (
        <>
          <Masthead />
          <main id="main">
            <section className={styles.bare}>
              <h1>Step into a book. Decide what happens.</h1>
              <p>Read a chapter. Choose what you do. The next chapter is written for you.{signUpOpen ? "" : " Sign-up is closed for now. Sign in to begin."}</p>
              <Link className="button" href={account.href}>
                {account.label}
              </Link>
            </section>
            {rest}
          </main>
        </>
      )}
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
