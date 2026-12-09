import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Cover } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { coverOf } from "@/lib/titles";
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
      <main className={styles.page}>
        <Books
          tonight={
            <Suspense fallback={null}>
              <Tonight />
            </Suspense>
          }
        />
      </main>
    </>
  );
}

/** Tonight's titles, for a reader with no books yet: the shelf they can start from. */
async function Tonight() {
  await connection();
  const db = storyDb();
  const titles = await tonightsTitles(db, new Date());
  if (!titles.length) {
    return (
      <Link href="/" className="textlink">
        Tonight’s titles
      </Link>
    );
  }
  const plates = await platesFor(db, titles);
  return (
    <ul className={styles.tonight} aria-label="Tonight’s titles">
      {titles.map((t) => {
        const card = cardOf(t, plates[t.slug]);
        return (
          <li key={card.slug}>
            <Link href={`/t/${card.slug}`} className={styles.coverLink} aria-label={`${card.title}. ${card.hook} Read the back cover.`}>
              <Cover title={coverOf(card)} heading="p" sizes="12rem" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
