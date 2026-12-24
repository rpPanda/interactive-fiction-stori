import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { getPair, pairKey, standingsOver, type InteractionRow } from "@/src/viewer/relationships";
import { getFlagged } from "@/src/viewer/review";
import { AXIS_LABEL, STANDING_LABEL, standingWords } from "@/src/world/describe";
import { currentState, editingEnabled } from "@/src/world/edits";
import { interactionToken, resolveEntity } from "@/src/world/reducer";
import { AXES } from "@/src/world/operations";
import { AskBar } from "../../../../ask";
import { ActionForm, Editable } from "../../../../edit-form";
import { InteractionFields } from "../../../../interaction-fields";
import { LastEdit } from "../../../../last-edit";
import { Masthead } from "../../../../room";
import { Flagged } from "../../../../flagged";
import s from "../../../../viewer.module.css";

export const metadata: Metadata = { title: "Relationship" };

type Props = { params: Promise<{ worldId: string; a: string; b: string }>; searchParams: Promise<{ at?: string; edited?: string }> };

export default function PairPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Pair {...props} />
    </Suspense>
  );
}

async function Pair({ params, searchParams }: Props) {
  await connection();
  const { worldId, a, b } = await params;
  const query = await searchParams;
  if (![worldId, a, b].every((x) => UUID.test(x)) || a === b) notFound();
  const world = await requireWorld(worldId, "view");
  const db = viewerDb();
  // The page, its forms and their tokens all come from one snapshot: the log and its projections commit together, so a
  // repeatable read sees them agree, and a form can never pair a newer token with an older moment.
  const read = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const pair = await getPair(trx, worldId, a, b);
      if (!pair) return null;
      const flagged = (await getFlagged(trx, worldId)).filter((f) => f.pair === pairKey(a, b));
      const state = editingEnabled() ? await currentState(trx, worldId) : null;
      return { pair, flagged, state };
    });
  if (!read) notFound();
  const { pair, flagged } = read;
  const { first, second, columns, interactions, texts } = pair;
  const unit = unitWord(columns.map((c) => c.label));
  const editing = editingEnabled() && first.status === "active" && second.status === "active";
  // Forms carry a fingerprint of the moment they show, so a stale tab cannot overwrite a newer edit.
  const state = editing ? read.state : null;
  const token = (id: string) => (state ? interactionToken(state, id) : "");
  const formValue = (i: InteractionRow) => {
    const now = state?.interactions[i.id];
    if (!state || !now) return i;
    return { ...now, fromId: resolveEntity(state, now.fromId) ?? i.fromId };
  };
  const here = `/worlds/${worldId}/pairs/${a}/${b}`;

  // The time slider: standings as of the end of a chosen part, by its place across all the world's books.
  const order = new Map(columns.map((c, i) => [c.id, i]));
  const inked = [...new Set(interactions.map((i) => i.columnId))].map((id) => columns.find((c) => c.id === id)!);
  const asOf = columns.find((c) => c.id === query.at) ?? null;
  const upTo = asOf ? interactions.filter((i) => (order.get(i.columnId) ?? 0) <= order.get(asOf.id)!) : interactions;
  const directions = [
    { from: first, toward: second },
    { from: second, toward: first },
  ].map((d) => ({ ...d, ...standingsOver(upTo, d.from.id, d.toward.id) }));
  const byColumn = new Map<string, InteractionRow[]>();
  for (const i of interactions) byColumn.set(i.columnId, [...(byColumn.get(i.columnId) ?? []), i]);
  const nameOf = (id: string) => (id === first.id ? first.name : second.name);

  return (
    <>
      <Masthead world={world} current="people" />
      {editingEnabled() ? <AskBar worldId={worldId} entity={{ id: first.id, name: first.name }} /> : null}
      <main id="main" className={`${s.page} ${s.measure}`}>
        {editingEnabled() ? <LastEdit worldId={worldId} seq={query.edited} /> : null}
        <div>
          <h1 className={s.title}>
            <Link href={`/worlds/${worldId}/entities/${first.id}`}>{first.name}</Link> and{" "}
            <Link href={`/worlds/${worldId}/entities/${second.id}`}>{second.name}</Link>
          </h1>
          <p className={s.lede}>
            How each regards the other, from {interactions.length} {interactions.length === 1 ? "moment" : "moments"} in the book. The latest moment that
            shows an axis sets where it stands.
          </p>
        </div>

        <section className={s.section} aria-labelledby="standing">
          <div className={s.panelHead}>
            <h2 id="standing" className={s.heading}>
              Where they stand{asOf ? ` after ${asOf.label}` : " at the end"}
            </h2>
            {inked.length > 1 ? (
              <form method="get" className={s.addRow}>
                <label className={s.field}>
                  <span>As of</span>
                  <select name="at" defaultValue={asOf?.id ?? ""} className={s.input}>
                    <option value="">The end of the book</option>
                    {inked.map((c) => (
                      <option key={c.id} value={c.id}>
                        After {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className={s.button}>
                  Show
                </button>
              </form>
            ) : null}
          </div>
          <div className={s.tableScroll} role="region" aria-labelledby="standing" tabIndex={0}>
            <table className={s.standings} aria-labelledby="standing">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Axis</span>
                  </th>
                  {directions.map((d) => (
                    <th key={d.from.id} scope="col">
                      {d.from.name} → {d.toward.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {AXES.map((axis) => (
                  <tr key={axis}>
                    <th scope="row">{AXIS_LABEL[axis]}</th>
                    {directions.map((d) => {
                      const now = d.now[axis];
                      const arc = d.arcs[axis] ?? [];
                      return (
                        <td key={d.from.id}>
                          {now ? <strong>{STANDING_LABEL[now]}</strong> : <span className={s.meta}>Not shown</span>}
                          {now && d.shown[axis] ? <span className={s.meta}>last shown in {columns.find((c) => c.id === d.shown[axis])?.label}</span> : null}
                          {arc.length > 1 ? <span className={s.meta}>{arc.map((w) => STANDING_LABEL[w]).join(" → ")}</span> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {flagged.length ? (
          <section className={s.section} aria-labelledby="review">
            <h2 id="review" className={s.heading}>
              Waiting for review
            </h2>
            <p className={s.meta}>Found in the book but not applied: a check doubted them. Accept to add one to the relationship.</p>
            <ol className={s.ledger}>
              {flagged.map((f) => (
                <Flagged key={f.id} worldId={worldId} item={f} unit={unit} editing={editing} back={here} />
              ))}
            </ol>
          </section>
        ) : null}

        {columns
          .filter((c) => byColumn.has(c.id))
          .map((c) => (
            <section key={c.id} id={`part-${c.id}`} className={s.section} aria-label={c.label}>
              <h2 className={s.heading}>
                {c.label}
                {c.title && !c.label.includes(c.title) ? ` ${c.title}` : ""}
              </h2>
              <ol className={s.lines}>
                {byColumn.get(c.id)!.map((i) => {
                  const view = (
                    <>
                      <h3 className={s.lineLabel}>
                        {nameOf(i.fromId)} → {nameOf(i.towardId)}: {standingWords(i.standings)}
                      </h3>
                      <p className={s.lineText}>
                        {i.summary}
                        {i.certainty === "implied" ? <span className={s.meta}> Implied.</span> : null}
                      </p>
                    </>
                  );
                  return (
                    <li key={i.id} className={s.line}>
                      {editing ? (
                        <Editable fields={{ worldId, interactionId: i.id, token: token(i.id) }} intent="relationship.revise" view={view}>
                          <InteractionFields a={first} b={second} value={formValue(i)} />
                        </Editable>
                      ) : (
                        view
                      )}
                      <ol className={s.samples}>
                        {i.passages.map((p) => (
                          <li key={p}>
                            <blockquote>{i.quote && p === i.passages[0] ? `\u201c${i.quote}\u201d` : (texts.get(p) ?? "")}</blockquote>
                            <Link href={passageHref(p)} className={s.link}>
                              {passageLabel(p, unit, false)}
                            </Link>
                          </li>
                        ))}
                      </ol>
                      {editing ? (
                        <ActionForm fields={{ worldId, interactionId: i.id, token: token(i.id), back: here }}>
                          <button type="submit" name="intent" value="relationship.remove" className={s.textButton}>
                            Remove this moment
                          </button>
                        </ActionForm>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}

        {editing ? (
          <section className={s.section} aria-labelledby="add">
            <h2 id="add" className={s.heading}>
              A moment the book shows
            </h2>
            <Editable
              fields={{ worldId }}
              intent="relationship.interact"
              label="Add a moment…"
              save="Add"
              view={<p className={s.meta}>Missing a moment between them? Add it with words from the book; code finds the paragraph.</p>}
            >
              <InteractionFields a={first} b={second} parts={columns.map((c) => ({ address: c.address, label: c.title && !c.label.includes(c.title) ? `${c.label} ${c.title}` : c.label }))} />
            </Editable>
          </section>
        ) : null}
      </main>
    </>
  );
}
