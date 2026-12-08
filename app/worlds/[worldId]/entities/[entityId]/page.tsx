import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { namesPattern } from "@/src/viewer/highlight";
import { getEntityPresence, KINDS, passageLabel, unitWord } from "@/src/viewer/map";
import { getEntity, getWorld, passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { ChartSkeleton, PresenceChart } from "../../../chart";
import { Legend, StatusMark } from "../../../marks";
import { Prose } from "../../../prose";
import { Masthead } from "../../../room";
import s from "../../../viewer.module.css";

export const metadata: Metadata = { title: "Entity" };

type Props = { params: Promise<{ worldId: string; entityId: string }> };

const PER_PART = 3;

export default function EntityPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={s.page}>
            <ChartSkeleton />
          </main>
        </>
      }
    >
      <Entity params={params} />
    </Suspense>
  );
}

async function Entity({ params }: Props) {
  await connection();
  const { worldId, entityId } = await params;
  if (!UUID.test(worldId) || !UUID.test(entityId)) notFound();
  const db = viewerDb();
  const world = await getWorld(db, worldId);
  const found = world ? await getEntity(db, worldId, entityId) : null;
  if (!world || !found) notFound();
  const { entity, aliases, first, origin, merged } = found;
  const { columns, cells, byColumn } = await getEntityPresence(db, worldId, entityId);
  const names = namesPattern([entity.name, ...aliases.map((a) => a.alias)]);
  const kindParam = entity.kind === "character" ? "" : `kind=${entity.kind}&`;
  const mapHref = (columnId: string) => `/worlds/${worldId}?${kindParam}cell=${entityId}.${columnId}#passages`;
  const unit = unitWord(columns.map((c) => c.label));
  const titled = columns.some((c) => c.title);
  const kindLabel = KINDS.find((k) => k.kind === entity.kind)?.label ?? entity.kind;
  const row = { id: entity.id, name: entity.name, kind: entity.kind, description: entity.description, mentions: entity.mention_count, cells, status: [] };

  return (
    <>
      <Masthead world={world} />
      <main className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>{entity.name}</h1>
          <p className={s.lede}>{entity.description}</p>
        </div>

        <div className={s.toolbar}>
          <Legend statuses={[]} unit={unit} />
        </div>
        <PresenceChart
          worldId={worldId}
          kindLabel={entity.name}
          columns={columns}
          rows={[row]}
          namedOnce={[]}
          showOnce={false}
          cellHref={(_, c) => `#part-${c}`}
          onceHref=""
          bare
        />
        {titled ? (
          <ol className={s.key} aria-label={`The ${columns.length} ${unit}s`}>
            {columns.map((c) => (
              <li key={c.id}>
                <b>{c.index}</b>
                {c.title ?? c.label}
              </li>
            ))}
          </ol>
        ) : (
          <p className={s.meta}>
            {columns.length} {unit}s, numbered across the top. Each inked {unit} jumps to its passages below.
          </p>
        )}

        <dl className={s.facts}>
          <dt>Kind</dt>
          <dd>
            <Link href={`/worlds/${worldId}${entity.kind === "character" ? "" : `?kind=${entity.kind}`}`} className={s.link}>
              {kindLabel}
            </Link>
          </dd>
          <dt>Mentions</dt>
          <dd>
            {entity.mention_count} across {cells.size} of {columns.length} {unit}s
          </dd>
          {entity.status !== "active" ? (
            <>
              <dt>Status</dt>
              <dd>
                {entity.status}
                {merged ? (
                  <>
                    {" into "}
                    <Link href={`/worlds/${worldId}/entities/${merged.id}`} className={s.link}>
                      {merged.name}
                    </Link>
                  </>
                ) : null}
              </dd>
            </>
          ) : null}
          {origin ? (
            <>
              <dt>Added by</dt>
              <dd>
                The {origin.actor} ({origin.layer} layer), operation {String(origin.seq)}
              </dd>
            </>
          ) : null}
        </dl>

        <section className={s.section} aria-labelledby="names">
          <h2 id="names" className={s.heading}>
            Also called
          </h2>
          {aliases.length ? (
            <ul className={s.names}>
              {aliases.map((a) => (
                <li key={a.alias}>
                  <span>
                    {a.alias}
                    {a.ambiguous ? <StatusMark status="shared" /> : null}
                  </span>
                  <span className={s.num}>{a.mention_count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.meta}>No other names.</p>
          )}
        </section>

        <section className={s.section} aria-labelledby="first">
          <h2 id="first" className={s.heading}>
            First appearance
          </h2>
          {first ? (
            <div className={s.passage}>
              <blockquote>
                <Prose text={first.text} names={names} />
              </blockquote>
              {first.address ? (
                <Link href={passageHref(first.address, { worldId, entityId })} className={s.link}>
                  {passageLabel(first.address, unit, false)}
                </Link>
              ) : null}
            </div>
          ) : (
            <p className={s.meta}>No passage names {entity.name}.</p>
          )}
        </section>

        {columns
          .filter((c) => byColumn.has(c.id))
          .map((c) => {
            // The first appearance is already shown above; the part's list starts after it.
            const passages = byColumn.get(c.id)!.filter((p) => p.id !== first?.id);
            return (
              <section key={c.id} id={`part-${c.id}`} className={s.section} aria-label={`${entity.name} in ${c.label}`}>
                <div className={s.panelHead}>
                  <h2 className={s.heading}>{c.label}</h2>
                  <span className={s.meta}>
                    {cells.get(c.id)} {cells.get(c.id) === 1 ? "mention" : "mentions"}
                  </span>
                </div>
                {passages.length ? (
                  <ol className={s.passages}>
                    {passages.slice(0, PER_PART).map((p) => (
                      <li key={p.id} className={s.passage}>
                        <blockquote>
                          <Prose text={p.text} names={names} />
                        </blockquote>
                        {p.address ? (
                          <Link href={passageHref(p.address, { worldId, entityId })} className={s.link}>
                            {passageLabel(p.address, unit, true)}
                          </Link>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={s.meta}>Only its first appearance, shown above.</p>
                )}
                {passages.length > PER_PART ? (
                  <Link href={mapHref(c.id)} className={s.link}>
                    All {passages.length + (passages.length < byColumn.get(c.id)!.length ? 1 : 0)} passages in {c.label}
                  </Link>
                ) : null}
              </section>
            );
          })}
      </main>
    </>
  );
}
