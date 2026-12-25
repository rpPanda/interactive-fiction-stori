"use client";

import Link from "next/link";
import { sortBooks } from "@/lib/books";
import { useEditions } from "@/lib/edition";
import styles from "./KeptPlace.module.css";

/** The way back into the book being read. `kept` is what the account says, shown until this browser's own records are read. */
export function KeptPlace({ kept }: { kept: { title: string; href: string; chapter: number } | null }) {
  const records = useEditions();
  const book = records?.length ? sortBooks(records).reading[0] : undefined;
  const place = book ? { title: book.title, href: book.href, chapter: book.edition.chapter ?? 1 } : kept;
  if (!place) return null;
  return (
    <p className={styles.place}>
      <Link href={place.href} className="textlink">
        Continue {place.title}
      </Link>
      <span>Chapter {place.chapter}</span>
    </p>
  );
}
