// The builder's edits: checked, previewed, applied, listed and undone. Server code only.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { entityIdFor } from "./ids";
import { appendInTransaction, loadOperations, type AppendResult } from "./log";
import type { Operation, OperationBody, StateChange } from "./operations";
import { quoteStart } from "@/src/builder/extract/check";
import { mentionsFor, projectInTransaction } from "./projection";
import { apply, applyNew, dependenciesOutOfOrder, diffStates, oneValueOverlaps, OperationRejected, replay, type WorldState } from "./reducer";
import { loadColumns } from "@/src/viewer/map";

/** Editing is on only where the server is started with WORLD_EDITING=on. Everywhere else the builder is read-only. */
export const editingEnabled = () => process.env.WORLD_EDITING === "on";

/** The actor of a facts re-merge's edits: undone whole, with the proposals it changed (npm run facts:remerge -- --undo). */
export const REMERGE_ACTOR = "facts:remerge";
const REMERGE_WHOLE = "a re-merge is undone whole, with the proposals it changed: npm run facts:remerge -- --undo <re-merge id>";

export class EditingOff extends Error {
  constructor() {
    super("Editing is switched off on this server.");
  }
}

export function assertEditing() {
  if (!editingEnabled()) throw new EditingOff();
}

const dryRun = (state: WorldState, body: OperationBody): WorldState =>
  applyNew(state, { id: "preview", seq: state.seq + 1, body, layer: "curator", actor: "preview", proposalId: null });

/** A new entity's ID: derived from kind and name like the survey's, moved along when that ID is taken. */
export function newEntityId(state: WorldState, kind: string, name: string): string {
  for (let n = 1; ; n++) {
    const id = entityIdFor(kind, n === 1 ? name : `${name}#${n}`);
    if (!state.entities[id]) return id;
  }
}

export const newDeviceId = () => randomUUID();

/** Paragraph addresses named by the operations that are not paragraphs of this world's books. */
export async function missingPassages(db: Db, worldId: string, bodies: OperationBody[]): Promise<string[]> {
  const wanted = [...new Set(bodies.flatMap((b) => ("passages" in b ? b.passages : [])))];
  if (!wanted.length) return [];
  const found = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select("block.address")
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .where("block.address", "in", wanted)
    .execute();
  const have = new Set(found.map((f) => f.address));
  return wanted.filter((a) => !have.has(a));
}

/** Division addresses named by the operations (where a record starts or stops) that are not parts of this world's books. */
export async function missingParts(db: Db, worldId: string, bodies: OperationBody[]): Promise<string[]> {
  const wanted = [...new Set(bodies.flatMap((b) => [...("at" in b ? [b.at] : []), ...("until" in b && b.until ? [b.until] : [])]))];
  if (!wanted.length) return [];
  const found = await db
    .selectFrom("division")
    .innerJoin("world_source", "world_source.work_id", "division.work_id")
    .select("division.address")
    .where("world_source.world_id", "=", worldId)
    .where("division.address", "in", wanted)
    .execute();
  const have = new Set(found.map((f) => f.address));
  return wanted.filter((a) => !have.has(a));
}

/** Why the operations point outside the world's books, or null when they do not. */
async function outsideBooks(db: Db, worldId: string, bodies: OperationBody[]): Promise<string | null> {
  const [paragraphs, parts] = await Promise.all([missingPassages(db, worldId, bodies), missingParts(db, worldId, bodies)]);
  if (paragraphs.length) return `no such paragraph: ${paragraphs.join(", ")}`;
  if (parts.length) return `no such part of the book: ${parts.join(", ")}`;
  return null;
}

export async function currentState(db: Db, worldId: string): Promise<WorldState> {
  return replay(await loadOperations(db, worldId));
}

export interface Effect {
  entityId: string;
  name: string;
  before: number;
  after: number;
}

export type Preview = { ok: true; effects: Effect[]; after: WorldState } | { ok: false; reason: string };

