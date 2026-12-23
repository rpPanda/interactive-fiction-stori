import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { openQuestions } from "@/src/viewer/author";
import { viewerDb } from "@/src/viewer/queries";
import s from "./viewer.module.css";

/** The imprint's stacked "1/1" mark, drawn as in brand/. */
function HouseMark() {
  return (
    <svg viewBox="0 0 82 100" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M6,4h14v14h-14z M6,24h14v76h-14z M62,4h14v14h-14z M62,24h14v76h-14z M26,53.50h30v11h-30z M26,70.50h30v29.50h-30z" />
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
  /** A book being brought in or read: where there is no world yet, its title and how far it has got stand in the world's place. */
  book?: { title: string; status: string };
  /** The way back to the list of worlds, at the right, on the pages of bringing a book in. */
  yourWorlds?: boolean;
  /** Where the house mark leads, and its name: the world builder unless this is another room (the superadmin's page). */
  house?: { href: string; label: string };
};

type AuthorTab = "overview" | "questions" | "people" | "places" | "story" | "ready" | "stories" | "history";
/** Pages for the people who run ifstori; reached through Workings, not the author's nav. */
type WorkingsTab = "material" | "profile" | "proposals" | "quality" | "report" | "workings";
type Tab = AuthorTab | WorkingsTab;

// Until the Questions and The story pages are built, each leads to the page that holds its material today.
const TABS: [AuthorTab, string, string][] = [
  ["overview", "Overview", ""],
  ["questions", "Questions", "/questions"],
  ["people", "People", "/people"],
  ["places", "Places", "/places"],
  ["story", "Story so far", "/story"],
  ["ready", "Ready for a story", "/ready"],
  ["stories", "Story requests", "/stories"],
  ["history", "History", "/history"],
];

const WORKINGS_TABS = new Set<Tab>(["material", "profile", "proposals", "quality", "report", "workings"]);

async function QuestionCount({ worldId }: { worldId: string }) {
  await connection();
  const open = await openQuestions(viewerDb(), worldId);
  return open ? <span>{open}</span> : null;
}

/** On a page that is the world's own, the world's name is the heading; elsewhere it links back to the overview. */
export function Masthead({ world, books, note, current, heading, book, yourWorlds, house = { href: "/worlds", label: "World builder" } }: Props) {
  return (
    <header className={s.masthead}>
      <Link href={house.href} className={s.house}>
        <HouseMark />
        {house.label}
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
      {book ? (
        <div className={s.where}>
          <strong>{book.title}</strong>
          <span>{book.status}</span>
        </div>
      ) : null}
      {yourWorlds ? (
        <Link href="/worlds" className={s.account}>
          Worlds you build
        </Link>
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
      <div style={world || yourWorlds ? { marginLeft: "1.5rem" } : { marginLeft: "auto" }}>
        <AccountMenu />
      </div>
    </header>
  );
}
