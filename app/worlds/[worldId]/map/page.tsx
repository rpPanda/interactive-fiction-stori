import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { getCellPassages, getWorldMap, isKind, KINDS, passageLabel, unitWord, type Kind, type Status, type WorldMap } from "@/src/viewer/map";
import { namesPattern } from "@/src/viewer/highlight";
import { passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { countPairs, getPairsMap } from "@/src/viewer/relationships";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { ChartSkeleton, PresenceChart } from "../../chart";
import { Editable } from "../../edit-form";
import { Legend } from "../../marks";
import { Prose } from "../../prose";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "World map" };

type Props = {
  params: Promise<{ worldId: string }>;
  searchParams: Promise<{ kind?: string; cell?: string; once?: string }>;
};

export default function WorldPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={`${s.page} ${s.mapPage}`}>
            <ChartSkeleton />
          </main>
        </>
      }
    >
      <World {...props} />
    </Suspense>
  );
}

async function World({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  const query = await searchParams;
  if (!UUID.test(worldId)) notFound();
  const pairs = query.kind === "pairs";
  const kind: Kind = isKind(query.kind) ? query.kind : "character";
  const kindLabel = pairs ? "Pairs" : KINDS.find((k) => k.kind === kind)!.label;
  const [entityId, columnId] = (query.cell ?? "").split(".");
  const selected = UUID.test(entityId ?? "") && UUID.test(columnId ?? "") ? { entityId, columnId } : undefined;
  const showOnce = query.once === "1";

  await requireWorld(worldId, "view");
  const db = viewerDb();
  const [map, pairMap, pairCount] = await Promise.all([
    getWorldMap(db, worldId, kind),
    pairs ? getPairsMap(db, worldId) : null,
    countPairs(db, worldId),
  ]);
  if (!map) notFound();
  const books = map.works.map((w) => w.title).join(", ");
  const href = (next: { kind?: Kind | "pairs"; cell?: string | null; once?: boolean }) => {
    const p = new URLSearchParams();
    const k = next.kind ?? (pairs ? "pairs" : kind);
    if (k !== "character") p.set("kind", k);
    const cell = next.cell === undefined ? query.cell : next.cell;
    if (cell) p.set("cell", cell);
    if (next.once ?? showOnce) p.set("once", "1");
    const qs = p.toString();
    return `/worlds/${worldId}/map${qs ? `?${qs}` : ""}`;
  };
  const total = [...map.kindCounts.values()].reduce((a, b) => a + b, 0);
  const statuses = [...new Set([...map.rows, ...(showOnce ? map.namedOnce : [])].flatMap((r) => r.status))].sort() as Status[];
  const titled = map.columns.some((c) => c.title);
  const unit = unitWord(map.columns.map((c) => c.label));

  return (
    <>
      <Masthead world={map.world} books={books} current={kind === "place" && !pairs ? "places" : "people"} heading />
      {editingEnabled() ? <AskBar worldId={worldId} /> : null}
      <main className={`${s.page} ${s.mapPage}`}>
        {total === 0 ? (
          <section className={s.section}>
            <h2 className={s.heading}>No entities yet</h2>
            <p className={s.lede}>
              The survey has not run for this world. Run <code>npm run survey -- --work {map.works[0]?.slug ?? "<work>"}</code> to build its
              cast and places from the book.
            </p>
          </section>
        ) : (
          <>
            <div className={s.toolbar}>
              <nav className={s.tabs} aria-label="Kinds">
                {KINDS.map((k) => (
                  <Link key={k.kind} href={href({ kind: k.kind, cell: null, once: false })} aria-current={!pairs && k.kind === kind ? "page" : undefined}>
                    {k.label}
                    <span>{map.kindCounts.get(k.kind) ?? 0}</span>
                  </Link>
                ))}
                <Link href={href({ kind: "pairs", cell: null, once: false })} aria-current={pairs ? "page" : undefined}>
                  Pairs
                  <span>{pairCount}</span>
                </Link>
              </nav>
              <Legend statuses={pairs ? [] : statuses} unit={unit} counting={pairs ? "Interactions" : undefined} />
            </div>
            {titled ? (
              <div className={s.keyTop}>
                <Key columns={map.columns} unit={unit} />
              </div>
            ) : (
              <p className={s.meta}>
                {map.columns.length} {unit}s, numbered across the top.
              </p>
            )}
            {pairMap ? (
              pairMap.rows.length ? (
                <PresenceChart
                  worldId={worldId}
                  kindLabel="Pairs"
                  columns={pairMap.columns}
                  rows={pairMap.rows}
                  namedOnce={[]}
                  showOnce={false}
                  rowHref={(key) => `/worlds/${worldId}/pairs/${key.replace(".", "/")}`}
                  cellHref={(key, c) => `/worlds/${worldId}/pairs/${key.replace(".", "/")}#part-${c}`}
                  onceHref=""
                  counts={["interaction", "interactions"]}
                />
              ) : (
                <p className={s.lede}>
                  No relationships yet. Run <code>npm run relationships -- --world {worldId}</code> to find them in the book.
                </p>
              )
            ) : map.rows.length + map.namedOnce.length === 0 ? (
              <p className={s.lede}>No {kindLabel.toLowerCase()} in this world.</p>
            ) : (
              <PresenceChart
                worldId={worldId}
                kindLabel={kindLabel}
                columns={map.columns}
                rows={map.rows}
                namedOnce={map.namedOnce}
                showOnce={showOnce}
                selected={selected}
                cellHref={(e, c) => `${href({ cell: `${e}.${c}` })}#passages`}
                onceHref={href({ once: !showOnce })}
              />
            )}
            {editingEnabled() && !pairs ? (
              <Editable
                key={kind}
                fields={{ worldId, kind }}
                intent="add"
                label={`Add to ${kindLabel.toLowerCase()}…`}
                save="Add"
                className={s.ledgerEdit}
                view={<p className={s.meta}>Missing someone or something? Add it; its mentions are found from its names.</p>}
              >
                <label className={s.field}>
                  <span>Name, as the book prints it</span>
                  <input name="name" required maxLength={120} className={s.input} autoComplete="off" />
                </label>
                <label className={s.field}>
                  <span>Other names, separated by commas</span>
                  <input name="aliases" className={s.input} autoComplete="off" />
                </label>
                <label className={s.field}>
                  <span>Description, one line</span>
                  <input name="description" maxLength={200} className={s.input} autoComplete="off" />
                </label>
              </Editable>
            ) : null}
            {titled ? (
              <details className={`${s.details} ${s.keyBelow}`}>
                <summary>
                  Titles of the {map.columns.length} {unit}s
                </summary>
                <Key columns={map.columns} unit={unit} />
              </details>
            ) : null}
            {selected ? (
              <Suspense fallback={<p className={s.meta}>Finding the passages…</p>}>
                <CellPassages worldId={worldId} entityId={selected.entityId} columnId={selected.columnId} unit={unit} closeHref={href({ cell: null })} />
              </Suspense>
            ) : null}
          </>
        )}
      </main>
    </>
  );
}

function Key({ columns, unit }: { columns: WorldMap["columns"]; unit: string }) {
  return (
    <ol className={s.key} aria-label={`The ${columns.length} ${unit}s`}>
      {columns.map((c) => (
        <li key={c.id}>
          <b>{c.index}</b>
          {c.title ?? c.label}
        </li>
      ))}
    </ol>
  );
}

async function CellPassages({ worldId, entityId, columnId, unit, closeHref }: { worldId: string; entityId: string; columnId: string; unit: string; closeHref: string }) {
  const found = await getCellPassages(viewerDb(), worldId, entityId, columnId);
  if (!found) return null;
  const { entity, forms, column, passages } = found;
  const names = namesPattern(forms);
  const mentions = passages.reduce((n, p) => n + p.count, 0);
  return (
    <section id="passages" className={s.panel} aria-labelledby="passages-heading">
      <div className={s.panelHead}>
        <div>
          <h2 id="passages-heading" className={s.heading}>
            <Link href={`/worlds/${worldId}/entities/${entity.id}`}>{entity.name}</Link> in {column.label}
          </h2>
          <p className={s.meta}>
            {mentions} {mentions === 1 ? "mention" : "mentions"} in {passages.length} {passages.length === 1 ? "passage" : "passages"}
          </p>
        </div>
        <Link href={closeHref} scroll={false} className={s.link}>
          Close passages
        </Link>
      </div>
      <ol className={s.passages}>
        {passages.map((p) => (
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
    </section>
  );
}
