import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Cover } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { yourWorlds } from "@/app/w/[world]/yours/data";
import { getSessionUser } from "@/src/auth/session";
import { currentReader } from "@/src/identity/reader";
import { coverOf } from "@/lib/titles";
import { openedBooks } from "@/src/library/store";
import { platesFor } from "@/src/plates";
import { cardOf } from "@/src/story/card";
import { storyDb } from "@/src/story/service";
import { tonightsTitles } from "@/src/story/titles";
import { Books } from "./Books";
import styles from "./books.module.css";

export const metadata: Metadata = { title: "Your books" };

export default function YourBooks() {
  return (
    <>
      <Masthead
        aside={
          <Link href="/" className="textlink">
            Tonight’s titles
          </Link>
        }
      >
        <strong>Your books</strong>
      </Masthead>
      <main id="main" className={styles.page}>
        <Books
          tonight={
            <Suspense fallback={null}>
              <Tonight />
            </Suspense>
          }
        />
        <Suspense fallback={null}>
          <Worlds />
        </Suspense>
      </main>
    </>
  );
}

/** The worlds the reader has changed by reading in them: one link to each world's page of what their stories did there. */
async function Worlds() {
  await connection();
  const reader = await currentReader();
  const worlds = reader ? await yourWorlds(storyDb(), reader.id) : [];
  if (!worlds.length) return null;
  return (
    <p className={styles.worlds}>
      Worlds you’ve read in:{" "}
      {worlds.map((w, i) => (
        <span key={w.slug}>
          {i ? ", " : ""}
          <Link href={`/w/${w.slug}/yours`} className="textlink">
            {w.name}
          </Link>
        </span>
      ))}
    </p>
  );
}

/** Tonight's titles on this page, the most it shows before the rest are a search away. */
const SHOWN = 30;

/** Tonight's titles, for a reader with no books yet: the shelf they can start from. */
async function Tonight() {
  await connection();
  const db = storyDb();
  const link = (
    <Link href="/" className="textlink">
      Tonight’s titles
    </Link>
  );
  // A signed-in reader with a book begun sees their books here, so the shelf is not read. The link stands while a new device syncs.
  const user = await getSessionUser();
  if (user && (await openedBooks(db, user.id)).slugs.size > 0) return link;
  const titles = await tonightsTitles(db, new Date());
  if (!titles.length) return link;
  const shown = titles.slice(0, SHOWN);
  const plates = await platesFor(db, shown);
  return (
    <>
      <ul className={styles.tonight} aria-label="Tonight’s titles">
        {shown.map((t) => {
          const card = cardOf(t, plates[t.slug]);
          return (
            <li key={card.slug}>
              <Link href={`/t/${card.slug}`} className={styles.coverLink} aria-label={`${card.title}. ${card.question} ${card.hook} Read the back cover.`}>
                <Cover title={coverOf(card)} heading="p" sizes="(max-width: 700px) 80vw, 12rem" />
              </Link>
            </li>
          );
        })}
      </ul>
      {titles.length > SHOWN ? (
        <Link href="/?find=1" className="textlink">
          All of tonight’s titles
        </Link>
      ) : null}
    </>
  );
}
