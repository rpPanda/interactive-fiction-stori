import Link from "next/link";
import type { ReactNode } from "react";
import s from "./viewer.module.css";

/** The imprint's stacked "1/1" mark, drawn as in brand/. */
function HouseMark() {
  return (
    <svg viewBox="0 0 60 100" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M30,0h16v40h-16V16L14,27V11zM4,45h52v10h-52zM30,60h16v40h-16V76L14,87V71z" />
    </svg>
  );
}

export function Room({ children }: { children: ReactNode }) {
  return <div className={s.room}>{children}</div>;
}

type Props = {
  world?: { id: string; name: string };
  books?: string;
  current?: "map" | "report";
};

/** On a world's map the world's name is the page heading; elsewhere it links back to the map. */
export function Masthead({ world, books, current }: Props) {
  return (
    <header className={s.masthead}>
      <Link href="/worlds" className={s.house}>
        <HouseMark />
        World builder
      </Link>
      {world ? (
        <div className={s.where}>
          {current === "map" ? (
            <h1>
              <strong>{world.name}</strong>
            </h1>
          ) : (
            <strong>
              <Link href={`/worlds/${world.id}`}>{world.name}</Link>
            </strong>
          )}
          {books && books !== world.name ? <span>{books}</span> : null}
        </div>
      ) : null}
      {world ? (
        <nav className={s.nav} aria-label="World">
          <Link href={`/worlds/${world.id}`} aria-current={current === "map" ? "page" : undefined}>
            Map
          </Link>
          <Link href={`/worlds/${world.id}/report`} aria-current={current === "report" ? "page" : undefined}>
            Report
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
