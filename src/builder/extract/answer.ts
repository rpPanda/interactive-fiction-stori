// A person's answers to the Questions queue: keep a reading as read, change it, leave it out, keep many at once, and
// take any of those back. Each reuses the review and instruction decisions, so every answer is one undoable edit.
import { ZodError } from "zod";
import type { Db } from "@/src/db";
import { acceptProposal, rejectProposal, STAGE as EDIT } from "@/src/builder/edit/run";
import { applyEditsInTransaction, undoBody } from "@/src/world/edits";
import { Standing, type OperationBody } from "@/src/world/operations";
import { OperationRejected } from "@/src/world/reducer";
import { isStrengthOnly } from "@/src/viewer/question-words";
import type { RelationshipProposal } from "@/src/builder/relationships/run";
import { acceptFlagged, operationOf, rejectFlagged, reopenRejected, REVIEWED_STAGES, syncReviewed } from "./review";

export type Answer = { kind: "keep" } | { kind: "change"; picks: Record<string, string> } | { kind: "leave" };

/** What takes an answer back: the edits to undo, newest last, and the proposals to ask again. */
export interface Undo {
  seqs: number[];
  reopen: string[];
}

export type Answered = { ok: true; undo: Undo } | { ok: false; error: string };

/** A feeling's moment with the words the person chose on each scale; a scale they did not touch keeps our reading. */
function withPicks(op: OperationBody, picks: Record<string, string>): OperationBody {
  if (op.kind !== "relationship.interact") throw new OperationRejected("Only a feeling can be changed.");
  const standings = op.standings.map((s) => {
    const word = picks[s.axis];
    if (word === undefined) return s;
    const chosen = Standing.safeParse({ axis: s.axis, word });
    if (!chosen.success) throw new OperationRejected(`“${word}” is not on the scale.`);
    return chosen.data;
  });
  return { ...op, standings };
}

/** One answer, as one decision. */
export async function answerQuestion(db: Db, worldId: string, proposalId: string, answer: Answer): Promise<Answered> {
  const row = await db.selectFrom("proposal").select("stage").where("id", "=", proposalId).where("world_id", "=", worldId).executeTakeFirst();
  if (!row) return { ok: false, error: "No such question." };
  const asked = row.stage === EDIT;
  if (!asked && !REVIEWED_STAGES.includes(row.stage)) return { ok: false, error: "No such question." };
  try {
    if (answer.kind === "leave") {
      const left = asked ? await rejectProposal(db, worldId, proposalId) : await rejectFlagged(db, worldId, proposalId);
      return left ? { ok: true, undo: { seqs: [], reopen: [proposalId] } } : { ok: false, error: "This was already answered." };
    }
    if (answer.kind === "change" && asked) return { ok: false, error: "A change you asked for can be made or left." };
    const done = asked
      ? await acceptProposal(db, worldId, proposalId)
      : await acceptFlagged(db, worldId, proposalId, answer.kind === "change" ? (op) => withPicks(op, answer.picks) : undefined);
    // An instruction's proposal stays accepted when its edit is undone, so asking again is part of taking it back.
    return done.ok ? { ok: true, undo: { seqs: [done.seq], reopen: asked ? [proposalId] : [] } } : { ok: false, error: done.error };
  } catch (e) {
    if (e instanceof OperationRejected || e instanceof ZodError) return { ok: false, error: e instanceof ZodError ? e.issues.map((i) => i.message).join("; ") : e.message };
    throw e;
  }
}

/**
 * Keeps as read every listed question where only the strength of a word was doubted; anything else listed is left
 * alone, whatever the caller sent. `kept` is how many were kept and `left` how many could not be.
 */
export async function keepStrengthDoubts(db: Db, worldId: string, ids: string[]): Promise<{ kept: number; left: number; undo: Undo }> {
  const rows = ids.length
    ? await db.selectFrom("proposal").select(["id", "stage", "payload"]).where("world_id", "=", worldId).where("stage", "in", REVIEWED_STAGES).where("status", "=", "flagged").where("id", "in", ids).orderBy("id").execute()
    : [];
  const undo: Undo = { seqs: [], reopen: [] };
  let left = 0;
  for (const r of rows) {
    const op = operationOf(r.stage, r.payload);
    if (!op || !isStrengthOnly(op, (r.payload as unknown as RelationshipProposal).checks)) continue;
    const done = await acceptFlagged(db, worldId, r.id).catch((e) => {
      if (e instanceof OperationRejected) return { ok: false as const, error: e.message };
      throw e;
    });
    if (done.ok) undo.seqs.push(done.seq);
    else left++;
  }
  return { kept: undo.seqs.length, left, undo };
}

/** Puts an instruction's rejected or accepted-then-undone proposal back to waiting. False when it is not one. */
async function reopenAsked(db: Db, worldId: string, proposalId: string): Promise<boolean> {
  const result = await db
    .updateTable("proposal")
    .set({ status: "pending", reason: null })
    .where("id", "=", proposalId)
    .where("world_id", "=", worldId)
    .where("stage", "=", EDIT)
    .where("status", "in", ["rejected", "accepted"])
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/** Takes answers back: undoes the edits, newest first, in one transaction, then asks the left-out ones again. */
export async function undoAnswers(db: Db, worldId: string, undo: Undo): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction().execute(async (trx) => {
      for (const seq of [...undo.seqs].reverse()) {
        const done = await applyEditsInTransaction(trx, worldId, [await undoBody(trx, worldId, seq)], "builder:form");
        if (done.rejected.length) throw new OperationRejected(done.rejected[0].reason);
        await syncReviewed(trx, worldId, done.state);
      }
    });
    for (const id of undo.reopen) {
      const stage = (await db.selectFrom("proposal").select("stage").where("id", "=", id).where("world_id", "=", worldId).executeTakeFirst())?.stage;
      if (stage === EDIT) await reopenAsked(db, worldId, id);
      else await reopenRejected(db, worldId, id);
    }
    return { ok: true };
  } catch (e) {
    if (e instanceof OperationRejected) return { ok: false, error: e.message };
    throw e;
  }
}
