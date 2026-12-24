import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import type { EditProposal, EditRunReport } from "@/src/builder/edit/run";
import { listEditRuns, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { ActionForm } from "../../edit-form";
import { LastEdit } from "../../last-edit";
import { RefreshWhileWorking } from "../../refresh-while";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Proposals" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ edited?: string }> };

export default function ProposalsPage({ params, searchParams }: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Proposals params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const STATUS_WORD: Record<string, string> = { accepted: "Accepted", rejected: "Rejected" };

/** Changes to names, where it matters that mention counts stayed the same. */
const NAMING = new Set(["entity.alias.add", "entity.alias.remove", "entity.rename", "entity.add"]);

async function Proposals({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const runs = await listEditRuns(db, worldId);
  const editing = editingEnabled();
  const working = runs.some((r) => !r.report && !r.lost);

  return (
    <>
      <Masthead world={world} current="proposals" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main id="main" className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        <div>
          <h1 className={s.title}>Proposals</h1>
          <p className={s.lede}>
            Changes the model proposed from an instruction. Code has checked each one; nothing applies until it is accepted, and each is checked
            again then.
          </p>
        </div>
        {working ? <RefreshWhileWorking /> : null}
        {runs.length === 0 ? (
          <p className={s.meta}>{editing ? "No instructions yet. Type one in the field above." : "No instructions yet."}</p>
        ) : null}
        {runs.map((run) => {
          const params = run.params as { instruction: string; focusEntityId: string | null };
          const report = run.report as EditRunReport | null;
          const lost = !report && run.lost;
          return (
            <section key={run.id} id={`run-${run.id}`} className={s.section} aria-label={`Instruction: ${params.instruction}`}>
              <div className={s.panelHead}>
                <h2 className={s.heading}>&ldquo;{params.instruction}&rdquo;</h2>
                <span className={s.meta}>
                  {when(run.created_at)}
                  {params.focusEntityId ? (
                    <>
                      {" · on "}
                      <Link href={`/worlds/${worldId}/entities/${params.focusEntityId}`} className={s.link}>
                        its entity page
                      </Link>
                    </>
                  ) : null}
                </span>
              </div>
              {!report && !lost ? (
                <p className={s.working} role="status">
                  The model is reading the instruction. This takes up to a minute; the page updates by itself.
                </p>
              ) : null}
              {lost ? <p className={s.status}>Lost: the server stopped before the model answered. Send the instruction again.</p> : null}
              {report?.status === "failed" ? (
                <p className={s.status} role="alert">
                  <strong>The model call failed.</strong> {report.error}
                </p>
              ) : null}
              {report?.notes ? <p className={s.lede}>{report.notes}</p> : null}
              {report?.status === "done" && run.proposals.length === 0 ? <p className={s.meta}>No changes proposed.</p> : null}
              {run.proposals.length ? (
                <ol className={s.ledger}>
                  {run.proposals.map((p) => {
                    const proposal = p.payload as unknown as EditProposal;
                    const moved = proposal.effects.filter((e) => e.before !== e.after);
                    return (
                      <li key={p.id} className={s.proposal} data-status={p.status}>
                        <div className={s.proposalBody}>
                          <p>
                            <strong>{proposal.summary}</strong>
                          </p>
                          {proposal.was || proposal.now ? (
                            <div className={s.diff}>
                              {proposal.was ? (
                                <del>
                                  <span className="visually-hidden">Before: </span>
                                  {proposal.was}
                                </del>
                              ) : null}
                              {proposal.now ? (
                                <ins>
                                  <span className="visually-hidden">After: </span>
                                  {proposal.now}
                                </ins>
                              ) : null}
                            </div>
                          ) : null}
                          {moved.length ? (
                            <ul className={s.effects}>
                              {moved.map((e) => (
                                <li key={e.entityId}>
                                  <span>{e.name}</span>
                                  <span className={s.num}>
                                    {e.before} → {e.after} mentions
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {NAMING.has(proposal.body?.kind ?? "") && !moved.length ? <p className={s.meta}>No mention counts change.</p> : null}
                          <p className={s.meta}>Why: {proposal.change.why}</p>
                        </div>
                        <div className={s.decision}>
                          {p.status === "pending" && editing ? (
                            <ActionForm fields={{ worldId, proposalId: p.id }} className={s.actions}>
                              <button type="submit" name="intent" value="accept" className={s.button}>
                                Accept
                              </button>
                              <button type="submit" name="intent" value="reject" className={s.textButton}>
                                Reject
                              </button>
                            </ActionForm>
                          ) : p.status === "pending" ? (
                            <span className={s.meta}>Waiting for a decision</span>
                          ) : p.status === "flagged" ? (
                            <span>
                              <strong>Refused by code.</strong> <span className={s.meta}>{p.reason}</span>
                            </span>
                          ) : (
                            <strong>{STATUS_WORD[p.status] ?? p.status}</strong>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : null}
            </section>
          );
        })}
      </main>
    </>
  );
}
