// A person's decisions on what an extraction stage flagged: accept applies it as a builder edit, reject leaves it out,
// and undo keeps those decisions in step with the world. Every path takes the world lock first.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { STAGE as FACTS } from "@/src/builder/facts/run";
import type { FactProposal } from "@/src/builder/facts/run";
import { STAGE as RELATIONSHIPS, type RelationshipProposal } from "@/src/builder/relationships/run";
import { applyEditsInTransaction } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { DESCRIPTION_MAX, FactSnapshot, PASSAGES_MAX, type OperationBody, type SingleOperationBody } from "@/src/world/operations";
import { linkType, nestedValues, OperationRejected, replay, resolveEntity, resolveForFacts, snapshotToken, type WorldState } from "@/src/world/reducer";
import { loadColumns } from "@/src/viewer/map";

export const REVIEWED_STAGES = [RELATIONSHIPS, FACTS];
const REJECTED_BY_BUILDER = "Rejected by the builder";

/** The operation a stored proposal would apply, whichever stage made it. */
export function operationOf(stage: string, payload: unknown): OperationBody | null {
  if (stage === RELATIONSHIPS) {
    const p = payload as RelationshipProposal;
    return p.body ? { kind: "relationship.interact", interactionId: p.interactionId, ...p.body } : null;
  }
  return (payload as FactProposal).op ?? null;
}

/** Whether the record an operation adds is in the world now. */
function present(state: WorldState, op: OperationBody | null): boolean {
  switch (op?.kind) {
    case "relationship.interact":
      return !!state.interactions[op.interactionId];
    case "fact.state":
      return !!state.facts[op.factId];
    case "fact.revise": {
      const fact = Object.fromEntries(Object.entries(op).filter(([k]) => k !== "kind" && k !== "factId"));
      return !!state.facts[op.factId] && snapshotToken(state.facts[op.factId]) === snapshotToken(fact);
    }
    case "event.add":
      return !!state.events[op.eventId];
    case "knowledge.record":
      return !!state.knowledge[op.knowledgeId];
    default:
      return false;
  }
}

/** The entities an operation names, which must all still be in the world for it to apply. */
function named(op: OperationBody): string[] {
  switch (op.kind) {
    case "relationship.interact":
      return [op.fromId, op.towardId];
    case "fact.state":
    case "fact.revise":
      return [op.subjectId, op.objectId, ...(op.says ? [op.says] : [])];
    case "event.add":
      return [...op.participants, ...(op.placeId ? [op.placeId] : [])];
    case "knowledge.record":
      return [op.whoId, ...(op.otherId ? [op.otherId] : [])];
    default:
      return [];
  }
}

const lockWorld = (trx: Db, worldId: string) => trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();

/**
 * What making `fact` a narrated fact does to the other values of its one-value link, so intervals never overlap: each
 * rival that started at or before it and still runs there ends at its part; one that starts after it ends it instead.
 */
export function settleRivals(state: WorldState, fact: FactSnapshot, order: Map<string, number>): { ends: SingleOperationBody[]; until: string | null } {
  const type = linkType(state, fact.link);
  if (fact.says || type?.holds !== "one") return { ends: [], until: fact.until };
  const sides = (f: { subjectId: string; objectId: string }) => (type.symmetric ? [f.subjectId, f.objectId] : [f.subjectId]).map((x) => resolveForFacts(state, x));
  const same = (f: FactSnapshot) =>
    type.symmetric
      ? [f.subjectId, f.objectId].map((x) => resolveForFacts(state, x)).sort().join() === [fact.subjectId, fact.objectId].map((x) => resolveForFacts(state, x)).sort().join()
      : resolveForFacts(state, f.subjectId) === resolveForFacts(state, fact.subjectId) && resolveForFacts(state, f.objectId) === resolveForFacts(state, fact.objectId);
  const mine = sides(fact);
  const at = (a: string) => order.get(a) ?? Number.MAX_SAFE_INTEGER;
  const nested = nestedValues(state, [fact]);
  const ends: SingleOperationBody[] = [];
  let until = fact.until;
  for (const [factId, f] of Object.entries(state.facts)) {
    if (f.says || f.link !== fact.link || f.status !== "accepted" || same(f) || !sides(f).some((x) => mine.includes(x))) continue;
    // A place within the other, or around it, is the same stay told closer or wider.
    if (nested(f.link, resolveForFacts(state, f.objectId) ?? f.objectId, resolveForFacts(state, fact.objectId) ?? fact.objectId)) continue;
    if (at(f.at) <= at(fact.at)) {
      // Started at or before it: if it still runs past its start, it ends there.
      if (f.until === null || at(f.until) > at(fact.at)) ends.push({ kind: "fact.revise", factId, ...f, until: fact.at });
    } else if (until === null || at(f.at) < at(until)) {
      until = f.at;
    }
  }
  return { ends, until };
}

