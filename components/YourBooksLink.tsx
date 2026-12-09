"use client";

import Link from "next/link";
import { bookCount, sortBooks } from "@/lib/books";
import { useEditions } from "@/lib/edition";
import styles from "./YourBooksLink.module.css";

/** The way to Your books, with how many stand there once the reader has any. */
export function YourBooksLink() {
  const records = useEditions();
  const count = records ? bookCount(sortBooks(records)) : 0;
  return (
    <Link href="/books" className="textlink" aria-label={count ? `Your books, ${count}` : undefined}>
      Your books
      {count ? <span className={styles.count}>{count}</span> : null}
    </Link>
  );
}
