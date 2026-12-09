import Link from "next/link";
import type { Column, MapRow } from "@/src/viewer/map";
import { inkStep } from "@/src/viewer/map";
import { GridKeys } from "./grid-keys";
import { StatusMark, Tick } from "./marks";
import s from "./viewer.module.css";

type Props = {
  worldId: string;
  kindLabel: string;
  columns: Column[];
  rows: MapRow[];
  namedOnce: MapRow[];
  showOnce: boolean;
  /** Builds the link for a cell, and for the named-once toggle. */
  cellHref: (entityId: string, columnId: string) => string;
  onceHref: string;
  selected?: { entityId: string; columnId: string };
  /** One entity's own row: no name or marks columns, the page heading already names it. */
  bare?: boolean;
  /** Where a row's name leads; an entity's page unless given. */
  rowHref?: (rowId: string) => string;
  /** What a cell counts, singular and plural. */
  counts?: [string, string];
  /** Rows whose page the author has checked get a drawn tick in the marks column. */
  checked?: Set<string>;
};

export function PresenceChart({
  worldId,
  kindLabel,
  columns,
  rows,
  namedOnce,
  showOnce,
  cellHref,
  onceHref,
  selected,
  bare = false,
  rowHref = (id) => `/worlds/${worldId}/entities/${id}`,
  counts = ["mention", "mentions"],
  checked,
}: Props) {
  const visible = showOnce ? [...rows, ...namedOnce] : rows;
  const firstInked = (() => {
    if (selected) return `${selected.entityId}.${selected.columnId}`;
    for (const row of visible) for (const c of columns) if (row.cells.get(c.id)) return `${row.id}.${c.id}`;
    return null;
  })();
  const workStarts = new Set(columns.filter((c, i) => i > 0 && columns[i - 1].workSlug !== c.workSlug).map((c) => c.id));

  const renderRow = (row: MapRow, r: number) => (
    <tr key={row.id} data-current={selected?.entityId === row.id ? "" : undefined}>
      {bare ? null : (
        <>
          <th scope="row" className={s.nameCell}>
            <Link href={rowHref(row.id)} prefetch={false} title={row.description || undefined}>
              {row.name}
            </Link>
            {row.status.length || checked?.has(row.id) ? (
              <span className={s.inlineMarks}>
                {checked?.has(row.id) ? <Tick /> : null}
                {row.status.map((status) => (
                  <StatusMark key={status} status={status} />
                ))}
              </span>
            ) : null}
          </th>
          <td className={s.gutterCell}>
            <span className={s.marks}>
              {checked?.has(row.id) ? <Tick /> : null}
              {row.status.map((status) => (
                <StatusMark key={status} status={status} />
              ))}
            </span>
          </td>
        </>
      )}
      {columns.map((c, ci) => {
        const count = row.cells.get(c.id) ?? 0;
        const key = `${row.id}.${c.id}`;
        return (
          <td key={c.id} className={workStarts.has(c.id) ? s.workHead : undefined}>
            {count ? (
              <Link
                href={cellHref(row.id, c.id)}
                prefetch={false}
                scroll={false}
                className={s.cell}
                data-step={inkStep(count)}
                data-r={r}
                data-c={ci}
                tabIndex={key === firstInked ? 0 : -1}
                aria-current={selected && key === `${selected.entityId}.${selected.columnId}` ? "true" : undefined}
                aria-label={`${row.name}, ${c.label}: ${count} ${count === 1 ? counts[0] : counts[1]}`}
                title={`${row.name} · ${c.label} · ${count}`}
              />
            ) : null}
          </td>
        );
      })}
    </tr>
  );

  return (
    <div className={bare ? `${s.chartFrame} ${s.bare}` : s.chartFrame}>
      <GridKeys className={s.chartScroll}>
        <table className={s.chart} style={{ ["--cols" as string]: columns.length }}>
          <caption className="visually-hidden">
            {kindLabel} by part of the book. Each inked cell opens what happens there.
          </caption>
          <colgroup>
            {bare ? null : <col className={s.nameCol} />}
            {bare ? null : <col className={s.gutterCol} />}
            {columns.map((c) => (
              <col key={c.id} className={s.dataCol} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {bare ? null : (
                <th scope="col" className={s.nameHead}>
                  Name
                </th>
              )}
              {bare ? null : (
                <th scope="col" className={s.gutterHead}>
                  <span className="visually-hidden">Marks</span>
                </th>
              )}
              {columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  title={c.label}
                  className={workStarts.has(c.id) ? s.workHead : undefined}
                  data-current={selected?.columnId === c.id ? "" : undefined}
                >
                  <span aria-hidden="true">{c.index}</span>
                  <span className="visually-hidden">{c.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{visible.map(renderRow)}</tbody>
        </table>
      </GridKeys>
      {namedOnce.length ? (
        <div className={s.onceToggle}>
          <Link href={onceHref} scroll={false} className={s.link}>
            {showOnce ? `Hide the ${namedOnce.length} named once` : `Show ${namedOnce.length} more, each named once`}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function ChartSkeleton() {
  return (
    <div className={s.skeleton} aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} />
      ))}
    </div>
  );
}
