import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { OPERATION_SCHEMA_VERSION, type Operation, type OperationBody } from "./operations";
import { applyNew, OperationRejected, replay, type WorldState } from "./reducer";

export interface NewOperation {
  body: OperationBody;
  layer: Operation["layer"];
  actor: string;
  proposalId?: string | null;
}

export async function loadOperations(db: Db, worldId: string): Promise<Operation[]> {
  const rows = await db
    .selectFrom("operation")
    .select(["id", "seq", "payload", "layer", "actor", "proposal_id"])
    .where("world_id", "=", worldId)
    .orderBy("seq")
    .execute();
  return rows.map((r) => ({
    id: r.id,
    seq: Number(r.seq),
    body: r.payload as OperationBody,
    layer: r.layer as Operation["layer"],
    actor: r.actor,
    proposalId: r.proposal_id,
  }));
}

export interface AppendResult {
  state: WorldState;
  applied: Operation[];
  rejected: { index: number; reason: string }[];
}

/**
 * Validates each operation against the current state and appends the valid ones.
 * The world row is locked for the whole transaction, so appends to one world are serial.
 */
export async function appendOperations(db: Db, worldId: string, ops: NewOperation[]): Promise<AppendResult> {
  return db.transaction().execute((trx) => appendInTransaction(trx, worldId, ops));
}

/** The same, inside a transaction the caller owns, so other writes can commit or fail with it. */
export async function appendInTransaction(trx: Db, worldId: string, ops: NewOperation[]): Promise<AppendResult> {
  await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
  let state = replay(await loadOperations(trx, worldId));
  const applied: Operation[] = [];
  const rejected: AppendResult["rejected"] = [];
  for (const [index, op] of ops.entries()) {
    const candidate: Operation = {
      id: randomUUID(),
      seq: state.seq + 1,
      body: op.body,
      layer: op.layer,
      actor: op.actor,
      proposalId: op.proposalId ?? null,
    };
    try {
      state = applyNew(state, candidate);
      applied.push(candidate);
    } catch (e) {
      if (!(e instanceof OperationRejected)) throw e;
      rejected.push({ index, reason: e.message });
    }
  }
  for (const op of applied) {
    await trx
      .insertInto("operation")
      .values({
        world_id: worldId,
        seq: op.seq,
        id: op.id,
        kind: op.body.kind,
        schema_version: OPERATION_SCHEMA_VERSION,
        payload: JSON.stringify(op.body),
        layer: op.layer,
        actor: op.actor,
        proposal_id: op.proposalId,
      })
      .execute();
  }
  return { state, applied, rejected };
}
