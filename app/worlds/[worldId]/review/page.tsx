import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { unitWord } from "@/src/viewer/map";
import { topLabels, UUID, viewerDb } from "@/src/viewer/queries";
import { getFlagged } from "@/src/viewer/review";
import { loadFacts } from "@/src/viewer/facts";
import { passageLabel } from "@/src/viewer/map";
import { passageHref } from "@/src/viewer/queries";
import { currentState } from "@/src/world/edits";
import { recordToken } from "@/src/world/reducer";
import { ActionForm } from "../../edit-form";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { LastEdit } from "../../last-edit";
import { Flagged } from "../../flagged";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Review" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ edited?: string; show?: string }> };

const KINDS = [
  ["all", "Everything"],
  ["moment", "Moments"],
  ["fact", "Facts"],
  ["ending", "Endings"],
  ["event", "Events"],
  ["what someone knows", "What people know"],
  ["claims", "Claims"],
  ["rejected", "Rejected"],
] as const;

export default function ReviewPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Review {...props} />
    </Suspense>
  );
}

const SHOWN = 60;

async function Review({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  // Flagged items, open claims and the tokens their forms carry, from one snapshot.
  const { flagged, rejected, labels, claims, state } = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const [flagged, rejected, labels, { facts }, state] = await Promise.all([
        getFlagged(trx, worldId),
        getFlagged(trx, worldId, "rejected"),
        topLabels(trx, worldId),
        loadFacts(trx, worldId),
        currentState(trx, worldId),
      ]);
      return { flagged, rejected, labels, claims: facts.filter((f) => f.says && f.status === "accepted"), state };
    });
  const unit = unitWord(labels);
  const editing = editingEnabled();
  const query = await searchParams;
  const show = KINDS.find(([key]) => key === query.show)?.[0] ?? "all";
  const shown = show === "all" ? flagged : show === "claims" ? [] : show === "rejected" ? rejected : flagged.filter((f) => f.what === show);

  return (
    <>
      <Masthead world={world} current="workings" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main id="main" className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={query.edited} /> : null}
        <div>
          <h1 className={s.title}>Review</h1>
          <p className={s.lede}>
            What the builder found in the book but a check doubted, waiting for a decision. Items about the most-named people come first, because
            they matter most to a story.
          </p>
        </div>
        <nav className={s.tabs} aria-label="What to review">
          {KINDS.map(([key, label]) => (
            <Link key={key} href={`/worlds/${worldId}/review${key === "all" ? "" : `?show=${key}`}`} aria-current={key === show ? "page" : undefined}>
              {label}
              <span>{key === "all" ? flagged.length : key === "claims" ? claims.length : key === "rejected" ? rejected.length : flagged.filter((f) => f.what === key).length}</span>
            </Link>
          ))}
        </nav>
        {show === "claims" ? (
          <>
            <p className={s.meta}>
              What only a character says. A claim never counts as true until narration or a second speaker confirms it, or you take it as true here.
            </p>
            <ol className={s.ledger}>
              {claims.slice(0, SHOWN).map((f) => (
                <li key={f.id} className={s.proposal}>
                  <div className={s.proposalBody}>
                    <p>
                      <strong>
                        {f.says!.name} says that {f.subject} {f.label} {f.object}
                      </strong>
                    </p>
                    {f.passages[0] ? (
                      <ol className={s.samples}>
                        <li>
                          <blockquote>&ldquo;{f.quote}&rdquo;</blockquote>
                          <Link href={passageHref(f.passages[0])} className={s.link}>
                            {passageLabel(f.passages[0], unit, false)}
                          </Link>
                        </li>
                      </ol>
                    ) : null}
                  </div>
                  <div className={s.decision}>
                    {editing ? (
                      <ActionForm fields={{ worldId, factId: f.id, token: recordToken(state, "fact", f.id), back: `/worlds/${worldId}/review` }}>
                        <button type="submit" name="intent" value="fact.confirm" className={s.button}>
                          Take as true
                        </button>
                      </ActionForm>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
            {!claims.length ? <p className={s.meta}>No open claims.</p> : null}
          </>
        ) : shown.length ? (
          <ol className={s.ledger}>
            {shown.slice(0, SHOWN).map((f) => (
              <Flagged key={f.id} worldId={worldId} item={f} unit={unit} editing={editing} back={`/worlds/${worldId}/review`} rejected={show === "rejected"} />
            ))}
          </ol>
        ) : (
          <p className={s.meta}>Nothing waiting.</p>
        )}
        {shown.length > SHOWN ? <p className={s.meta}>Showing the first {SHOWN} of {shown.length}. The rest move up as these are decided.</p> : null}
      </main>
    </>
  );
}
