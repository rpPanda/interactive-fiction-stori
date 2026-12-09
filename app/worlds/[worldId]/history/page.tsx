import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getWorld, instructionsFor, UUID, viewerDb } from "@/src/viewer/queries";
import { describeOperation, inWords } from "@/src/world/describe";
import { editHistory, editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { ActionForm } from "../../edit-form";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "History" };

type Props = { params: Promise<{ worldId: string }> };

export default function HistoryPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <History params={params} />
    </Suspense>
  );
}

const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Where an edit came from, in words: a form, an instruction, or a review file. */
function source(actor: string, instruction: string | undefined): string {
  if (instruction) return `From the instruction \u201c${instruction}\u201d`;
  if (actor === "builder:form") return "Edited by hand";
  if (actor.startsWith("curator:")) return `From the review file (${actor.slice("curator:".length)})`;
  return actor;
}

async function History({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await getWorld(db, worldId);
  if (!world) notFound();
  const [{ entries, extracted }, instructions] = await Promise.all([editHistory(db, worldId), instructionsFor(db, worldId)]);
  const editing = editingEnabled();

  return (
    <>
      <Masthead world={world} current="history" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>History</h1>
          <p className={s.lede}>
            Every change made to this world after it was built, newest first. Nothing is ever deleted: Undo adds an operation that puts the
            change back.
          </p>
        </div>
        {entries.length ? (
          <ol className={s.ledger}>
            {entries.map((e) => (
              <li key={e.op.seq} className={s.historyRow} data-undone={e.undoneBy ? "" : undefined}>
                <span className={`${s.num} ${s.meta}`}>{e.op.seq}</span>
                <div>
                  <p>
                    <strong>{describeOperation(e.op.body, e.names, {}, e.interactions)}</strong>
                  </p>
                  <p className={s.meta}>
                    {source(e.op.actor, instructions.get(e.op.seq))} · {when(e.at)}
                  </p>
                </div>
                <div className={s.decision}>
                  {e.undoneBy ? (
                    <span className={s.meta}>Undone by {e.undoneBy}</span>
                  ) : editing && !e.blocked ? (
                    <ActionForm fields={{ worldId, seq: String(e.op.seq) }}>
                      <button type="submit" name="intent" value="undo" className={s.textButton}>
                        Undo
                      </button>
                    </ActionForm>
                  ) : e.blocked ? (
                    <span className={s.meta}>Cannot undo. {inWords(e.blocked, e.names)}</span>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className={s.meta}>No changes since the build.</p>
        )}
        <p className={s.meta}>
          Before these, the build itself wrote {extracted} operations: what the survey found in the book.
        </p>
      </main>
    </>
  );
}
