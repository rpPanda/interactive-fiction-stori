import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { checkedEntities } from "@/src/viewer/people";
import { placePairs } from "@/src/viewer/places";
import { listEntities, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { Masthead } from "../../room";
import { Tick } from "../../marks";
import p from "../people/people.module.css";

export const metadata: Metadata = { title: "Places" };

type Props = { params: Promise<{ worldId: string }> };

export default function PlacesPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={p.page} />
        </>
      }
    >
      <Places {...props} />
    </Suspense>
  );
}

const SHOWN = 30;

async function Places({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const [places, checked, pairs] = await Promise.all([
    listEntities(db, worldId).then((all) => all.filter((e) => e.kind === "place")),
    checkedEntities(db, worldId),
    placePairs(db, worldId),
  ]);
  const base = `/worlds/${worldId}`;

  return (
    <>
      <Masthead world={world} current="places" />
      <main id="main" className={p.page}>
        <div>
          <h1 className={p.title}>Places</h1>
          <p className={p.lede}>
            {places.length
              ? `${places.length} ${places.length === 1 ? "place" : "places"} in your book, the most named first. Open one, read its page as a stranger would, and say it’s right when it is.`
              : "No places were found in this world yet."}
          </p>
          {!editingEnabled() ? <p className={p.meta}>Editing is switched off on this server, so nothing here can be changed.</p> : null}
        </div>

        {places.length ? (
          <section className={p.section} aria-labelledby="all">
            <div className={p.indexHead}>
              <h2 id="all" className={p.heading}>
                {places.length > SHOWN ? `The ${SHOWN} named most` : "All of them"}
              </h2>
              <p className={p.meta}>A tick marks a page you’ve checked.</p>
            </div>
            <ul className={p.index}>
              {places.slice(0, SHOWN).map((e) => (
                <li key={e.id}>
                  <Link href={`${base}/places/${e.id}`}>
                    {e.name}
                    {checked.has(e.id) ? <Tick label="Checked" /> : null}
                  </Link>
                  <p>{e.description}</p>
                  <span>named {e.mention_count} {e.mention_count === 1 ? "time" : "times"}</span>
                </li>
              ))}
            </ul>
            {places.length > SHOWN ? (
              <Link href={`${base}/map?kind=place`} className={p.link}>
                All {places.length} places, by chapter
              </Link>
            ) : null}
          </section>
        ) : null}

        {pairs.length ? (
          <section className={p.section} aria-labelledby="same">
            <h2 id="same" className={p.heading}>
              Entries that may be one place
            </h2>
            <ul className={p.index}>
              {pairs.map(({ a, b, why }) => (
                <li key={`${a.id}.${b.id}`}>
                  <Link href={`${base}/places/${a.id}`}>
                    {a.name}
                  </Link>
                  <p>
                    and{" "}
                    <Link href={`${base}/places/${b.id}`} className={p.link}>
                      {b.name}
                    </Link>
                    . {why}
                  </p>
                  <span />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </>
  );
}
