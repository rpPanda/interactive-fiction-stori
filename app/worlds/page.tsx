import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getWorldThumbnail, inkStep, KIND_PLURAL, KINDS } from "@/src/viewer/map";
import { visibleBuilds, visibleWorlds } from "@/src/auth/access";
import { viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { Masthead } from "./room";
import s from "./viewer.module.css";

export const metadata: Metadata = { title: "Worlds" };

export default function WorldsPage() {
  return (
    <>
      <Masthead />
      <main id="main" className={s.page}>
        <div>
          <h1 className={s.title}>Worlds</h1>
          <p className={s.lede}>Each world is built from its books. Open one to see who is named where, and the passages behind every mark.</p>
          <Suspense fallback={null}>
            <BringInLink />
          </Suspense>
        </div>
        <Suspense fallback={<div className={s.ledger} aria-hidden="true" />}>
          <WorldList />
        </Suspense>
      </main>
    </>
  );
}

/** The way to bring a book in, only where editing is on; read per request, not when the page was built. */
async function BringInLink() {
  await connection();
  if (!editingEnabled()) return null;
  return (
    <p>
      <Link href="/worlds/new" className={s.link}>
        Bring in your book
      </Link>
    </p>
  );
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

async function WorldList() {
  await connection();
  const db = viewerDb();
  // Where editing is on, the list is the reader's own worlds and unfinished uploads (an admin's: all); off, the public worlds.
  const [worlds, builds] = await Promise.all([visibleWorlds(db), visibleBuilds(db)]);
  const reading = builds.length ? (
    <section className={s.section} aria-labelledby="reading">
      <h2 id="reading" className={s.heading}>
        Books being read
      </h2>
      <ul>
        {builds.map((b) => (
          <li key={b.id}>
            <Link href={`/worlds/reading/${b.id}`} className={s.link}>
              {b.title}
            </Link>{" "}
            <span className={s.meta}>{b.status === "paused" ? "waiting for you" : b.status === "failed" ? "stopped on a problem" : "being read"}</span>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
  if (!worlds.length) {
    return (
      <>
        {reading}
        <p className={s.lede}>
          No worlds yet.{" "}
          {editingEnabled() ? (
            <Link href="/worlds/new" className={s.link}>
              Bring in a book
            </Link>
          ) : (
            "Bring in a book once editing is switched on."
          )}
        </p>
      </>
    );
  }
  const thumbs = await Promise.all(worlds.map((w) => getWorldThumbnail(db, w.id)));
  return (
    <>
      {reading}
      <ol className={s.ledger}>
        {worlds.map((w, i) => {
          const thumb = thumbs[i];
          const counts = KINDS.map((k) => ({ label: KIND_PLURAL[k.kind], n: thumb?.kindCounts.get(k.kind) ?? 0 })).filter((c) => c.n);
          return (
            <li key={w.id} className={s.ledgerRow}>
              <div>
                <h2 className={s.worldName}>
                  <Link href={`/worlds/${w.id}`}>{w.name}</Link>
                </h2>
                {w.works && w.works !== w.name ? <p className={s.meta}>{w.works}</p> : null}
                <p className={s.meta}>
                  {counts.map((c) => `${c.n} ${c.label}`).join(" · ")}
                </p>
              </div>
              {thumb && thumb.rows.length ? (
                <div
                  className={s.thumb}
                  style={{ ["--cols" as string]: thumb.columns.length }}
                  role="img"
                  aria-label={`The ${thumb.rows.length} most-named characters across ${thumb.columns.length} parts`}
                >
                  {thumb.rows.flatMap((r) => thumb.columns.map((c) => <span key={`${r.id}.${c.id}`} data-step={inkStep(r.cells.get(c.id) ?? 0) || undefined} />))}
                </div>
              ) : (
                <span />
              )}
              <p className={`${s.meta} ${s.num}`}>
                Built {dateFormat.format(w.created_at)}
                <br />
                {Number(w.seq ?? 0)} operations
              </p>
            </li>
          );
        })}
      </ol>
    </>
  );
}
