"use client";

import s from "../worlds/viewer.module.css";

/** The builder reads a local database; when it is down, say so and say how to start it. */
export default function WorksError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className={s.page}>
      <h1 className={s.title}>The world database did not answer</h1>
      <p className={s.lede}>
        Start it with <code>npm run db:up</code>, then try again.
      </p>
      <p>
        <button type="button" className="button" onClick={reset}>
          Try again
        </button>
      </p>
    </main>
  );
}