type FactState = Extract<OperationBody, { kind: "fact.state" }>;

/**
 * What a person's acceptance makes of a claim, as the merge would with the judge's support (the owner's rule 2): a
 * party's own account counts as told, keeping its speaker as its source, and a claim another speaker already makes is
 * confirmed; either only while no narrated fact contradicts it on a one-value link, or already states it there. Anything
 * else stays a claim.
 * `self` is the claim's own record, when it is already in the world.
 */
export function acceptedAs(state: WorldState, op: FactState, order: Map<string, number>, self?: string): FactState {
  if (!op.says) return op;
  const type = linkType(state, op.link);
  const speaker = resolveEntity(state, op.says) ?? op.says;
  const [subject, object] = [resolveForFacts(state, op.subjectId), resolveForFacts(state, op.objectId)];
  const key = (f: FactSnapshot) => {
    const pair = [resolveForFacts(state, f.subjectId), resolveForFacts(state, f.objectId)];
    return `${f.link}|${(type?.symmetric ? pair.sort() : pair).join("|")}`;
  };
  const mine = key(op);
  const at = (a: string) => order.get(a) ?? Number.MAX_SAFE_INTEGER;
  const sides = (f: FactSnapshot) => (type?.symmetric ? [f.subjectId, f.objectId] : [f.subjectId]).map((x) => resolveForFacts(state, x));
  const others = Object.entries(state.facts)
    .filter(([id, f]) => id !== self && f.status === "accepted")
    .map(([, f]) => f);
  const own = op.link !== "located_at" && (speaker === subject || speaker === object);
  // Another speaker's open claim of the same fact; confirmed, it holds from the later of the two, as the merge confirms.
  // Where a record is told: its part, then its first paragraph's number within the part.
  const toldAt = (f: FactSnapshot) => at(f.at) * 1e6 + Number(/\/p(\d+)$/.exec(f.passages[0] ?? "")?.[1] ?? 999_999);
  const corroboration = own ? undefined : others.filter((f) => f.says && f.until === null && key(f) === mine && (resolveEntity(state, f.says) ?? f.says) !== speaker).sort((x, y) => toldAt(x) - toldAt(y))[0];
  if (!own && !corroboration) return op;
  const lead = corroboration && toldAt(corroboration) > toldAt(op) ? corroboration : op;
  const second = lead === op ? corroboration : op;
  const start = at(lead.at);
  // Narration that contradicts it where it starts, or already states it there, keeps it a claim.
  const nested = nestedValues(state);
  const contradicted =
    type?.holds === "one" &&
    others.some((f) => !f.says && f.link === op.link && key(f) !== mine && !nested(f.link, resolveForFacts(state, f.objectId) ?? f.objectId, object ?? op.objectId) && sides(f).some((x) => sides(op).includes(x)) && (at(f.at) === start || (at(f.at) < start && (f.until === null || at(f.until) > start))));
  const counted = others.some((f) => !f.says && key(f) === mine && at(f.at) <= start && (f.until === null || at(f.until) > start));
  if (contradicted || counted) return op;
  const name = state.entities[speaker]?.name ?? "a character";
  const told: FactState = own
    ? { ...op, says: null, toldBy: op.says, note: `Told by ${name}: their own account, accepted in Review.`.slice(0, DESCRIPTION_MAX) }
    : {
        ...op,
        says: null,
        at: lead.at,
        quote: lead.quote,
        passages: [...new Set([...lead.passages.slice(0, 1), ...(second?.passages ?? []), ...lead.passages.slice(1)])].slice(0, PASSAGES_MAX),
        note: "Confirmed by a second speaker, accepted in Review.",
      };
  // The same fact narrated later: on a one-value link it starts a stretch of its own, which ends this one; on another
  // link it is the same fact counted from there, so this stays a claim.
  const later = others.filter((f) => !f.says && key(f) === mine && at(f.at) > start).sort((x, y) => at(x.at) - at(y.at))[0];
  if (later) {
    if (type?.holds !== "one") return op;
    if (told.until === null || at(later.at) < at(told.until)) told.until = later.at;
  }
  return told;
}

/**
 * Accepts a flagged item as the builder's decision: applied as a curator edit, in one transaction with the decision.
 * `revise` changes the operation before it applies: an answer that is neither "as read" nor "leave it out".
 */