/** Applies the operations to the current state without saving, and counts mentions before and after for each entity they touch. */
export async function previewEdits(db: Db, worldId: string, bodies: OperationBody[], state?: WorldState): Promise<Preview> {
  const before = state ?? (await currentState(db, worldId));
  let after = before;
  try {
    for (const body of bodies) after = dryRun(after, body);
  } catch (e) {
    if (e instanceof OperationRejected) return { ok: false, reason: e.message };
    throw e;
  }
  const outside = await outsideBooks(db, worldId, bodies);
  if (outside) return { ok: false, reason: outside };
  const touched = diffStates(before, after).filter((c) => c.part === "entity").map((c) => c.key);
  if (!touched.length) return { ok: true, effects: [], after };
  const [was, now] = await Promise.all([mentionsFor(db, worldId, before), mentionsFor(db, worldId, after)]);
  const effects = touched.map((id) => ({
    entityId: id,
    name: (after.entities[id] ?? before.entities[id]).name,
    before: was.byEntity.get(id)?.count ?? 0,
    after: now.byEntity.get(id)?.count ?? 0,
  }));
  return { ok: true, effects, after };
}

/**
 * Appends the operations as builder edits and rewrites the projections, in one transaction.
 * Checks passages first; the reducer checks the rest.
 */
export async function applyEdits(
  db: Db,
  worldId: string,
  bodies: OperationBody[],
  actor: string,
  proposalId: string | null = null,
  guard?: Guard,
): Promise<AppendResult> {
  return db.transaction().execute((trx) => applyEditsInTransaction(trx, worldId, bodies, actor, proposalId, guard));
}

/** Checked against the world under its lock, before an edit applies: why the edit no longer fits, or null. */
export type Guard = (state: WorldState) => string | null;

export async function applyEditsInTransaction(
  trx: Db,
  worldId: string,
  bodies: OperationBody[],
  actor: string,
  proposalId: string | null = null,
  guard?: Guard,
): Promise<AppendResult> {
  // Everything is checked under the world lock, against the world as it is, before anything is written.
  await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
  const ops = await loadOperations(trx, worldId);
  const before = replay(ops);
  if (guard) {
    const stale = guard(before);
    if (stale) throw new OperationRejected(stale);
  }
  const outside = await outsideBooks(trx, worldId, bodies);
  if (outside) throw new OperationRejected(outside);
  await checkCanon(trx, worldId, before, bodies, ops);
  const result = await appendInTransaction(
    trx,
    worldId,
    bodies.map((body) => ({ body, layer: "curator", actor, proposalId })),
  );
  if (result.applied.length) await projectInTransaction(trx, worldId);
  return result;
}

/**
 * A state's events in the order the book tells them, ranked as the projection ranks them: part, first paragraph, where
 * the quote starts in it, then the operation that made the event.
 */
async function tellingOrder(trx: Db, worldId: string, state: WorldState, firstSeq: Map<string, number>): Promise<string[]> {
  const part = new Map((await loadColumns(trx, worldId)).columns.map((c, i) => [c.address, i]));
  const firsts = [...new Set(Object.values(state.events).flatMap((e) => e.passages.slice(0, 1)))];
  const block = new Map(
    firsts.length ? (await trx.selectFrom("block").select(["address", "position", "text"]).where("address", "in", firsts).execute()).map((b) => [b.address!, b]) : [],
  );
  const MAX = Number.MAX_SAFE_INTEGER;
  const key = (id: string): number[] => {
    const e = state.events[id];
    const b = e.passages[0] ? block.get(e.passages[0]) : undefined;
    const start = b && e.quote ? quoteStart(e.quote, b.text) : -1;
    return [part.get(e.at) ?? MAX, b?.position ?? MAX, start < 0 ? MAX : start, firstSeq.get(id) ?? MAX];
  };
  return Object.keys(state.events).sort((a, b) => key(a).reduce((d, x, i) => d || x - key(b)[i], 0) || (a < b ? -1 : 1));
}

