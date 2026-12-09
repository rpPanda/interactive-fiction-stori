// A person's answers to the Questions queue: keep a reading as read, change it, leave it out, keep many at once, and
// take any of those back. Each reuses the review and instruction decisions, so every answer is one undoable edit.
import { sql } from "kysely";
import { ZodError } from "zod";
import type { Db } from "@/src/db";
import { acceptProposal, rejectProposal, STAGE as EDIT } from "@/src/builder/edit/run";
import { applyEditsInTransaction, undoBody } from "@/src/world/edits";
import { Standing, type OperationBody } from "@/src/world/operations";
import { OperationRejected } from "@/src/world/reducer";
import { isStrengthOnly } from "@/src/viewer/question-words";
import type { RelationshipProposal } from "@/src/builder/relationships/run";
import { acceptFlagged, operationOf, rejectFlaggedInTransaction, reopenRejectedInTransaction, REVIEWED_STAGES, syncReviewed } from "./review";

export type Answer = { kind: "keep" } | { kind: "change"; picks: Record<string, string> } | { kind: "leave" };

/**
 * What takes an answer back: for each question answered, the edit it made (null when it was left out). An Undo applies
 * only while each of those decisions still stands exactly as it was given.
 */
export interface Undo {
  decisions: { proposalId: string; seq: number | null; /** For a reading left out, which version of its row the decision made. */ version?: string }[];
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
      // A rejection writes no operation, so it is told apart from a later one by the version of the row it left.
      const version = await db.transaction().execute(async (trx) => {
        const left = asked ? await rejectProposal(trx, worldId, proposalId) : await rejectFlaggedInTransaction(trx, worldId, proposalId);
        return left ? (await trx.selectFrom("proposal").select(sql<string>`xmin::text`.as("version")).where("id", "=", proposalId).executeTakeFirstOrThrow()).version : null;
      });
      return version ? { ok: true, undo: { decisions: [{ proposalId, seq: null, version }] } } : { ok: false, error: "This was already answered." };
    }
    if (answer.kind === "change" && asked) return { ok: false, error: "A change you asked for can be made or left." };
    const done = asked
      ? await acceptProposal(db, worldId, proposalId)
      : await acceptFlagged(db, worldId, proposalId, answer.kind === "change" ? (op) => withPicks(op, answer.picks) : undefined);
    return done.ok ? { ok: true, undo: { decisions: [{ proposalId, seq: done.seq }] } } : { ok: false, error: done.error };
  } catch (e) {
    if (e instanceof OperationRejected || e instanceof ZodError) return { ok: false, error: e instanceof ZodError ? e.issues.map((i) => i.message).join("; ") : e.message };
    throw e;
  }
}

/**
 * Keeps as read every listed question where only the strength of a word was doubted; anything else listed is left
 * alone, whatever the caller sent. `kept` is how many were kept and `left` how many could not be.
 */
export async function keepStrengthDoubts(db: Db, worldId: string, ids: string[]): Promise<{ kept: number; keptIds: string[]; left: number; undo: Undo }> {
  const rows = ids.length
    ? await db.selectFrom("proposal").select(["id", "stage", "payload"]).where("world_id", "=", worldId).where("stage", "in", REVIEWED_STAGES).where("status", "=", "flagged").where("id", "in", ids).orderBy("id").execute()
    : [];
  const undo: Undo = { decisions: [] };
  let left = 0;
  for (const r of rows) {
    const op = operationOf(r.stage, r.payload);
    if (!op || !isStrengthOnly(op, (r.payload as unknown as RelationshipProposal).checks)) continue;
    const done = await acceptFlagged(db, worldId, r.id).catch((e) => {
      if (e instanceof OperationRejected) return { ok: false as const, error: e.message };
      throw e;
    });
    if (done.ok) undo.decisions.push({ proposalId: r.id, seq: done.seq });
    else left++;
  }
  return { kept: undo.decisions.length, keptIds: undo.decisions.map((d) => d.proposalId), left, undo };
}

const STALE = "This changed since you answered it, so it is left as it is.";

/**
 * Takes answers back, all or none, in one transaction under the world's lock. Each must still be the latest decision on
 * its question and not already undone: an Undo never reaches past a later decision.
 */
export async function undoAnswers(db: Db, worldId: string, undo: Undo): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction().execute(async (trx) => {
      await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
      for (const { proposalId, seq, version } of [...undo.decisions].reverse()) {
        const row = await trx.selectFrom("proposal").select(["stage", "status", "reason", sql<string>`xmin::text`.as("version")]).where("id", "=", proposalId).where("world_id", "=", worldId).forUpdate().executeTakeFirst();
        if (!row || (row.stage !== EDIT && !REVIEWED_STAGES.includes(row.stage))) throw new OperationRejected(STALE);
        if (seq === null) {
          // Left out: asking again is the undo, while the row is as that decision left it.
          if (row.version !== version) throw new OperationRejected(STALE);
          if (row.stage === EDIT) {
            if (row.status !== "rejected" || !row.reason?.startsWith("Rejected by the builder")) throw new OperationRejected(STALE);
            await trx.updateTable("proposal").set({ status: "pending", reason: null }).where("id", "=", proposalId).execute();
          } else if (!(await reopenRejectedInTransaction(trx, worldId, proposalId))) throw new OperationRejected(STALE);
          continue;
        }
        const made = await trx.selectFrom("operation").select("proposal_id").where("world_id", "=", worldId).where("seq", "=", String(seq)).executeTakeFirst();
        const latest = await trx.selectFrom("operation").select((eb) => eb.fn.max("seq").as("seq")).where("world_id", "=", worldId).where("proposal_id", "=", proposalId).executeTakeFirst();
        const undone = await trx.selectFrom("operation").select("seq").where("world_id", "=", worldId).where("kind", "=", "undo").where(sql<string>`payload->>'seq'`, "=", String(seq)).executeTakeFirst();
        if (row.status !== "accepted" || made?.proposal_id !== proposalId || Number(latest?.seq) !== seq || undone) throw new OperationRejected(STALE);
        const done = await applyEditsInTransaction(trx, worldId, [await undoBody(trx, worldId, seq)], "builder:form");
        if (done.rejected.length) throw new OperationRejected(done.rejected[0].reason);
        await syncReviewed(trx, worldId, done.state);
        // An instruction's proposal stays accepted when its edit is undone, so it goes back to waiting here.
        if (row.stage === EDIT) await trx.updateTable("proposal").set({ status: "pending", reason: null }).where("id", "=", proposalId).execute();
      }
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof OperationRejected) return { ok: false, error: e.message };
    throw e;
  }
}
