import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getEntity, getWorld, passageHref, viewerDb } from "@/src/viewer/queries";
import { Prose } from "../../../prose";
import s from "../../../viewer.module.css";

export const metadata: Metadata = { title: "Entity" };

type Props = { params: Promise<{ worldId: string; entityId: string }> };

export default function EntityPage({ params }: Props) {
  return (
    <main className={s.page}>
      <Suspense fallback={<p className={s.meta}>Loading…</p>}>
        <Entity params={params} />
      </Suspense>
    </main>
  );
}

function Passage({ address, text, label }: { address: string | null; text: string; label: string }) {
  return (
    <figure className={s.passage}>
      <blockquote>
        <Prose text={text} />
      </blockquote>
      <figcaption>
        {label}
        {address ? (
          <>
            {" · "}
            <Link href={passageHref(address)}>Open at {address.split("/").slice(1).join("/")}</Link>
          </>
        ) : null}
      </figcaption>
    </figure>
  );
}

async function Entity({ params }: Props) {
  await connection();
  const { worldId, entityId } = await params;
  const db = viewerDb();
  const world = await getWorld(db, worldId).catch(() => undefined);
  const found = world ? await getEntity(db, worldId, entityId).catch(() => null) : null;
  if (!world || !found) notFound();
  const { entity, aliases, first, more, byDivision, origin, merged } = found;

  return (
    <>
      <nav className={s.crumbs} aria-label="Breadcrumb">
        <Link href="/worlds">Worlds</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/worlds/${worldId}#${entity.kind}`}>{world.name}</Link>
        <span aria-hidden="true">/</span>
        <span>{entity.name}</span>
      </nav>
      <header className={s.section}>
        <h1 className={s.title}>{entity.name}</h1>
        <p>{entity.description}</p>
        <dl className={s.facts}>
          <dt>Kind</dt>
          <dd>{entity.kind}</dd>
          <dt>Mentions</dt>
          <dd>{entity.mention_count}</dd>
          <dt>Status</dt>
          <dd>
            {entity.status}
            {merged ? (
              <>
                {" into "}
                <Link href={`/worlds/${worldId}/entities/${merged.id}`}>{merged.name}</Link>
              </>
            ) : null}
          </dd>
          {origin ? (
            <>
              <dt>Added by</dt>
              <dd>
                {origin.actor} ({origin.layer}), operation {String(origin.seq)}
                {origin.unit ? `, from ${origin.unit}` : ""}
              </dd>
            </>
          ) : null}
        </dl>
      </header>

      <section className={s.section} aria-labelledby="aliases">
        <h2 id="aliases">Also called</h2>
        {aliases.length ? (
          <ul className={s.tags}>
            {aliases.map((a) => (
              <li key={a.alias} className={a.ambiguous ? s.tagShared : s.tag}>
                {a.alias} ({a.mention_count}){a.ambiguous ? ", shared with another entity" : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className={s.meta}>No other names.</p>
        )}
      </section>

      <section className={s.section} aria-labelledby="first">
        <h2 id="first">First appearance</h2>
        {first ? <Passage address={first.address} text={first.text} label={first.label} /> : <p>No passage names this entity.</p>}
      </section>

      {byDivision.length ? (
        <section className={s.section} aria-labelledby="where">
          <h2 id="where">Where it is mentioned</h2>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Division</th>
                  <th scope="col" className={s.num}>Mentions</th>
                </tr>
              </thead>
              <tbody>
                {byDivision.map(([label, count]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className={s.num}>{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {more.length ? (
        <section className={s.section} aria-labelledby="more">
          <h2 id="more">More passages</h2>
          {more.map((p) => (
            <Passage key={p.id} address={p.address} text={p.text} label={p.label} />
          ))}
        </section>
      ) : null}
    </>
  );
}