/**
 * The checks no single operation can make on its own, run on what the edits would leave: nobody holds two values of a
 * one-value link at once, no event comes before an event it depends on in the story, and no invariant is confirmed
 * without a passage. Only new breaks are refused, so an old one never blocks an unrelated edit or a replay.
 */
export async function checkCanon(trx: Db, worldId: string, before: WorldState, bodies: OperationBody[], ops: Operation[]) {
  const kinds = new Set<string>(bodies.flatMap((b) => (b.kind === "batch" ? b.bodies.map((x) => x.kind) : [b.kind])));
  const facts = ["undo", "entity.merge", "entity.persona", "entity.split", "fact.revise", "fact.state"].some((k) => kinds.has(k));
  const story = ["undo", "event.revise", "event.depend", "event.add"].some((k) => kinds.has(k));
  const invariants = ["undo", "world.invariant.set"].some((k) => kinds.has(k));
  if (!facts && !story && !invariants) return;
  // What the append would leave: an operation the reducer refuses is left out, with its own reason, as the append does.
  let after = before;
  for (const body of bodies) {
    try {
      after = applyNew(after, { id: "check", seq: after.seq + 1, body, layer: "curator", actor: "check", proposalId: null });
    } catch (e) {
      if (!(e instanceof OperationRejected)) throw e;
    }
  }
  // Every story must keep an invariant, so it must trace to the book: one is confirmed only with a passage that shows it.
  const uncited = (s: WorldState) => new Set(Object.entries(s.invariants).filter(([, i]) => i.confirmed && !i.passages.length).map(([id]) => id));
  const was = uncited(before);
  if (invariants && [...uncited(after)].some((id) => !was.has(id))) throw new OperationRejected("an invariant needs a passage from the book before it can be confirmed");
  if (facts) {
    const order = new Map((await loadColumns(trx, worldId)).columns.map((c, i) => [c.address, i]));
    if (oneValueOverlaps(after, order) > oneValueOverlaps(before, order)) {
      throw new OperationRejected("that would give someone two values at once of a link they can hold only one of; end one of the facts first");
    }
  }
  if (story) {
    // Telling order from the states themselves, the way the projection places events: part, then first paragraph. An
    // event the edit brings back is then where the book tells it, not wherever a stale projection left it.
    // The first operation that made each event, the projection's last tie-break; the edits' own come after the log's.
    const firstSeq = new Map<string, number>();
    [...ops.map((o) => o.body), ...bodies].forEach((b, i) => {
      for (const part of b.kind === "batch" ? b.bodies : [b]) if (part.kind === "event.add" && !firstSeq.has(part.eventId)) firstSeq.set(part.eventId, i + 1);
    });
    const [toldBefore, toldAfter] = await Promise.all([tellingOrder(trx, worldId, before, firstSeq), tellingOrder(trx, worldId, after, firstSeq)]);
    if (dependenciesOutOfOrder(after, toldAfter) > dependenciesOutOfOrder(before, toldBefore)) {
      throw new OperationRejected("that would put an event before an event it depends on in the story; change the placement or the dependency first");
    }
  }
}
export interface HistoryEntry {
  op: Operation;
  at: Date;
  /** Entity names as they were when the operation applied, for describing it. */
  names: Record<string, string>;
  /** Interactions as they were when the operation applied, as "Ann → Ben". */
  interactions: Record<string, string>;
  /** Set when a later operation undid this one. */
  undoneBy: number | null;
  /** Why Undo is not possible now; null when it is. */
  blocked: string | null;
}

/**
 * The world's builder edits, newest first. Whether each can be undone is decided by trying its undo
 * against the current state, the same check a real Undo meets.
 */
