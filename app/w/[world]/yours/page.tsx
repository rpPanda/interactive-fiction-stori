import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import fm from "@/components/FrontMatter.module.css";
import { Masthead } from "@/components/Masthead";
import { currentViewer } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { worldAccess } from "@/src/publishing/visibility";
import { storyDb } from "@/src/story/service";
import { currentReaderWorld } from "@/src/world/reader-world";
import { worldBySlug } from "@/app/w/[world]/data";
import { StartFresh, UpdateEdition } from "./Controls";
import { startOver, updateToNewEdition } from "./actions";
import { yourWorld, type YourWorld } from "./data";
import styles from "./yours.module.css";

export const metadata: Metadata = { title: "Your world" };

export default function YourWorldRoute({ params }: PageProps<"/w/[world]/yours">) {
  return (
    <Suspense fallback={<Frame slug={null}>{null}</Frame>}>
      <Yours params={params} />
    </Suspense>
  );
}

function Frame({ slug, children }: { slug: string | null; children: React.ReactNode }) {
  return (
    <>
      <Masthead
        aside={
          <span className={styles.mastLinks}>
            {slug ? (
              <Link href={`/w/${slug}`} className="textlink">
                The world
              </Link>
            ) : null}
            <Link href="/books" className="textlink">
              Your books
            </Link>
          </span>
        }
      >
        <strong>Your world</strong>
      </Masthead>
      <main id="main" className={`${fm.wide} ${styles.page}`}>{children}</main>
    </>
  );
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function Yours({ params }: { params: PageProps<"/w/[world]/yours">["params"] }) {
  await connection();
  const { world: slug } = await params;
  const db = storyDb();
  const found = await worldBySlug(db, slug);
  if (!found || !worldAccess(await currentViewer(), found.gate)) notFound();
  const reader = await currentReader();
  const rw = reader ? await currentReaderWorld(db, reader.id, found.id) : null;
  const mine = rw ? await yourWorld(db, rw, slug) : null;

  return (
    <Frame slug={slug}>
      <section className={styles.plate} aria-labelledby="plate">
        <div>
          <p className={styles.printedFor}>In {found.name}</p>
          <h1 className={styles.headline} id="plate">
            Your world
          </h1>
          <p className={styles.tally}>{mine ? tally(mine) : "Nothing here yet."}</p>
        </div>
        <p className={styles.cardline}>
          What your stories did in this world is kept here, for the next one to find. The book itself is as its author left it.
          {reader?.kind === "anonymous" ? " Kept in this browser until you sign in; then it comes with you." : ""}
        </p>
      </section>

      {!mine ? (
        <div className={styles.empty}>
          <p>Begin a story in {found.name} and what it changes will be written here: who did what, who knows what, and who turned up that was not in the book.</p>
          <Link href={`/w/${slug}`} className="button">
            Choose a story
          </Link>
        </div>
      ) : (
        <World mine={mine} slug={slug} world={found.name} />
      )}
    </Frame>
  );
}

function tally(mine: YourWorld): string {
  const n = mine.stories.length;
  if (!mine.changeCount) return `Begun ${DAY.format(mine.begun)}. No changes yet.`;
  return `${plural(mine.changeCount, "change", "changes")} from ${plural(n, "story", "stories")}. Begun ${DAY.format(mine.begun)}.`;
}

function World({ mine, slug, world }: { mine: YourWorld; slug: string; world: string }) {
  return (
    <>
      {mine.next ? (
        <section className={styles.block} aria-labelledby="next">
          <h2 className={styles.heading} id="next">
            Next, in {world}
          </h2>
          <p className={styles.nextTitle}>{mine.next.title}</p>
          <p className={styles.premise}>{mine.next.premise}</p>
          {mine.next.people.length ? <p className={styles.people}>Featuring {mine.next.people.join(", ")}.</p> : null}
          <Link href={mine.next.href} className="button">
            Ask for this story
          </Link>
        </section>
      ) : null}

      {mine.newerEdition ? (
        <section className={styles.block} aria-labelledby="edition">
          <h2 className={styles.heading} id="edition">
            There is a new edition of {world}
          </h2>
          <p className={styles.note}>Your changes can be moved onto it. Any that no longer fit it are left behind, and listed here.</p>
          <UpdateEdition update={updateToNewEdition.bind(null, slug)} ink={!mine.next} />
        </section>
      ) : null}

      {mine.dropped.length ? (
        <section className={styles.block} aria-labelledby="left">
          <h2 className={styles.heading} id="left">
            Left behind in the update <span>{mine.dropped.length}</span>
          </h2>
          <ul className={styles.rows}>
            {mine.dropped.map((d, i) => (
              <li key={i}>
                <p>{d.line}</p>
                <p className={styles.why}>
                  {d.story ? `${d.story}, chapter ${d.chapter}. ` : ""}
                  {d.reason}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={styles.block} aria-labelledby="changed">
        <h2 className={styles.heading} id="changed">
          What your stories changed <span>{mine.changeCount}</span>
        </h2>
        {mine.stories.length ? (
          mine.stories.map((s) => (
            <div key={s.id} className={styles.story}>
              <h3 className={styles.storyTitle}>
                {s.href ? (
                  <Link href={s.href} className="textlink">
                    {s.title}
                  </Link>
                ) : (
                  s.title
                )}
              </h3>
              <ul className={styles.rows}>
                {s.changes.map((c, i) => (
                  <li key={i}>
                    <p>{c.line}</p>
                    <p className={styles.why}>{c.kind === "belief" ? `Thought over after chapter ${c.chapter}` : c.kind === "joined" ? "Stayed in this world" : `Chapter ${c.chapter}`}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className={styles.note}>Nothing yet. What happens in your stories here is kept for the next one, once a part of a story is finished.</p>
        )}
      </section>

      <section className={styles.block} aria-labelledby="fresh">
        <h2 className={styles.heading} id="fresh">
          Start fresh
        </h2>
        <p className={styles.note}>Begin this world again as its author left it, with none of what your stories changed.</p>
        <StartFresh startOver={startOver.bind(null, slug)} />
      </section>
    </>
  );
}
