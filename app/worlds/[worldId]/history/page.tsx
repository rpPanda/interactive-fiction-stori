import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { instructionsFor, UUID, viewerDb } from "@/src/viewer/queries";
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

/** Where an edit came from, in words: a form, something the author asked for, an answer, or work done outside these pages. */
function source(actor: string, instruction: string | undefined): string {
  if (instruction) return `From what you asked: \u201c${instruction}\u201d`;
  if (actor === "builder:form") return "Changed on these pages";
  if (actor === "builder:instruction") return "From something you asked for";
  if (actor === "builder:review") return "An answer under Questions";
  if (actor.startsWith("curator:")) return "From a review of the world";
  return "Changed outside these pages";
}

async function History({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const [{ entries, extracted }, instructions] = await Promise.all([editHistory(db, worldId), instructionsFor(db, worldId)]);
  const editing = editingEnabled();

  return (
    <>
      <Masthead world={world} current="history" />
      {editing ? <AskBar worldId={worldId} author /> : null}
      <main className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>History</h1>
          <p className={s.lede}>
            Every change made to this world after your book was read, newest first. Nothing is ever deleted: Undo adds a change that puts
            the old one back.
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
          <p className={s.meta}>No changes since your book was read.</p>
        )}
        <p className={s.meta}>
          Before these, reading your book made {extracted} entries: what we found in it.
        </p>
      </main>
    </>
  );
}