export async function editHistory(db: Db, worldId: string): Promise<{ entries: HistoryEntry[]; extracted: number }> {
  const rows = await db
    .selectFrom("operation")
    .select(["id", "seq", "payload", "layer", "actor", "proposal_id", "created_at"])
    .where("world_id", "=", worldId)
    .orderBy("seq")
    .execute();
  const ops = rows.map((r) => ({
    op: { id: r.id, seq: Number(r.seq), body: r.payload as OperationBody, layer: r.layer as Operation["layer"], actor: r.actor, proposalId: r.proposal_id },
    at: r.created_at,
  }));
  const world = await db.selectFrom("world").select("name").where("id", "=", worldId).executeTakeFirstOrThrow();
  let state = replay([]);
  const changes = new Map<number, StateChange[]>();
  const entries: HistoryEntry[] = [];
  let extracted = 0;
  for (const { op, at } of ops) {
    const before = state;
    state = apply(state, op);
    changes.set(op.seq, diffStates(before, state));
    if (op.layer !== "curator") {
      extracted += 1;
      continue;
    }
    const names = Object.fromEntries(
      Object.values({ ...before.entities, ...state.entities }).map((e) => [e.id, before.entities[e.id]?.name ?? e.name]),
    );
    const interactions: Record<string, string> = {};
    for (const [id, i] of Object.entries(before.interactions)) {
      if (!state.interactions[id]) interactions[id] = `${names[i.fromId] ?? "?"} \u2192 ${names[i.towardId] ?? "?"}`;
    }
    entries.push({ op, at, names, interactions, undoneBy: null, blocked: null });
  }
  const undone = new Map(
    ops.flatMap(({ op }) =>
      op.body.kind === "undo" || op.body.kind === "world.rename.undo" ? [[op.body.seq, op.seq] as const] : [],
    ),
  );
  const keysOf = (seq: number) => new Set(changes.get(seq)!.map((c) => `${c.part}:${c.key}`));
  for (const entry of entries) {
    const seq = entry.op.seq;
    entry.undoneBy = undone.get(seq) ?? null;
    if (entry.undoneBy) {
      entry.blocked = "already undone";
      continue;
    }
    if (entry.op.actor === REMERGE_ACTOR) {
      entry.blocked = REMERGE_WHOLE;
      continue;
    }
    const mine = changes.get(seq)!;
    if (entry.op.body.kind === "world.rename") {
      if (world.name !== entry.op.body.to) entry.blocked = "the world's name has changed since this rename";
      continue;
    }
    if (!mine.length) {
      entry.blocked = "it changed nothing";
      continue;
    }
    try {
      dryRun(state, { kind: "undo", seq, changes: mine });
    } catch (e) {
      if (!(e instanceof OperationRejected)) throw e;
      const keys = keysOf(seq);
      // The latest later edit that still stands and touched the same things.
      const blocker = [...ops]
        .reverse()
        .find(({ op }) => op.seq > seq && op.body.kind !== "undo" && !undone.has(op.seq) && [...keysOf(op.seq)].some((k) => keys.has(k)));
      entry.blocked = blocker ? `operation ${blocker.op.seq} changed the same thing; undo that first` : e.message;
    }
  }
  return { entries: entries.reverse(), extracted };
}

/** Builds the undo for operation `seq` from the log: what it changed, to be put back. `whole` is the re-merge's own undo. */
export async function undoBody(db: Db, worldId: string, seq: number, whole = false): Promise<OperationBody> {
  const ops = await loadOperations(db, worldId);
  const target = ops.find((o) => o.seq === seq);
  if (!target) throw new OperationRejected(`no operation ${seq}`);
  if (target.layer !== "curator") throw new OperationRejected("only builder edits can be undone here");
  if (target.actor === REMERGE_ACTOR && !whole) throw new OperationRejected(REMERGE_WHOLE);
  if (target.body.kind === "world.rename") {
    if (ops.some((op) => op.body.kind === "world.rename.undo" && op.body.seq === seq)) throw new OperationRejected("this world rename has already been undone");
    return { kind: "world.rename.undo", seq };
  }
  const before = replay(ops.filter((o) => o.seq < seq));
  const changes = diffStates(before, apply(before, target));
  if (!changes.length) throw new OperationRejected(`operation ${seq} changed nothing`);
  return { kind: "undo", seq, changes };
}
