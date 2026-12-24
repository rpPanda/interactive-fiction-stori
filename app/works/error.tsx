"use client";

import s from "../worlds/viewer.module.css";

/** The text is read from the database; when that fails the reader is told plainly. The error itself is in the server log. */
export default function WorksError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className={s.page}>
      <h1 className={s.title}>This text could not be opened just now</h1>
      <p className={s.lede}>The page could not load its text. Try again in a moment.</p>
      <p>
        <button type="button" className="button" onClick={reset}>
          Try again
        </button>
      </p>
    </main>
  );
}
