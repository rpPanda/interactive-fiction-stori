import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bandStyle, Cover } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { allTitles, extentLine, genreLine, getTitle, WORLDS } from "@/lib/catalogue";
import styles from "@/app/t/[slug]/back-cover.module.css";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/samples/[slug]">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? t.title : "Not found" };
}

export default async function BackCover({ params }: PageProps<"/samples/[slug]">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  const world = WORLDS[t.world];
  const shelf =
    t.batch === "tonight"
      ? { href: "/samples", label: "Back to the samples" }
      : { href: "/samples/commission/titles", label: "Back to your commissioned titles" };

  return (
    <>
      <Masthead band={bandStyle(t)}>
        <span>The back cover, a sample</span>
      </Masthead>
      <main id="main" className={styles.page}>
        <div className={styles.spread}>
          <div className={styles.front} data-front="">
            <Cover title={t} heading="p" priority sizes="(max-width: 760px) 64vw, 28vw" />
          </div>
          <article className={styles.back} style={bandStyle(t)} aria-label={`${t.title}, back cover`}>
            <h1 className={styles.question}>{t.question}</h1>
            <p className={styles.stakes}>{t.stakes}</p>
            <p className={styles.blurb}>{t.blurb}</p>

            <h2 className={styles.castHeading}>Cast</h2>
            <ul className={styles.cast}>
              {t.cast.map((c) => (
                <li key={c.name}>
                  <span className={styles.name}>{c.name}</span>{" "}
                  <span className={styles.part}>
                    {c.part}
                    {c.invented ? ", new to this story" : ""}
                  </span>
                </li>
              ))}
              <li>
                <span className={styles.name}>And you</span>{" "}
                <span className={styles.part}>{t.seat}</span>
              </li>
            </ul>

            <dl className={styles.facts}>
              <div>
                <dt>Set in</dt>
                <dd>
                  The world of {world.name}, {world.source}
                </dd>
              </div>
              <div>
                <dt>Kind</dt>
                <dd>{genreLine(t)}</dd>
              </div>
              <div>
                <dt>Extent</dt>
                <dd>{extentLine(t.length)}</dd>
              </div>
              <div>
                <dt>Rated</dt>
                <dd>{t.rating}</dd>
              </div>
            </dl>
            <p className={styles.sample}>{t.live ? "This sample’s live story is retired: no new edition can be begun, and one begun earlier still reads." : "Sample title, synthetic."}</p>
          </article>
        </div>
        <div className={styles.actions}>
          <Link href={`/samples/${t.slug}/edition`} className="button">
            Begin this edition
          </Link>
          <Link href={shelf.href} className="textlink">
            {shelf.label}
          </Link>
        </div>
      </main>
    </>
  );
}
