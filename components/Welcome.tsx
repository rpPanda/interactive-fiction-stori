"use client";

import { bookCount, sortBooks } from "@/lib/books";
import { useEditions } from "@/lib/edition";
import styles from "./Welcome.module.css";

/** The one sentence that says what this is, for a reader with no book in this browser. */
export function Welcome() {
  const records = useEditions();
  if (records && bookCount(sortBooks(records)) > 0) return null;
  return (
    <p className={styles.welcome}>
      Short stories, ready to choose from tonight, or start your own in a world.{" "}
      <strong>At the end of every chapter you choose what happens next,</strong> and every story comes to a proper end.
    </p>
  );
}