export async function acceptFlagged(db: Db, worldId: string, proposalId: string, revise?: (op: OperationBody) => OperationBody): Promise<{ ok: true; seq: number } | { ok: false; error: string }> {
  return db.transaction().execute(async (trx) => {
    // The world first, then the proposal: the order every review decision and undo takes, so none waits on another.
    await lockWorld(trx, worldId);
    const row = await trx
      .selectFrom("proposal")
      .select(["payload", "status", "reason", "stage"])
      .where("id", "=", proposalId)
      .where("world_id", "=", worldId)
      .where("stage", "in", REVIEWED_STAGES)
      .forUpdate()
      .executeTakeFirst();
    if (!row) return { ok: false, error: "No such proposal." };
    if (row.status !== "flagged") return { ok: false, error: `This is already ${row.status}.` };
    const read = operationOf(row.stage, row.payload);
    if (!read) return { ok: false, error: "This cannot be applied." };
    const op = revise ? revise(read) : read;
    const state = replay(await loadOperations(trx, worldId));
    if (named(op).some((id) => !resolveEntity(state, id))) return { ok: false, error: "Something it names is retired; restore it first." };
    const ops: OperationBody[] = [op];
    if (op.kind === "fact.revise") {
      // An ending applies only to the fact as it was when the ending was found.
      const was = (row.payload as unknown as FactProposal).before;
      if (!state.facts[op.factId] || snapshotToken(state.facts[op.factId]) !== snapshotToken(was)) return { ok: false, error: "That fact changed since; end it on its entity page instead." };
    }
    if (op.kind === "fact.state") {
      // A claim may count as told, or be confirmed; then a value on a one-value link settles its rivals as the merge would,
      // in the same decision.
      const { columns } = await loadColumns(trx, worldId);
      const order = new Map(columns.map((c, i) => [c.address, i]));
      const told = acceptedAs(state, op, order);
      const settled = settleRivals(state, { ...told }, order);
      ops.splice(0, 1, settled.ends.length || settled.until !== told.until ? { kind: "batch", label: `Accepted ${(row.payload as unknown as FactProposal).claim}`.slice(0, 200), bodies: [...settled.ends, { ...told, until: settled.until }] } : told);
    }
    let result;
    try {
      result = await applyEditsInTransaction(trx, worldId, ops, "builder:review", proposalId);
    } catch (e) {
      if (e instanceof OperationRejected) return { ok: false, error: e.message };
      throw e;
    }
    if (result.rejected.length) throw new OperationRejected(result.rejected[0].reason);
    await trx.updateTable("proposal").set({ status: "accepted", reason: `Accepted by the builder (flagged: ${row.reason})` }).where("id", "=", proposalId).execute();
    return { ok: true, seq: result.applied[result.applied.length - 1].seq };
  });
}

const ACCEPTED_BY_BUILDER = /^Accepted by the builder \(flagged: ([\s\S]*)\)$/;

/**
 * Claims the builder accepted before acceptance counted a party's own account as told, or confirmed a claim another
 * speaker makes: each, while still as accepted, revised to what accepting it makes now, as its own undoable builder
 * edit. Returns the claims changed, in words.
 */
export async function promoteAcceptedClaims(db: Db, worldId: string): Promise<{ changed: string[]; skipped: string[] }> {
  const rows = await db
    .selectFrom("proposal")
    .select(["id", "payload"])
    .where("world_id", "=", worldId)
    .where("stage", "=", FACTS)
    .where("status", "=", "accepted")
    .where("reason", "like", "Accepted by the builder%")
    .execute();
  const claims = rows.flatMap((r) => {
    const op = operationOf(FACTS, r.payload);
    return op?.kind === "fact.state" && op.says ? [{ id: r.id, op, claim: (r.payload as unknown as FactProposal).claim }] : [];
  });
  // In book order, part then paragraph, as the merge decides them: each one decided changes what the next can meet.
  const { columns } = await loadColumns(db, worldId);
  const order = new Map(columns.map((c, i) => [c.address, i]));
  const firsts = [...new Set(claims.flatMap((c) => c.op.passages.slice(0, 1)))];
  const position = new Map(firsts.length ? (await db.selectFrom("block").select(["address", "position"]).where("address", "in", firsts).execute()).map((b) => [b.address!, b.position]) : []);
  const place = (c: (typeof claims)[number]) => [order.get(c.op.at) ?? Number.MAX_SAFE_INTEGER, position.get(c.op.passages[0] ?? "") ?? Number.MAX_SAFE_INTEGER];
  claims.sort((x, y) => place(x)[0] - place(y)[0] || place(x)[1] - place(y)[1] || (x.id < y.id ? -1 : 1));
  const changed: string[] = [];
  const skipped: string[] = [];
  for (const { id, op, claim } of claims) {
    await db.transaction().execute(async (trx) => {
      await lockWorld(trx, worldId);
      const state = replay(await loadOperations(trx, worldId));
      const now = state.facts[op.factId];
      // Only a claim still standing as it was accepted; one a person changed since is theirs.
      const accepted = FactSnapshot.parse(Object.fromEntries(Object.entries(op).filter(([k]) => k !== "kind" && k !== "factId")));
      if (!now || snapshotToken(now) !== snapshotToken(accepted)) return;
      if (named(op).some((e) => !resolveEntity(state, e))) {
        skipped.push(`${claim} (something it names is retired)`);
        return;
      }
      const told = acceptedAs(state, op, order, op.factId);
      if (told.says) return;
      const others = { ...state, facts: Object.fromEntries(Object.entries(state.facts).filter(([f]) => f !== op.factId)) };
      const settled = settleRivals(others, { ...told }, order);
      const revise = { ...told, kind: "fact.revise" as const, until: settled.until };
      const body: OperationBody = settled.ends.length ? { kind: "batch", label: `Counted as told: ${claim}`.slice(0, 200), bodies: [...settled.ends, revise] } : revise;
      try {
        const result = await applyEditsInTransaction(trx, worldId, [body], "builder:review", id);
        if (result.rejected.length) throw new OperationRejected(result.rejected[0].reason);
      } catch (e) {
        if (!(e instanceof OperationRejected)) throw e;
        skipped.push(`${claim} (${e.message})`);
        return;
      }
      changed.push(`${claim} -> ${told.note}`);
    });
  }
  return { changed, skipped };
}

