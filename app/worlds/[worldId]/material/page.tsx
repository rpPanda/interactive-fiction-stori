import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { mayReviewMaterial } from "@/src/looks/access";
import { getDerived } from "@/src/viewer/derived";
import { getReviewed } from "@/src/viewer/reviewed";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { passageHref, topLabels, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { AXES, SEED_PATTERNS, STANDINGS, TENSION_KINDS, type MaterialStatus } from "@/src/world/operations";
import { AXIS_LABEL } from "@/src/world/describe";
import { snapshotToken } from "@/src/world/reducer";
import { AskBar } from "../../ask";
import { ActionForm, Editable } from "../../edit-form";
import { LastEdit } from "../../last-edit";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Story material" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ edited?: string }> };

export default function MaterialPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Material {...props} />
    </Suspense>
  );
}

const token = (record: unknown) => snapshotToken(record ?? null);

async function Material({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  // What the builder proposed, and what the author put away, is for the world's author and the superadmin (the superadmin alone on the house's own worlds): everyone else, a read-only visitor included, is shown what was approved and nothing more.
  const review = await mayReviewMaterial(worldId, db);
  const [d, labels, reviewed] = await Promise.all([getDerived(db, worldId), topLabels(db, worldId), getReviewed(db, worldId, review)]);
  const unit = unitWord(labels);
  const editing = editingEnabled();
  const canReview = editing && review;
  const back = `/worlds/${worldId}/material`;
  const who = (ids: string[]) => ids.map((id) => d.names.get(id) ?? "someone").join(", ");
  const passages = (addresses: string[]) =>
    addresses.length ? (
      <ol className={s.samples}>
        {addresses.map((a) => (
          <li key={a}>
            <blockquote>{(d.texts.get(a) ?? reviewed.texts.get(a) ?? "").slice(0, 320)}</blockquote>
            <Link href={passageHref(a)} className={s.link}>
              {passageLabel(a, unit, false)}
            </Link>
          </li>
        ))}
      </ol>
    ) : null;
  const seats = Object.entries(d.seats);
  const tensions = Object.entries(d.tensions);
  const invariants = Object.entries(d.invariants).sort(([, a], [, b]) => Number(b.confirmed) - Number(a.confirmed));

  return (
    <>
      <Masthead world={world} current="material" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        <div>
          <h1 className={s.title}>Story material</h1>
          <p className={s.lede}>
            What any story set here can use: moments where a newcomer can enter, conflicts waiting to go off, and what the author fixes for every
            story. None of it decides what story will be told.
          </p>
        </div>
        {!seats.length && !tensions.length && !invariants.length ? (
          <p className={s.meta}>
            Nothing derived yet. Run <code>npm run derive -- --world {worldId}</code> after the facts stage.
          </p>
        ) : null}

        <section className={s.section} aria-labelledby="seats">
          <h2 id="seats" className={s.heading}>
            Entry seats
          </h2>
          <ol className={s.lines}>
            {seats.map(([id, seat]) => {
              const view = (
                <>
                  <h3 className={s.lineLabel}>
                    {seat.role} <span className={s.meta}>· {d.labels.get(seat.at) ?? seat.at}</span>
                  </h3>
                  <p className={s.lineText}>{seat.text}</p>
                  {seat.meets.length ? <p className={s.meta}>Meets first: {who(seat.meets)}</p> : null}
                </>
              );
              return (
                <li key={id} className={s.line}>
                  {editing ? (
                    <Editable fields={{ worldId, seatId: id, token: token(seat) }} intent="seat.set" view={view}>
                      <label className={s.field}>
                        <span>Role</span>
                        <input name="role" defaultValue={seat.role} required maxLength={120} className={s.input} autoComplete="off" />
                      </label>
                      <label className={s.field}>
                        <span>Why a newcomer fits here</span>
                        <textarea name="text" defaultValue={seat.text} required maxLength={800} rows={3} className={s.input} />
                      </label>
                    </Editable>
                  ) : (
                    view
                  )}
                  {passages(seat.passages)}
                  {editing ? (
                    <ActionForm fields={{ worldId, seatId: id, token: token(seat), back }}>
                      <button type="submit" name="intent" value="seat.remove" className={s.textButton}>
                        Remove this seat
                      </button>
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        <section className={s.section} aria-labelledby="tensions">
          <h2 id="tensions" className={s.heading}>
            Tensions
          </h2>
          <ol className={s.lines}>
            {tensions.map(([id, t]) => {
              const view = (
                <>
                  <h3 className={s.lineLabel}>
                    {who(t.parties)} <span className={s.meta}>· {t.nature} · from {d.labels.get(t.from) ?? t.from}</span>
                  </h3>
                  <p className={s.lineText}>{t.stake}</p>
                  <p className={s.meta}>Would set it off: {t.trigger}</p>
                </>
              );
              return (
                <li key={id} className={s.line}>
                  {editing ? (
                    <Editable fields={{ worldId, tensionId: id, token: token(t) }} intent="tension.set" view={view}>
                      <label className={s.field}>
                        <span>Kind</span>
                        <select name="nature" defaultValue={t.nature} className={s.input}>
                          {TENSION_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={s.field}>
                        <span>What is at stake</span>
                        <textarea name="stake" defaultValue={t.stake} required maxLength={800} rows={3} className={s.input} />
                      </label>
                      <label className={s.field}>
                        <span>What would set it off</span>
                        <textarea name="trigger" defaultValue={t.trigger} required maxLength={800} rows={2} className={s.input} />
                      </label>
                    </Editable>
                  ) : (
                    view
                  )}
                  {passages(t.passages)}
                  {editing ? (
                    <ActionForm fields={{ worldId, tensionId: id, token: token(t), back }}>
                      <button type="submit" name="intent" value="tension.remove" className={s.textButton}>
                        Remove this tension
                      </button>
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        <section className={s.section} aria-labelledby="invariants">
          <h2 id="invariants" className={s.heading}>
            Invariants
          </h2>
          <p className={s.meta}>What must stay true in every story. Proposed ones count only once the author confirms them, citing the book.</p>
          <ol className={s.lines}>
            {invariants.map(([id, inv]) => (
              <li key={id} className={s.line}>
                <p className={s.lineText}>
                  {inv.text} <span className={s.meta}>· {inv.confirmed ? "Confirmed" : "Proposed"}</span>
                </p>
                {passages(inv.passages)}
                {editing ? (
                  <div className={s.actions}>
                    <ActionForm fields={{ worldId, invariantId: id, token: token(inv) }}>
                      {!inv.confirmed && !inv.passages.length ? (
                        <label className={s.field}>
                          <span>A quote from the book that shows it, needed to confirm</span>
                          <input name="quote" required maxLength={300} className={s.input} autoComplete="off" />
                        </label>
                      ) : null}
                      <button type="submit" name="intent" value="invariant.confirm" className={s.textButton}>
                        {inv.confirmed ? "Back to proposed" : "Confirm"}
                      </button>
                    </ActionForm>
                    <ActionForm fields={{ worldId, invariantId: id, token: token(inv), back }}>
                      <button type="submit" name="intent" value="invariant.remove" className={s.textButton}>
                        Remove
                      </button>
                    </ActionForm>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          {editing ? (
            <Editable fields={{ worldId, token: token(null) }} intent="invariant.set" label="Add an invariant" save="Add" view={<p className={s.meta}>Something every story must keep true.</p>}>
              <label className={s.field}>
                <span>Invariant</span>
                <input name="text" required maxLength={800} className={s.input} autoComplete="off" />
              </label>
              <label className={s.field}>
                <span>A quote from the book that shows it (without one it stays proposed)</span>
                <input name="quote" maxLength={300} className={s.input} autoComplete="off" />
              </label>
            </Editable>
          ) : null}
        </section>

        {review || reviewed.situations.length ? (
          <section className={s.section} aria-labelledby="situations">
            <h2 id="situations" className={s.heading}>
              Recurring scenes
            </h2>
            <p className={s.meta}>
              Scenes the book keeps returning to, as templates a story can play. Stories read only the ones you approve; a hidden one is kept and not
              read.
            </p>
            <ol className={s.lines}>
              {reviewed.situations.map(([id, sit]) => {
                const view = (
                  <>
                    <h3 className={s.lineLabel}>
                      {sit.name} <span className={s.meta}>· {STATUS_WORD[sit.status]}</span>
                    </h3>
                    <p className={s.lineText}>{sit.setting}</p>
                    <p className={s.lineText}>{sit.shape}</p>
                    {sit.present.length || sit.roles.length ? <p className={s.meta}>Usually there: {[...sit.present.map(reviewed.name), ...sit.roles].join(", ")}</p> : null}
                  </>
                );
                const fields = { worldId, situationId: id, token: token(sit), back };
                return (
                  <li key={id} className={s.line}>
                    {canReview ? (
                      <Editable fields={{ worldId, situationId: id, token: token(sit), back }} intent="situation.edit" view={view}>
                        <label className={s.field}>
                          <span>Name</span>
                          <input name="name" defaultValue={sit.name} required maxLength={120} className={s.input} autoComplete="off" />
                        </label>
                        <label className={s.field}>
                          <span>Where and when it happens</span>
                          <textarea name="setting" defaultValue={sit.setting} required maxLength={800} rows={2} className={s.input} />
                        </label>
                        <label className={s.field}>
                          <span>How it goes</span>
                          <textarea name="shape" defaultValue={sit.shape} required maxLength={800} rows={3} className={s.input} />
                        </label>
                        <label className={s.field}>
                          <span>Others who are usually there, by kind (separated by commas)</span>
                          <input name="roles" defaultValue={sit.roles.join(", ")} className={s.input} autoComplete="off" />
                        </label>
                      </Editable>
                    ) : (
                      view
                    )}
                    {passages(sit.passages)}
                    {canReview ? <Review kind="situation" status={sit.status} fields={fields} remove="Remove this scene" /> : null}
                  </li>
                );
              })}
            </ol>
            {review && !reviewed.situations.length ? <p className={s.meta}>None yet. Run <code>npx tsx scripts/material.ts --world {worldId} --stage situations</code>.</p> : null}
          </section>
        ) : null}

        {review || reviewed.seeds.length ? (
          <section className={s.section} aria-labelledby="seeds">
            <h2 id="seeds" className={s.heading}>
              Story seeds
            </h2>
            <p className={s.meta}>
              Premises resting on patterns in the book (a debt, a secret and a rival). Approved ones are offered to the planner of a story, and to the
              next-read suggestion, as optional premises.
            </p>
            <ol className={s.lines}>
              {reviewed.seeds.map(([id, seed]) => {
                const view = (
                  <>
                    <h3 className={s.lineLabel}>
                      {seed.entities.map(reviewed.name).join(", ")} <span className={s.meta}>· {SEED_PATTERNS[seed.pattern]} · {STATUS_WORD[seed.status]}</span>
                    </h3>
                    <p className={s.lineText}>{seed.premise}</p>
                    {!reviewed.holds(seed) ? <p className={s.meta}>A record it rests on is gone from the world; it is not offered while it is.</p> : null}
                  </>
                );
                const fields = { worldId, seedId: id, token: token(seed), back };
                return (
                  <li key={id} className={s.line}>
                    {canReview ? (
                      <Editable fields={{ worldId, seedId: id, token: token(seed), back }} intent="seed.edit" view={view}>
                        <label className={s.field}>
                          <span>Premise</span>
                          <textarea name="premise" defaultValue={seed.premise} required maxLength={400} rows={3} className={s.input} />
                        </label>
                      </Editable>
                    ) : (
                      view
                    )}
                    {passages(seed.passages)}
                    {canReview ? <Review kind="seed" status={seed.status} fields={fields} remove="Remove this seed" /> : null}
                  </li>
                );
              })}
            </ol>
            {review && !reviewed.seeds.length ? <p className={s.meta}>None yet. Run <code>npx tsx scripts/material.ts --world {worldId} --stage seeds</code>.</p> : null}
          </section>
        ) : null}

        {review || reviewed.standings.length ? (
          <section className={s.section} aria-labelledby="standings">
            <h2 id="standings" className={s.heading}>
              Standings of major pairs
            </h2>
            <p className={s.meta}>
              Where one person stands toward another, judged from every moment between them and not only the last. Stories cast from the book read the
              ones you approve in place of the latest word.
            </p>
            <ol className={s.lines}>
              {reviewed.standings.map(([key, st]) => {
                const view = (
                  <>
                    <h3 className={s.lineLabel}>
                      {reviewed.name(st.fromId)} toward {reviewed.name(st.towardId)} <span className={s.meta}>· {STATUS_WORD[st.status]}</span>
                    </h3>
                    <p className={s.lineText}>{st.standings.map((x) => `${AXIS_LABEL[x.axis]}: ${x.word}`).join(" · ")}</p>
                    <p className={s.lineText}>{st.arc}</p>
                    <ul className={s.meta}>
                      {st.moments.map((m) => {
                        const moment = reviewed.moment(m);
                        return moment ? (
                          <li key={m}>
                            {reviewed.labels.get(moment.at) ?? moment.at}: {moment.summary}
                          </li>
                        ) : null;
                      })}
                    </ul>
                  </>
                );
                const fields = { worldId, fromId: st.fromId, towardId: st.towardId, token: token(st), back };
                return (
                  <li key={key} className={s.line}>
                    {canReview ? (
                      <Editable fields={{ worldId, fromId: st.fromId, towardId: st.towardId, token: token(st), back }} intent="standing.edit" view={view}>
                        {AXES.map((axis) => (
                          <label key={axis} className={s.field}>
                            <span>{AXIS_LABEL[axis]}</span>
                            <select name={axis} defaultValue={st.standings.find((x) => x.axis === axis)?.word ?? ""} className={s.input}>
                              <option value="">Not judged</option>
                              {STANDINGS[axis].map((w) => (
                                <option key={w} value={w}>
                                  {w}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                        <label className={s.field}>
                          <span>How it moved</span>
                          <textarea name="arc" defaultValue={st.arc} required maxLength={800} rows={3} className={s.input} />
                        </label>
                      </Editable>
                    ) : (
                      view
                    )}
                    {canReview ? <Review kind="standing" status={st.status} fields={fields} remove="Remove this standing" /> : null}
                  </li>
                );
              })}
            </ol>
            {review && !reviewed.standings.length ? <p className={s.meta}>None yet. Run <code>npx tsx scripts/material.ts --world {worldId} --stage standings</code>.</p> : null}
          </section>
        ) : null}
      </main>
    </>
  );
}

const STATUS_WORD: Record<MaterialStatus, string> = { proposed: "Proposed", approved: "Approved", hidden: "Hidden" };

/** Approve, hide or take back, and remove: one form each, so a button carries its own intent. */
function Review({ kind, status, fields, remove }: { kind: "situation" | "seed" | "standing"; status: MaterialStatus; fields: Record<string, string>; remove: string }) {
  return (
    <div className={s.actions}>
      <ActionForm fields={fields}>
        {status !== "approved" ? (
          <button type="submit" name="intent" value={`${kind}.approve`} className={s.textButton}>
            Approve
          </button>
        ) : null}
        {status !== "hidden" ? (
          <button type="submit" name="intent" value={`${kind}.hide`} className={s.textButton}>
            Hide
          </button>
        ) : null}
        {status !== "proposed" ? (
          <button type="submit" name="intent" value={`${kind}.reset`} className={s.textButton}>
            Back to proposed
          </button>
        ) : null}
      </ActionForm>
      <ActionForm fields={fields}>
        <button type="submit" name="intent" value={`${kind}.remove`} className={s.textButton}>
          {remove}
        </button>
      </ActionForm>
    </div>
  );
}
