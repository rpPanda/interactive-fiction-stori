import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { openQuestions } from "@/src/viewer/author";
import { viewerDb } from "@/src/viewer/queries";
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
  /** A short line about where the world stands, beside its name. */
  note?: string;
  current?: Tab;
  /** The world's name is this page's own heading, in the masthead. */
  heading?: boolean;
};

type AuthorTab = "overview" | "questions" | "people" | "places" | "story" | "ready" | "history";
/** Pages for the people who run Edition of One; reached through Workings, not the author's nav. */
type WorkingsTab = "material" | "profile" | "proposals" | "quality" | "report" | "workings";
type Tab = AuthorTab | WorkingsTab;

// Until the Questions, People, Places and The story pages are built, each leads to the page that holds its material today.
const TABS: [AuthorTab, string, string][] = [
  ["overview", "Overview", ""],
  ["questions", "Questions", "/questions"],
  ["people", "People", "/map"],
  ["places", "Places", "/map?kind=place"],
  ["story", "The story", "/timeline"],
  ["ready", "Ready for a story", "/ready"],
  ["history", "History", "/history"],
];

const WORKINGS_TABS = new Set<Tab>(["material", "profile", "proposals", "quality", "report", "workings"]);

async function QuestionCount({ worldId }: { worldId: string }) {
  await connection();
  const open = await openQuestions(viewerDb(), worldId);
  return open ? <span>{open}</span> : null;
}

/** On a page that is the world's own, the world's name is the heading; elsewhere it links back to the overview. */
export function Masthead({ world, books, note, current, heading }: Props) {
  return (
    <header className={s.masthead}>
      <Link href="/worlds" className={s.house}>
        <HouseMark />
        World builder
      </Link>
      {world ? (
        <div className={s.where}>
          {heading ? (
            <h1>
              <strong>{world.name}</strong>
            </h1>
          ) : current === "overview" ? (
            <strong>{world.name}</strong>
          ) : (
            <strong>
              <Link href={`/worlds/${world.id}`}>{world.name}</Link>
            </strong>
          )}
          {books && books !== world.name ? <span>{books}</span> : null}
          {note ? <span>{note}</span> : null}
        </div>
      ) : null}
      {world ? (
        <nav className={s.nav} aria-label="World">
          {TABS.map(([key, label, path]) => (
            <Link key={key} href={`/worlds/${world.id}${path}`} aria-current={current === key ? "page" : undefined}>
              {label}
              {key === "questions" ? (
                <Suspense fallback={null}>
                  <QuestionCount worldId={world.id} />
                </Suspense>
              ) : null}
            </Link>
          ))}
          {current && WORKINGS_TABS.has(current) ? (
            <Link href={`/worlds/${world.id}/workings`} className={s.quiet} aria-current={current === "workings" ? "page" : undefined}>
              Workings
            </Link>
          ) : null}
        </nav>
      ) : null}
    </header>
  );
}
