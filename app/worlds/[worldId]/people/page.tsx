import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { mainPeople } from "@/src/viewer/people";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { Masthead } from "../../room";
import { Tick } from "../../marks";
import p from "./people.module.css";

export const metadata: Metadata = { title: "People" };

type Props = { params: Promise<{ worldId: string }> };

export default function PeoplePage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={p.page} />
        </>
      }
    >
      <People {...props} />
    </Suspense>
  );
}

async function People({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const [people, total] = await Promise.all([
    mainPeople(db, worldId),
    db.selectFrom("entity").select((eb) => eb.fn.countAll<number>().as("n")).where("world_id", "=", worldId).where("kind", "=", "character").where("status", "=", "active").executeTakeFirstOrThrow(),
  ]);
  const base = `/worlds/${worldId}`;
  const checked = people.filter((m) => m.checked).length;

  return (
    <>
      <Masthead world={world} current="people" />
      <main id="main" className={p.page}>
        <div>
          <h1 className={p.title}>People</h1>
          <p className={p.lede}>
            {people.length
              ? `These ${people.length} are the people stories meet most. Open one, read their page as a stranger would, and say “This is them” when it’s right. You’ve checked ${checked} of ${people.length}; the rest are used as we read them.`
              : "No one has a page yet: reading your book writes a page for the people named most, and none has been written for this world."}
          </p>
          {!editingEnabled() ? <p className={p.meta}>Editing is switched off on this server, so nothing here can be changed.</p> : null}
        </div>

        {people.length ? (
          <section className={p.section} aria-labelledby="people-main">
            <div className={p.indexHead}>
              <h2 id="people-main" className={p.heading}>
                The people stories meet most
              </h2>
              <p className={p.meta}>Most named first. A tick marks a page you’ve checked.</p>
            </div>
            <ul className={p.index}>
              {people.map((m) => (
                <li key={m.id}>
                  <Link href={`${base}/people/${m.id}`}>
                    {m.name}
                    {m.checked ? <Tick label="Checked" /> : null}
                  </Link>
                  <p>{m.description}</p>
                  <span>named {m.mentions} {m.mentions === 1 ? "time" : "times"}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p>
          <Link href={`${base}/map`} className={p.link}>
            All {Number(total.n)} {Number(total.n) === 1 ? "person" : "people"} named, by chapter
          </Link>
        </p>
      </main>
    </>
  );
}
