import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getWorld, listEntities, passageHref, viewerDb } from "@/src/viewer/queries";
import s from "../viewer.module.css";

export const metadata: Metadata = { title: "World" };

const KINDS = [
  { kind: "character", label: "Cast" },
  { kind: "place", label: "Places" },
  { kind: "faction", label: "Factions" },
  { kind: "item", label: "Items" },
] as const;

type Props = { params: Promise<{ worldId: string }> };

export default function WorldPage({ params }: Props) {
  return (
    <main className={s.page}>
      <Suspense fallback={<p className={s.meta}>Loading world…</p>}>
        <World params={params} />
      </Suspense>
    </main>
  );
}

async function World({ params }: Props) {
  await connection();
  const { worldId } = await params;
  const db = viewerDb();
  const world = await getWorld(db, worldId).catch(() => undefined);
  if (!world) notFound();
  const entities = await listEntities(db, worldId);

  return (
    <>
      <nav className={s.crumbs} aria-label="Breadcrumb">
        <Link href="/worlds">Worlds</Link>
        <span aria-hidden="true">/</span>
        <span>{world.name}</span>
      </nav>
      <header className={s.section}>
        <h1 className={s.title}>{world.name}</h1>
        <p className={s.meta}>
          {entities.length} entities, each linked to the passages that name it.{" "}
          <Link href={`/worlds/${worldId}/report`}>Build report</Link>
        </p>
        <nav className={s.kinds} aria-label="Entity kinds">
          {KINDS.map(({ kind, label }) => (
            <a key={kind} href={`#${kind}`}>
              {label} ({entities.filter((e) => e.kind === kind).length})
            </a>
          ))}
        </nav>
      </header>
      {KINDS.map(({ kind, label }) => {
        const rows = entities.filter((e) => e.kind === kind);
        return (
          <section key={kind} id={kind} className={s.section} aria-labelledby={`${kind}-heading`}>
            <h2 id={`${kind}-heading`}>
              {label} ({rows.length})
            </h2>
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col" className={s.num}>Mentions</th>
                    <th scope="col">Description</th>
                    <th scope="col">First passage</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <Link href={`/worlds/${worldId}/entities/${e.id}`}>{e.name}</Link>
                      </td>
                      <td className={s.num}>{e.mention_count}</td>
                      <td>{e.description}</td>
                      <td>{e.first_address ? <Link href={passageHref(e.first_address)}>{e.first_address.split("/").slice(1).join("/")}</Link> : "none"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
