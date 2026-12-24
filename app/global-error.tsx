"use client";

import Link from "next/link";
import "./globals.css";
import styles from "./notice.module.css";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en-GB">
      <body>
        <main id="main" className={styles.page}>
          <h1 className={styles.headline}>Something went wrong on our side.</h1>
          <p className={styles.lede}>This page did not load. Try again in a moment.</p>
          <div className={styles.actions}>
            <button type="button" className="button" onClick={() => retry()}>
              Try again
            </button>
            <Link href="/" className="textlink">
              Browse tonight’s titles
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
