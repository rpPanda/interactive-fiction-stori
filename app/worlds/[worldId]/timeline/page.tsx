import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { loadEvents, storyOrder, worldAfter, type FactRow } from "@/src/viewer/facts";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { loadInteractions, pairKey, standingList, standingsOver } from "@/src/viewer/relationships";
import { standingWords } from "@/src/world/describe";
import { currentState, editingEnabled } from "@/src/world/edits";
import { recordToken } from "@/src/world/reducer";
import { ActionForm, Editable } from "../../edit-form";
import { RovingList } from "../../grid-keys";
import { LastEdit } from "../../last-edit";
import { AskBar } from "../../ask";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";
import { cut } from "../../wording";

export const metadata: Metadata = { title: "Timeline" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ at?: string; order?: string; edited?: string }> };

export default function TimelinePage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Timeline {...props} />
    </Suspense>
  );
}

const PAIRS_SHOWN = 12;

async function Timeline({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  const query = await searchParams;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const editing = editingEnabled();
  // Events and the tokens their forms carry come from one snapshot.
  const { columns, events, state, dependencies } = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => ({
      ...(await loadEvents(trx, worldId)),
      state: editing ? await currentState(trx, worldId) : null,
      dependencies: ((await trx.selectFrom("world_derived").select("dependencies").where("world_id", "=", worldId).executeTakeFirst())?.dependencies ?? {}) as Record<string, string[]>,
    }));
  const story = query.order === "story";
  const unit = unitWord(columns.map((c) => c.label));
  const t = columns.findIndex((c) => c.id === query.at);
  const here = (i: number) => `/worlds/${worldId}/timeline?at=${columns[i].id}#after`;
  const title = (i: number) => (columns[i].title && !columns[i].label.includes(columns[i].title!) ? `${columns[i].label} ${columns[i].title}` : columns[i].label);
  const byColumn = new Map<number, typeof events>();
  for (const e of events) byColumn.set(e.column, [...(byColumn.get(e.column) ?? []), e]);
  const summaryOf = new Map(events.map((e) => [e.id, e.summary]));
  const back = `/worlds/${worldId}/timeline`;
  const eventLine = (e: (typeof events)[number], withPart: boolean) => (
    <li key={e.id} className={s.line}>
      <p className={s.lineText}>
        {e.summary}
        {e.told === "recalled" ? (
          <span className={s.meta}>
            {" "}
            {!e.placed
              ? "Told later; not yet placed in the story."
              : `Told later; happened ${e.after ? `after \u201c${cut(summaryOf.get(e.after) ?? "another event", 80)}\u201d` : "before the book begins"}.`}
          </span>
        ) : null}
        {withPart ? <span className={s.meta}> \u00b7 {title(e.column)}</span> : null}
      </p>
      {dependencies[e.id]?.length ? (
        <p className={s.meta}>
          Could not happen without: {dependencies[e.id].map((d) => `\u201c${cut(summaryOf.get(d) ?? "an event", 70)}\u201d`).join("; ")}
        </p>
      ) : null}
      <p className={s.meta}>
        {e.participants.map((p, k) => (
          <span key={p.id}>
            {k ? ", " : ""}
            <Link href={`/worlds/${worldId}/entities/${p.id}`} className={s.link}>
              {p.name}
            </Link>
          </span>
        ))}
        {e.place ? (
          <>
            {" \u00b7 at "}
            <Link href={`/worlds/${worldId}/entities/${e.place.id}`} className={s.link}>
              {e.place.name}
            </Link>
          </>
        ) : null}
      </p>
      {e.passages[0] ? (
        <ol className={s.samples}>
          <li>
            <blockquote>&ldquo;{e.quote}&rdquo;</blockquote>
            <Link href={passageHref(e.passages[0])} className={s.link}>
              {passageLabel(e.passages[0], unit, false)}
            </Link>
          </li>
        </ol>
      ) : null}
      {state && state.events[e.id] ? (
        <div className={s.actions}>
          {e.told === "recalled" ? (
            <Editable fields={{ worldId, eventId: e.id, token: recordToken(state, "event", e.id), back }} intent="event.after" label="Where in the story…" view={null}>
              <label className={s.field}>
                <span>Happened after</span>
                <select name="after" defaultValue={e.placed ? (e.after ?? "") : ""} className={s.input}>
                  <option value="">Before the book begins</option>
                  {events
                    .filter((o) => o.id !== e.id)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {title(o.column)}: {cut(o.summary, 90)}
                      </option>
                    ))}
                </select>
              </label>
            </Editable>
          ) : null}
          {dependencies[e.id]?.length ? (
            <ActionForm fields={{ worldId, eventId: e.id, token: recordToken(state, "event", e.id), back }}>
              <button type="submit" name="intent" value="event.undepend" className={s.textButton}>
                Clear what it depends on
              </button>
            </ActionForm>
          ) : null}
          <ActionForm fields={{ worldId, eventId: e.id, token: recordToken(state, "event", e.id), back }}>
            <button type="submit" name="intent" value="event.remove" className={s.textButton}>
              Remove
            </button>
          </ActionForm>
        </div>
      ) : null}
    </li>
  );

  return (
    <>
      <Masthead world={world} current="workings" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main id="main" className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={query.edited} /> : null}
        <div>
          <h1 className={s.title}>Timeline</h1>
          <p className={s.lede}>
            What happens, {unit} by {unit}, in the order the book tells it. Choose a {unit} to see the world as it stands at its end: where everyone
            is, what ties them, what has become known.
          </p>
        </div>
        <form method="get" className={s.addRow}>
          <label className={s.field}>
            <span>The world after</span>
            <select name="at" defaultValue={t >= 0 ? columns[t].id : ""} className={s.input}>
              <option value="" disabled>
                Choose a {unit}
              </option>
              {columns.map((c, i) => (
                <option key={c.id} value={c.id}>
                  {title(i)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={s.button}>
            Show
          </button>
        </form>
        {t >= 0 ? <After worldId={worldId} t={t} unit={unit} prev={t > 0 ? here(t - 1) : null} next={t < columns.length - 1 ? here(t + 1) : null} label={title(t)} /> : null}

        {events.length === 0 ? (
          <p className={s.meta}>
            No events have been found in the book yet.
          </p>
        ) : null}
        <nav className={s.tabs} aria-label="Order">
          <Link href={`/worlds/${worldId}/timeline`} aria-current={story ? undefined : "page"}>
            As the book tells it
          </Link>
          <Link href={`/worlds/${worldId}/timeline?order=story`} aria-current={story ? "page" : undefined}>
            In story order
          </Link>
        </nav>
        <RovingList>
          {story ? (
            <section className={s.section} aria-label="Events in story order">
              <p className={s.meta}>Events the book tells after the fact are moved to where they happened. Facts still date from the {unit} that states them.</p>
              <ol className={s.lines}>{storyOrder(events).map((e) => eventLine(e, true))}</ol>
            </section>
          ) : (
            [...byColumn].map(([i, list]) => (
              <section key={columns[i].id} className={s.section} aria-labelledby={`events-${i}`}>
                <div className={s.panelHead}>
                  <h2 id={`events-${i}`} className={s.heading}>
                    {title(i)}
                  </h2>
                  <Link href={here(i)} className={s.link}>
                    The world after this {unit}
                  </Link>
                </div>
                <ol className={s.lines}>{list.map((e) => eventLine(e, false))}</ol>
              </section>
            ))
          )}
        </RovingList>
      </main>
    </>
  );
}

function FactLine({ worldId, f, since }: { worldId: string; f: FactRow; since?: string }) {
  return (
    <li>
      <Link href={`/worlds/${worldId}/entities/${f.subjectId}`} className={s.link}>
        {f.subject}
      </Link>{" "}
      {f.label}{" "}
      <Link href={`/worlds/${worldId}/entities/${f.objectId}`} className={s.link}>
        {f.object}
      </Link>
      {f.status === "disputed" ? <span className={s.meta}> Disputed.</span> : null}
      {since ? <span className={s.meta}> {since}</span> : null}
    </li>
  );
}

/** The time slider's panel: the world as it stands at the end of part `t`. */
async function After({ worldId, t, unit, prev, next, label }: { worldId: string; t: number; unit: string; prev: string | null; next: string | null; label: string }) {
  const db = viewerDb();
  const [at, { columns, interactions }] = await Promise.all([worldAfter(db, worldId, t), loadInteractions(db, worldId)]);
  const order = new Map(columns.map((c, i) => [c.id, i]));
  const upTo = interactions.filter((i) => (order.get(i.columnId) ?? Infinity) <= t);
  const pairs = new Map<string, typeof upTo>();
  for (const i of upTo) pairs.set(pairKey(i.fromId, i.towardId), [...(pairs.get(pairKey(i.fromId, i.towardId)) ?? []), i]);
  const names = new Map([...at.whereabouts, ...at.ties].flatMap((f) => [[f.subjectId, f.subject], [f.objectId, f.object]] as const));
  const nameIds = [...new Set(upTo.flatMap((i) => [i.fromId, i.towardId]))].filter((id) => !names.has(id));
  if (nameIds.length) for (const e of await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", nameIds).execute()) names.set(e.id, e.name);
  const top = [...pairs].sort((a, b) => b[1].length - a[1].length).slice(0, PAIRS_SHOWN);
  const since = (f: FactRow) => (f.from < t ? `since ${columns[f.from].label}` : `from this ${unit}`);

  return (
    <section id="after" className={s.panel} aria-labelledby="after-heading">
      <div className={s.panelHead}>
        <h2 id="after-heading" className={s.heading}>
          After {label}
        </h2>
        <span className={s.actions}>
          {prev ? (
            <Link href={prev} className={s.link}>
              Previous {unit}
            </Link>
          ) : null}
          {next ? (
            <Link href={next} className={s.link}>
              Next {unit}
            </Link>
          ) : null}
        </span>
      </div>
      <div className={s.afterGrid}>
        <div>
          <h3 className={s.lineLabel}>Where people are</h3>
          {at.whereabouts.length ? (
            <ul className={s.list}>
              {at.whereabouts.map((f) => (
                <FactLine key={f.id} worldId={worldId} f={f} since={since(f)} />
              ))}
            </ul>
          ) : (
            <p className={s.meta}>Nothing recorded yet.</p>
          )}
          <h3 className={s.lineLabel}>Ties that hold</h3>
          {at.ties.length ? (
            <ul className={s.list}>
              {at.ties.map((f) => (
                <FactLine key={f.id} worldId={worldId} f={f} since={since(f)} />
              ))}
            </ul>
          ) : (
            <p className={s.meta}>Nothing recorded yet.</p>
          )}
          {at.ended.length ? (
            <>
              <h3 className={s.lineLabel}>Ended in this {unit}</h3>
              <ul className={s.list}>
                {at.ended.map((f) => (
                  <FactLine key={f.id} worldId={worldId} f={f} />
                ))}
              </ul>
            </>
          ) : null}
        </div>
        <div>
          <h3 className={s.lineLabel}>How they stand</h3>
          {top.length ? (
            <ul className={s.list}>
              {top.map(([key, list]) => {
                const [a, b] = key.split(".");
                const ab = standingWords(standingList(standingsOver(list, a, b).now));
                const ba = standingWords(standingList(standingsOver(list, b, a).now));
                return (
                  <li key={key}>
                    <Link href={`/worlds/${worldId}/pairs/${a}/${b}?at=${columns[t].id}`} className={s.link}>
                      {names.get(a)} and {names.get(b)}
                    </Link>
                    {ab ? <span className={s.meta}> {names.get(a)} {ab} {names.get(b)}.</span> : null}
                    {ba ? <span className={s.meta}> {names.get(b)} {ba} {names.get(a)}.</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={s.meta}>No moments yet.</p>
          )}
          <h3 className={s.lineLabel}>What has become known</h3>
          {at.knowledge.length ? (
            <ul className={s.list}>
              {at.knowledge
                .slice(-12)
                .reverse()
                .map((k) => (
                  <li key={k.id}>
                    {k.who} {k.act}
                    {k.other ? ` ${k.act === "reveals" ? "to" : "from"} ${k.other.name}` : ""}: {k.what} <span className={s.meta}>({columns[k.column].label})</span>
                  </li>
                ))}
            </ul>
          ) : (
            <p className={s.meta}>Nothing recorded yet.</p>
          )}
          {at.claims.length ? <p className={s.meta}>Not counted above: {at.claims.length} things characters have claimed so far, which may be false.</p> : null}
        </div>
      </div>
    </section>
  );
}