/**
 * After an undo, under the world lock its transaction holds, flagged items the builder accepted follow the world: one
 * whose record the undo took away goes back to review with its first reason, and one whose record an undo of that undo
 * restored is accepted again. Runs in the undo's transaction.
 */
export async function syncReviewed(trx: Db, worldId: string, state: WorldState): Promise<void> {
  const rows = await trx
    .selectFrom("proposal")
    .select(["id", "stage", "status", "reason", "payload"])
    .where("world_id", "=", worldId)
    .where("stage", "in", REVIEWED_STAGES)
    .where("status", "in", ["accepted", "flagged", "rejected"])
    .execute();
  for (const r of rows) {
    const here = present(state, operationOf(r.stage, r.payload));
    const first = ACCEPTED_BY_BUILDER.exec(r.reason ?? "")?.[1];
    // A record the builder rejected after its acceptance was undone stays out: the later decision wins.
    if (r.status === "rejected" && here) throw new OperationRejected("the builder has since rejected this under Review; accept it there instead");
    if (r.status === "accepted" && first !== undefined && !here) {
      await trx.updateTable("proposal").set({ status: "flagged", reason: first }).where("id", "=", r.id).execute();
    } else if (r.status === "flagged" && here) {
      await trx.updateTable("proposal").set({ status: "accepted", reason: `Accepted by the builder (flagged: ${r.reason})` }).where("id", "=", r.id).execute();
    }
  }
}

/** Rejects a flagged item. False when it was already decided. */
export async function rejectFlagged(db: Db, worldId: string, proposalId: string): Promise<boolean> {
  return db.transaction().execute((trx) => rejectFlaggedInTransaction(trx, worldId, proposalId));
}

/** The same, inside a transaction the caller owns, so a correction can commit or fail with it. */
export async function rejectFlaggedInTransaction(trx: Db, worldId: string, proposalId: string): Promise<boolean> {
  await lockWorld(trx, worldId);
  const result = await trx
    .updateTable("proposal")
    .set((eb) => ({ status: "rejected", reason: sql<string>`${REJECTED_BY_BUILDER} || ' (flagged: ' || coalesce(${eb.ref("reason")}, '') || ')'` }))
    .where("id", "=", proposalId)
    .where("world_id", "=", worldId)
    .where("stage", "in", REVIEWED_STAGES)
    .where("status", "=", "flagged")
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/**
 * Puts an item the builder rejected back into review, with the reason it was first flagged. A rejection writes no log
 * operation, so this is its undo. False when it was not rejected by the builder.
 */
export async function reopenRejected(db: Db, worldId: string, proposalId: string): Promise<boolean> {
  return db.transaction().execute((trx) => reopenRejectedInTransaction(trx, worldId, proposalId));
}

/** The same, inside a transaction the caller owns, so it can commit or fail with other decisions. */
export async function reopenRejectedInTransaction(trx: Db, worldId: string, proposalId: string): Promise<boolean> {
  await lockWorld(trx, worldId);
  const row = await trx
    .selectFrom("proposal")
    .select(["status", "reason", "payload"])
    .where("id", "=", proposalId)
    .where("world_id", "=", worldId)
    .where("stage", "in", REVIEWED_STAGES)
    .forUpdate()
    .executeTakeFirst();
  if (!row || row.status !== "rejected" || !row.reason?.startsWith(REJECTED_BY_BUILDER)) return false;
  const first = row.reason.slice(REJECTED_BY_BUILDER.length).replace(/^ \(flagged: ([\s\S]*)\)$/, "$1") || "reopened by the builder";
  await trx.updateTable("proposal").set({ status: "flagged", reason: first }).where("id", "=", proposalId).execute();
  return true;
}
