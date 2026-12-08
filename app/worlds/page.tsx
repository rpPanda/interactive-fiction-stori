import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getWorldThumbnail, inkStep, KIND_PLURAL, KINDS } from "@/src/viewer/map";
import { listWorlds, viewerDb } from "@/src/viewer/queries";
import { Masthead } from "./room";
import s from "./viewer.module.css";

export const metadata: Metadata = { title: "Worlds" };

export default function WorldsPage() {
  return (
    <>
      <Masthead />
      <main className={s.page}>
        <div>
          <h1 className={s.title}>Worlds</h1>
          <p className={s.lede}>Each world is built from its books. Open one to see who is named where, and the passages behind every mark.</p>
        </div>
        <Suspense fallback={<div className={s.ledger} aria-hidden="true" />}>
          <WorldList />
        </Suspense>
      </main>
    </>
  );
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

async function WorldList() {
  await connection();
  const db = viewerDb();
  const worlds = await listWorlds(db);
  if (!worlds.length) {
    return (
      <p className={s.lede}>
        No worlds yet. Ingest a book with <code>npm run ingest -- &lt;file&gt;</code>, then build its world with{" "}
        <code>npm run survey -- --work &lt;slug&gt;</code>.
      </p>
    );
  }
  const thumbs = await Promise.all(worlds.map((w) => getWorldThumbnail(db, w.id)));
  return (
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
  );
}
