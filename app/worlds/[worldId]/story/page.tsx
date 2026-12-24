import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { getDerived } from "@/src/viewer/derived";
import { loadEvents, type EventRow } from "@/src/viewer/facts";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { bookGroups, memoryCounts, storyGroups } from "@/src/viewer/story";
import { currentState, editingEnabled } from "@/src/world/edits";
import { TENSION_KINDS } from "@/src/world/operations";
import { recordToken, snapshotToken } from "@/src/world/reducer";
import { ActionForm, Editable } from "../../edit-form";
import { LastEdit } from "../../last-edit";
import { Masthead } from "../../room";
import a from "../../author.module.css";
import s from "../../viewer.module.css";
import st from "./story.module.css";
import { EventChoices, WhenField } from "./when";
import { cut } from "../../wording";

export const metadata: Metadata = { title: "Story so far" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ order?: string; edited?: string }> };

export default function StoryPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={a.page} />
        </>
      }
    >
      <Story {...props} />
    </Suspense>
  );
}

const token = (record: unknown) => snapshotToken(record ?? null);
const PASSAGES_SHOWN = 2;
const EXCERPT = 320;
const SUMMARY_IN_MENU = 90;

/** What the kinds of unsettled matter are called to the person who wrote the book; "other" has no name of its own. */
const MATTER_KIND: Record<(typeof TENSION_KINDS)[number], string> = {
  rivalry: "a rivalry",
  debt: "a debt",
  "unreturned feeling": "unreturned feeling",
  secret: "a secret",
  danger: "a danger",
  grievance: "a grievance",
  other: "",
};

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
/** A paragraph cut at a word, with an ellipsis, when it runs long. */
const excerpt = (text: string) => (text.length <= EXCERPT ? text : `${text.slice(0, text.lastIndexOf(" ", EXCERPT))}\u2026`);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function Story({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  const query = await searchParams;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const editing = editingEnabled();
  // Events and the tokens their forms carry come from one snapshot.
  const { columns, events, state } = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => ({ ...(await loadEvents(trx, worldId)), state: editing ? await currentState(trx, worldId) : null }));
  const d = await getDerived(db, worldId);
  const unit = unitWord(columns.map((c) => c.label));
  const byBook = query.order === "book";
  const base = `/worlds/${worldId}/story`;
  // "Chapter 12" from the part's address, not the book's own numeral; with several books the book's title leads.
  const severalBooks = new Set(columns.map((c) => c.workSlug)).size > 1;
  const title = (i: number) => {
    const number = /\/([\d.]+)$/.exec(columns[i].address)?.[1];
    const label = number ? `${capital(unit)} ${number}` : columns[i].label;
    return severalBooks ? `${columns[i].workTitle}: ${label}` : label;
  };
  const memories = memoryCounts(events);
  const groups = byBook ? bookGroups(events) : storyGroups(events);
  const firstUnplaced = events.find((e) => e.told === "recalled" && !e.placed)?.id;
  const summaryOf = new Map(events.map((e) => [e.id, e.summary]));
  const choices = storyGroups(events).flatMap((g) =>
    g.events.map((e) => ({ id: e.id, label: `${cut(e.summary, SUMMARY_IN_MENU)} (${g.column === null ? "before the book begins" : title(g.column)})` })),
  );

  const part = new Map(columns.map((c, i) => [c.address, i]));
  const inBookOrder = <T extends { at: string }>(rows: [string, T][]) => [...rows].sort(([, x], [, y]) => (part.get(x.at) ?? Infinity) - (part.get(y.at) ?? Infinity));
  const seats = inBookOrder(Object.entries(d.seats));
  const matters = [...Object.entries(d.tensions)].sort(([, x], [, y]) => (part.get(x.from) ?? Infinity) - (part.get(y.from) ?? Infinity));
  const invariants = Object.entries(d.invariants);
  const kept = invariants.filter(([, i]) => i.confirmed);
  const suggested = invariants.filter(([, i]) => !i.confirmed);
  const partLabel = (address: string) => {
    const i = part.get(address);
    return i === undefined ? (d.labels.get(address) ?? address) : title(i);
  };
  const who = (ids: string[]) => ids.map((id) => d.names.get(id) ?? "someone").join(", ");

  const passages = (addresses: string[]) =>
    addresses.length ? (
      <div className={st.cites}>
        {addresses.slice(0, PASSAGES_SHOWN).map((address) => (
          <p key={address} className={st.passage}>
            <q>{excerpt(d.texts.get(address) ?? "")}</q>
            <Link href={passageHref(address)}>{passageLabel(address, unit, false)}</Link>
          </p>
        ))}
      </div>
    ) : null;

  const happening = (e: EventRow) => {
    const link = e.passages[0] ? (
      <Link href={passageHref(e.passages[0])} className={st.where}>
        {passageLabel(e.passages[0], unit, false)}
      </Link>
    ) : null;
    const happened = e.placed ? `happened ${e.after ? `after \u201c${cut(summaryOf.get(e.after) ?? "another event", 70)}\u201d` : "before the book begins"}` : "not yet placed in the story";
    const note =
      e.told !== "recalled" ? null : byBook ? `told after the fact; ${happened}` : e.placed ? "told later in the book" : "told later in the book; not yet placed";
    const lead = [e.place?.name, note].filter(Boolean).join(" \u00b7 ");
    return (
      <div>
        <p className={st.what}>{e.summary}</p>
        <p className={st.meta}>
          {lead}
          {lead && link ? (note ? ": " : " \u00b7 ") : ""}
          {link}
        </p>
      </div>
    );
  };

  const event = (e: EventRow) => (
    <li key={e.id} id={e.id === firstUnplaced ? "unplaced" : undefined} className={e.told === "recalled" ? st.told : undefined}>
      {state && state.events[e.id] ? (
        <Editable
          fields={{ worldId, eventId: e.id, token: recordToken(state, "event", e.id), back: base }}
          intent="event.edit"
          label="Not quite"
          view={happening(e)}
          className={st.eventForm}
        >
          <label className={s.field}>
            <span>What happens</span>
            <textarea name="summary" defaultValue={e.summary} required maxLength={400} rows={3} className={s.input} />
          </label>
          {e.told === "recalled" ? (
            <>
              <WhenField eventId={e.id} value={e.placed ? (e.after ?? "") : "unplaced"} unplaced={!e.placed} />
              <p className={a.hint}>Moving it changes nothing in the book. Stories set at the new time will treat it as having happened by then.</p>
            </>
          ) : null}
        </Editable>
      ) : (
        happening(e)
      )}
    </li>
  );

  return (
    <>
      <Masthead world={world} current="story" />
      <main id="main" className={a.page}>
        {editing ? <LastEdit worldId={worldId} seq={query.edited} /> : null}
        <div className={st.head}>
          <h1 className={a.title}>Story so far</h1>
          <p className={a.lede}>
            What happens in your book, and what every story set in it starts from: the moments a reader’s own character can step in, the matters
            still open between people, and what stays true whatever a reader chooses. Correct anything that reads wrong; stories follow this page.
          </p>
        </div>

        <div className={st.desk}>
          <nav className={st.toc} aria-label="On this page">
            <h2>On this page</h2>
            <a href="#happens">
              What happens <span>{events.length}</span>
            </a>
            <a href="#ways">
              Ways in <span>{seats.length}</span>
            </a>
            <a href="#open">
              Unsettled matters <span>{matters.length}</span>
            </a>
            <a href="#true">
              Always true <span>{kept.length}</span>
            </a>
          </nav>

          <div className={st.parts}>
            <section className={st.part} id="happens" aria-labelledby="happens-h">
              <h2 id="happens-h">What happens</h2>
              {events.length ? (
                <>
                  <p className={st.intro}>
                    {plural(events.length, "event")}, {byBook ? "in the order your book tells them" : "in the order they happen"}.{" "}
                    {memories.placed ? (
                      <>
                        <b>{memories.placed}</b> {memories.placed === 1 ? "is a memory, letter or confession" : "are memories, letters or confessions"}, told after the fact
                        {byBook ? "; each says when it happens" : "; we’ve put each where it happens in time"}.{" "}
                      </>
                    ) : null}
                    {memories.unplaced ? (
                      <>
                        <b>{memories.unplaced}</b> {memories.placed ? "more " : "told after the fact "}we couldn’t place; until you do, stories treat{" "}
                        {memories.unplaced === 1 ? "it" : "them"} as past, without a when.
                      </>
                    ) : null}
                  </p>
                  <nav className={st.order} aria-label="Order">
                    <Link href={`${base}#happens`} aria-current={byBook ? undefined : "page"}>
                      As it happens
                    </Link>
                    <Link href={`${base}?order=book#happens`} aria-current={byBook ? "page" : undefined}>
                      As the book tells it
                    </Link>
                  </nav>
                  <p className={st.key}>
                    <span>
                      <i />
                      Told somewhere else in the book, as a memory or a letter
                    </span>
                  </p>
                  <EventChoices choices={choices}>
                    {groups.map((g) => (
                      <div key={g.column ?? "before"}>
                        <h3 className={st.ch}>{g.column === null ? "Before the book begins" : title(g.column)}</h3>
                        <ol className={st.events}>{g.events.map(event)}</ol>
                      </div>
                    ))}
                  </EventChoices>
                  {memories.unplaced ? (
                    <div className={st.tail}>
                      <a href="#unplaced" className={a.link}>
                        Place the {memories.unplaced === 1 ? "memory" : `${memories.unplaced} memories`}
                      </a>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className={st.intro}>Nothing has been found yet. The events appear here once your book has been read.</p>
              )}
            </section>

            <section className={st.part} id="ways" aria-labelledby="ways-h">
              <h2 id="ways-h">Ways in</h2>
              <p className={st.intro}>
                Moments where a reader’s own character can join the book without changing what happens in it: someone new in the room, with a reason to
                be there. Each story begins at one of these.
              </p>
              {seats.length ? (
                <ol className={st.ways}>
                  {seats.map(([id, seat]) => {
                    const view = (
                      <div className={st.body}>
                        <h3>{capital(seat.role)}</h3>
                        <p className={st.text}>{seat.text}</p>
                        {seat.meets.length ? (
                          <p className={st.meets}>
                            <b>Meets first:</b> {who(seat.meets)}
                          </p>
                        ) : null}
                      </div>
                    );
                    return (
                      <li key={id}>
                        <p className={st.at}>{partLabel(seat.at)}</p>
                        <div className={st.body}>
                          {state ? (
                            <Editable fields={{ worldId, seatId: id, token: token(seat) }} intent="seat.set" view={view}>
                              <label className={s.field}>
                                <span>Who joins</span>
                                <input name="role" defaultValue={seat.role} required maxLength={120} className={s.input} autoComplete="off" />
                              </label>
                              <label className={s.field}>
                                <span>Why they fit here</span>
                                <textarea name="text" defaultValue={seat.text} required maxLength={800} rows={4} className={s.input} />
                              </label>
                            </Editable>
                          ) : (
                            view
                          )}
                          {passages(seat.passages)}
                          {state ? (
                            <ActionForm fields={{ worldId, seatId: id, token: token(seat), back: base }}>
                              <button type="submit" name="intent" value="seat.remove" className={s.textButton}>
                                Remove
                              </button>
                            </ActionForm>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className={st.empty}>No ways in yet.</p>
              )}
            </section>

            <section className={st.part} id="open" aria-labelledby="open-h">
              <h2 id="open-h">Unsettled matters</h2>
              <p className={st.intro}>
                What the book leaves open between people for a while: feelings not yet returned, secrets, debts, rivalries. A story set while one is open
                lets its reader feel it close by. How the book settles it stays as written.
              </p>
              {matters.length ? (
                <ol className={st.matters}>
                  {matters.map(([id, matter]) => {
                    const view = (
                      <div className={st.body}>
                        <p className={st.stake}>{matter.stake}</p>
                        <dl>
                          <dt>Who</dt>
                          <dd>{who(matter.parties)}</dd>
                          <dt>What could stir it</dt>
                          <dd>{matter.trigger}</dd>
                        </dl>
                      </div>
                    );
                    return (
                      <li key={id}>
                        <p className={st.at}>
                          {partLabel(matter.from)}
                          {MATTER_KIND[matter.nature] ? <small>{MATTER_KIND[matter.nature]}</small> : null}
                        </p>
                        <div className={st.body}>
                          {state ? (
                            <Editable fields={{ worldId, tensionId: id, token: token(matter) }} intent="tension.set" view={view}>
                              <label className={s.field}>
                                <span>What kind</span>
                                <select name="nature" defaultValue={matter.nature} className={s.input}>
                                  {TENSION_KINDS.map((k) => (
                                    <option key={k} value={k}>
                                      {MATTER_KIND[k].replace(/^an? /, "") || "something else"}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className={s.field}>
                                <span>What is at stake</span>
                                <textarea name="stake" defaultValue={matter.stake} required maxLength={800} rows={3} className={s.input} />
                              </label>
                              <label className={s.field}>
                                <span>What could stir it</span>
                                <textarea name="trigger" defaultValue={matter.trigger} required maxLength={800} rows={2} className={s.input} />
                              </label>
                            </Editable>
                          ) : (
                            view
                          )}
                          {passages(matter.passages)}
                          {state ? (
                            <ActionForm fields={{ worldId, tensionId: id, token: token(matter), back: base }}>
                              <button type="submit" name="intent" value="tension.remove" className={s.textButton}>
                                Remove
                              </button>
                            </ActionForm>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className={st.empty}>No unsettled matters yet.</p>
              )}
            </section>

            <section className={st.part} id="true" aria-labelledby="true-h">
              <h2 id="true-h">Always true</h2>
              <p className={st.intro}>
                What every story set in your world keeps true, whatever its reader chooses. A second reading checks each new story against these before a
                reader sees it.
              </p>
              {kept.length ? (
                <ol className={st.always}>
                  {kept.map(([id, invariant]) => (
                    <li key={id}>
                      <p className={st.text}>{invariant.text}</p>
                      {state ? (
                        <div className={st.sideActions}>
                          <ActionForm fields={{ worldId, invariantId: id, token: token(invariant) }}>
                            <button type="submit" name="intent" value="invariant.confirm" className={s.textButton}>
                              Stop counting it
                            </button>
                          </ActionForm>
                          <ActionForm fields={{ worldId, invariantId: id, token: token(invariant), back: base }}>
                            <button type="submit" name="intent" value="invariant.remove" className={s.textButton}>
                              Remove
                            </button>
                          </ActionForm>
                        </div>
                      ) : null}
                      {passages(invariant.passages)}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={st.empty}>Nothing is fixed for every story yet.</p>
              )}
              {suggested.length ? (
                <>
                  <h3 className={st.sub}>Suggested, not yet counted</h3>
                  <p className={st.intro}>We read these in your book, but stories ignore them until you keep them, with a line from the book that shows each.</p>
                  <ol className={st.always}>
                    {suggested.map(([id, invariant]) => (
                      <li key={id}>
                        <p className={st.text}>{invariant.text}</p>
                        {state ? (
                          <div className={st.sideActions}>
                            <ActionForm fields={{ worldId, invariantId: id, token: token(invariant) }}>
                              {invariant.passages.length ? null : (
                                <label className={s.field}>
                                  <span>A line from the book that shows it</span>
                                  <input name="quote" required maxLength={300} className={s.input} autoComplete="off" />
                                </label>
                              )}
                              <button type="submit" name="intent" value="invariant.confirm" className={s.textButton}>
                                Keep it
                              </button>
                            </ActionForm>
                            <ActionForm fields={{ worldId, invariantId: id, token: token(invariant), back: base }}>
                              <button type="submit" name="intent" value="invariant.remove" className={s.textButton}>
                                Remove
                              </button>
                            </ActionForm>
                          </div>
                        ) : null}
                        {passages(invariant.passages)}
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}
              {state ? (
                <div className={st.add}>
                  <Editable
                    fields={{ worldId, token: token(null) }}
                    intent="invariant.set"
                    label="Add something every story keeps true"
                    save="Add"
                    view={<p className={a.hint}>Point to a passage that shows it, so stories can be checked against your book rather than against a summary.</p>}
                  >
                    <label className={s.field}>
                      <span>What stays true</span>
                      <textarea name="text" required maxLength={800} rows={2} className={s.input} placeholder="For example: a lady does not call on a gentleman alone" />
                    </label>
                    <label className={s.field}>
                      <span>A line from the book that shows it</span>
                      <input name="quote" maxLength={300} className={s.input} autoComplete="off" />
                    </label>
                  </Editable>
                </div>
              ) : null}
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
