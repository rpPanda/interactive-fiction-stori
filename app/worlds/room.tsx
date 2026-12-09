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
  current?: Tab;
};

type Tab = "map" | "timeline" | "material" | "profile" | "review" | "proposals" | "history" | "quality" | "report";

const TABS: [Tab, string, string][] = [
  ["map", "Map", ""],
  ["timeline", "Timeline", "/timeline"],
  ["material", "Material", "/material"],
  ["profile", "Profile", "/profile"],
  ["review", "Review", "/review"],
  ["proposals", "Proposals", "/proposals"],
  ["history", "History", "/history"],
  ["quality", "Quality", "/quality"],
  ["report", "Report", "/report"],
];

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
          {TABS.map(([key, label, path]) => (
            <Link key={key} href={`/worlds/${world.id}${path}`} aria-current={current === key ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
