import type { Metadata } from "next";
import Link from "next/link";
import { Masthead } from "@/components/Masthead";
import fm from "@/components/FrontMatter.module.css";
import { allTitles, genreLine, WORLDS } from "@/lib/catalogue";
import styles from "./samples.module.css";

export const metadata: Metadata = { title: "Samples" };

const lamplighter = "/samples/lamplighters-ledger/read";

const states = [
  { href: "/samples/front?state=first", label: "Front page: first visit" },
  { href: "/samples/front?state=returning", label: "Front page: reader in progress" },
  { href: "/samples/front?state=other-device", label: "Front page: continuing from another device" },
  { href: "/samples/front?state=generating", label: "Front page: titles still printing" },
  { href: `${lamplighter}?state=turn`, label: "Reading: a chapter being set" },
  { href: `${lamplighter}?state=hopeful`, label: "Reading: the bound edition" },
];

export default function Samples() {
  return (
    <>
      <Masthead>
        <span>Samples</span>
      </Masthead>
      <main id="main" className={fm.column}>
        <h1 className={styles.heading}>Samples</h1>
        <p className={fm.lede}>
          Synthetic titles and demonstration states, written to show the design. They are kept apart from the reader’s pages: no
          world was built for them and no reader has opened these books.
        </p>

        <section className={styles.section} aria-labelledby="sample-titles">
          <h2 className={styles.sectionHeading} id="sample-titles">
            Titles
          </h2>
          <ul className={styles.list}>
            {allTitles().map((t) => (
              <li key={t.slug}>
                <span className={styles.name}>
                  <Link href={`/samples/${t.slug}`}>{t.title}</Link>
                </span>
                <span className={styles.detail}>
                  {genreLine(t)} · {WORLDS[t.world].name}
                </span>
                <span className={styles.links}>
                  <Link href={`/samples/${t.slug}/read`}>Reading page</Link>
                  <Link href={`/samples/${t.slug}/edition`}>Your edition</Link>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="demo-states">
          <h2 className={styles.sectionHeading} id="demo-states">
            Demonstration states
          </h2>
          <ul className={styles.list}>
            {states.map((s) => (
              <li key={s.href}>
                <Link href={s.href}>{s.label}</Link>
              </li>
            ))}
            <li>
              <Link href="/samples/commission">Commission a title</Link>
            </li>
          </ul>
        </section>
      </main>
    </>
  );
}
