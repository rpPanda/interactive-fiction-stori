"use client";

import Link from "next/link";
import s from "./viewer.module.css";

/** The author cannot restart the database, so the page says it failed and offers a retry and a way back. */
export default function WorldsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className={s.page}>
      <h1 className={s.title}>We could not load this page</h1>
      <p className={s.lede}>Try again in a moment.</p>
      <p>
        <button type="button" className="button" onClick={reset}>
          Try again
        </button>{" "}
        <Link href="/worlds" className={s.link}>
          Your worlds
        </Link>
      </p>
    </main>
  );
}
