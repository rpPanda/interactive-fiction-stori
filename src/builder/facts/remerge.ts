// Re-merging a facts run from its stored calls, after the checks or the merge change: no new model calls. The same calls
// give the same candidates, so each keeps its proposal and record IDs; only the outcome is decided again, and the world
// changes by the difference, as builder edits (actor "facts:remerge") that can be undone together.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { castLine, loadUnits, pool, storedCall, type Unit } from "@/src/builder/extract/common";
import { RETENTION_TEXT_REMOVED } from "@/src/privacy/retention";
import { linkLabel } from "@/src/world/describe";
import { applyEditsInTransaction, REMERGE_ACTOR, undoBody } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { ENTITY_KINDS, type EventSnapshot, type FactSnapshot, type KnowledgeSnapshot, type Operation, type SingleOperationBody } from "@/src/world/operations";
import { mentionsFor } from "@/src/world/projection";
import { apply, replay, snapshotToken, type WorldState } from "@/src/world/reducer";
import { earlierVersions, factsPrompt, judgePrompt, knowledgePrompt } from "./prompt";
import { factsReport, linksFor, mergeFacts, outcome, positionsFor, proposeUnit, STAGE, type Candidate, type FactProposal, type FactsRunReport, type UnitEnv } from "./run";


const PARTS = { fact: "facts", event: "events", knowledge: "knowledge" } as const;
type Part = keyof typeof PARTS;
const BATCH = 50;
export const REMERGE = REMERGE_ACTOR;
const BUILDER_DECISION = /^(Accepted|Rejected) by the builder/;

interface ProposalRow {
  id: string;
  unit: string;
  model_call_id: string | null;
  status: string;
  reason: string | null;
  payload: FactProposal;
}

export interface RemergeReport {
  run: string;
  dryRun: boolean;
  /** Records the re-merge adds, removes and revises, by kind. */
  changes: Record<Part, { added: number; removed: number; revised: number }>;
  /** The fact changes in words: "+" added, "-" removed, "~" revised. */
  lines: string[];
  /** Proposals whose outcome changed, as "flagged -> accepted". */
  proposals: Record<string, number>;
  /** Records a person or a later stage changed since the run: left as they are, with their proposals. */
  kept: number;
  /** Proposals the builder decided under Review: their decision stands. */
  carried: number;
  /** Revisions the merge would make to facts it does not own or that were changed since: left out. */
  heldBack: string[];
  /** Pass rate before and after. */
  passRate: { before: number; after: number };
  /** This re-merge's ID, for --undo; empty for a dry run. */
  id: string;
  /** Its place among the run's re-merges, given under the world lock: undo goes newest first. */
  order: number;
  /** The operations written, and what the undo restores. */
  seqs: number[];
  previous: { report: FactsRunReport; proposals: { id: string; status: string; reason: string | null; payload: FactProposal }[] };
  /** The proposals as this re-merge left them, and the run's report: an undo refuses once either changed. */
  left: { proposals: { id: string; token: string }[]; report: string };
  undone?: { seqs: number[] };
}

/** A proposal row's fingerprint: what Review and an undo act on. */
const rowToken = (r: { status: string; reason: string | null; payload: unknown }) => snapshotToken({ status: r.status, reason: r.reason, payload: JSON.parse(JSON.stringify(r.payload)) });

/** The record ID an operation creates, with its kind. */
function createdBy(op: FactProposal["op"]): { part: Part; id: string } | null {
  if (op?.kind === "fact.state") return { part: "fact", id: op.factId };
  if (op?.kind === "event.add") return { part: "event", id: op.eventId };
  if (op?.kind === "knowledge.record") return { part: "knowledge", id: op.knowledgeId };
  return null;
}

function setCreatedId(op: NonNullable<FactProposal["op"]>, id: string) {
  if (op.kind === "fact.state") op.factId = id;
  else if (op.kind === "event.add") op.eventId = id;
  else if (op.kind === "knowledge.record") op.knowledgeId = id;
}

/**
 * The cast a stored facts call was offered, as entity IDs in ref order, read back from its request: who "e3" was then,
 * in the world as it stood then. Null when a line matches no one or more than one.
 */
function castOf(prompt: string, state: WorldState): string[] | { error: string } {
  const lines = prompt.slice(prompt.indexOf("<cast>\n") + 7, prompt.indexOf("\n</cast>")).split("\n");
  const byLine = new Map<string, string[]>();
  for (const e of Object.values(state.entities)) {
    if (e.status !== "active") continue;
    const rest = castLine("", e, true);
    byLine.set(rest, [...(byLine.get(rest) ?? []), e.id]);
  }
  const cast: string[] = [];
  for (const [i, line] of lines.entries()) {
    const ref = `e${i + 1}`;
    const ids = line.startsWith(`${ref} | `) ? byLine.get(line.slice(ref.length)) : undefined;
    if (ids?.length !== 1) return { error: `cannot tell who ${ref} was ("${line.slice(0, 80)}")` };
    cast.push(ids[0]);
  }
  return cast;
}

const lockWorld = (trx: Db, worldId: string) => trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();

/** Re-merges a facts run from its stored calls. With dryRun, reports the difference and changes nothing. */
export async function remergeFacts(db: Db, options: { worldId: string; runId: string; dryRun?: boolean; log?: (m: string) => void }): Promise<RemergeReport> {
  const { worldId, runId } = options;
  const log = options.log ?? (() => {});
  return db.transaction().execute(async (trx) => {
    await lockWorld(trx, worldId);
    const run = await trx.selectFrom("builder_run").select(["params", "report", "created_at"]).where("id", "=", runId).where("world_id", "=", worldId).where("stage", "=", STAGE).executeTakeFirst();
    if (!run?.report) throw new Error(`no finished facts run ${runId} in this world`);
    const oldReport = run.report as unknown as FactsRunReport;
    const parts = (run.params as { parts?: number[] | null }).parts ?? undefined;
    const units = await loadUnits(trx, worldId, parts);
    const rows = (await trx.selectFrom("proposal").select(["id", "unit", "model_call_id", "status", "reason", "payload"]).where("run_id", "=", runId).execute()) as unknown as ProposalRow[];
    const callIds = rows.flatMap((row) => row.model_call_id ? [row.model_call_id] : []);
    if (callIds.length) {
      const scrubbed = await trx
        .selectFrom("model_call")
        .select("id")
        .where("id", "in", callIds)
        .where("error", "is", null)
        .where(sql<boolean>`request = '{}'::jsonb and raw_output is null and parsed is null`)
        .executeTakeFirst();
      if (scrubbed) throw new Error(RETENTION_TEXT_REMOVED);
    }
    // Calls are found as the run found them: the newest exact match in the runs it reused, else the call it made itself.
    const reuseRuns = (run.params as { reuseRunIds?: string[] }).reuseRunIds ?? [];
    const ops = await loadOperations(trx, worldId);

    // The world as the run's calls saw it: every operation made before the run started.
    const last = await trx.selectFrom("operation").select((eb) => eb.fn.max("seq").as("seq")).where("world_id", "=", worldId).where("created_at", "<", run.created_at).executeTakeFirst();
    const then = replay(ops.filter((o) => o.seq <= Number(last?.seq ?? 0)));
    const mentions = new Map<string, Set<string>>();
    for (const [entityId, m] of (await mentionsFor(trx, worldId, then)).byEntity) {
      if (!(ENTITY_KINDS as readonly string[]).includes(then.entities[entityId]?.kind)) continue;
      for (const blockId of m.byBlock.keys()) mentions.set(blockId, (mentions.get(blockId) ?? new Set()).add(entityId));
    }
    const env: UnitEnv = {
      state: then,
      mentions,
      links: linksFor(then),
      call: async (unit, _tier, prompt, input) => {
        // The question as asked now, then as earlier versions of the prompt asked it: a run made before a prompt change still re-merges.
        for (const asked of [prompt, ...earlierVersions(prompt)]) {
          const stored = (await storedCall(trx, asked, input, reuseRuns)) ?? (await storedCall(trx, asked, input, [runId], unit));
          if (stored) return stored;
        }
        return { ok: false, error: `no stored call answers ${unit} as asked now`, callId: "", attemptIds: [] };
      },
      count: () => {},
      failures: [],
    };
    // A part the run proposed nothing in gives nothing again. Otherwise the cast is read from the call its proposals came
    // from: the same cast went to both of its calls.
    const callOf = new Map(rows.filter((r) => r.model_call_id).map((r) => [r.unit, r.model_call_id!]));
    const perUnit = await pool(units, 4, async (unit: Unit) => {
      const callId = callOf.get(unit.key);
      if (!callId) return [];
      const stored = await trx.selectFrom("model_call").select("request").where("id", "=", callId).executeTakeFirstOrThrow();
      const cast = castOf((stored.request as { prompt: string }).prompt, then);
      if ("error" in cast) throw new Error(`${unit.key}: ${cast.error}`);
      return proposeUnit(unit, cast, env);
    });
    if (env.failures.length) throw new Error(`the stored calls no longer answer this run's questions, so re-merging would need new model calls: ${env.failures.slice(0, 5).join("; ")}`);
    const all = perUnit.flat();

    // Each candidate meets the proposal the same output made, and takes its IDs: by part, kind, output and the judge's
    // verdict on it. Identical in all of those, two are interchangeable; the one whose record the world holds goes first,
    // as the merge applies the first of them.
    const byOutput = new Map<string, ProposalRow[]>();
    const outputKey = (unit: string, p: FactProposal) => `${unit}|${p.kind}|${snapshotToken(p.raw)}|${snapshotToken(p.checks.judge ?? null)}`;
    const now = replay(ops);
    const holds = (r: ProposalRow) => {
      const made = createdBy(r.payload.op);
      return made ? Number(!!now[PARTS[made.part]][made.id]) : 0;
    };
    for (const r of [...rows].sort((a, b) => holds(b) - holds(a))) {
      const key = outputKey(r.unit, r.payload);
      byOutput.set(key, [...(byOutput.get(key) ?? []), r]);
    }
    const old = new Map<Candidate, ProposalRow>();
    for (const c of all) {
      const r = byOutput.get(outputKey(c.unit.key, c.proposal))?.shift();
      if (!r) throw new Error(`${c.unit.key}: the stored calls give a ${c.proposal.kind} this run never proposed; re-merge refused`);
      old.set(c, r);
      c.id = r.id;
      const made = createdBy(r.payload.op);
      if (made && c.proposal.op && createdBy(c.proposal.op)?.part === made.part) setCreatedId(c.proposal.op, made.id);
    }
    if ([...byOutput.values()].some((l) => l.length)) throw new Error("this run has proposals its stored calls no longer give; re-merge refused");

    // What the run owns: the records its own operations (and earlier re-merges, and their undos) made or changed. One a
    // person or another stage changed after the run is kept as it is.
    const earlier = await trx.selectFrom("builder_run").select("report").where("world_id", "=", worldId).where("stage", "=", REMERGE).where("params", "@>", JSON.stringify({ run: runId })).execute();
    const runRows = new Set(rows.map((r) => r.id));
    const ownedSeqs = new Set([
      ...ops.filter((o) => o.layer === "extracted" && o.actor === STAGE && o.proposalId && runRows.has(o.proposalId)).map((o) => o.seq),
      ...earlier.flatMap((e) => {
        const r = e.report as unknown as RemergeReport;
        return [...r.seqs, ...(r.undone?.seqs ?? [])];
      }),
    ]);
    const firstBefore = new Map<string, unknown>();
    const kept = new Set<string>();
    /** What each of the run's proposals changed through its own operations. */
    const touchedBy = new Map<string, Set<string>>();
    let state = replay([]);
    for (const op of ops) {
      const next = apply(state, op);
      // An event another stage or a person made depend on, or depend on another, is theirs too.
      if (!ownedSeqs.has(op.seq) && state.dependencies !== next.dependencies) {
        for (const id of new Set([...Object.keys(state.dependencies), ...Object.keys(next.dependencies)])) {
          if (state.dependencies[id] === next.dependencies[id]) continue;
          for (const e of [id, ...(state.dependencies[id] ?? []), ...(next.dependencies[id] ?? [])]) if (firstBefore.has(`event:${e}`)) kept.add(`event:${e}`);
        }
      }
      for (const part of Object.keys(PARTS) as Part[]) {
        const [a, b] = [state[PARTS[part]] as Record<string, unknown>, next[PARTS[part]] as Record<string, unknown>];
        if (a === b) continue;
        for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (a[id] === b[id]) continue;
          const key = `${part}:${id}`;
          if (ownedSeqs.has(op.seq)) {
            if (!firstBefore.has(key)) firstBefore.set(key, a[id] ?? null);
            if (op.proposalId) touchedBy.set(op.proposalId, (touchedBy.get(op.proposalId) ?? new Set()).add(key));
          } else if (firstBefore.has(key)) kept.add(key);
        }
      }
      state = next;
    }
    // A builder's decision stands, and a candidate tied to a kept record stays as it was, with every record it is tied
    // to: the record it made, the fact it folded into or would end, and anything its operations changed. Those records
    // then keep other candidates tied to them, until nothing more is kept. So a fact a person removed is not made again,
    // and a kept candidate's other effects are not undone.
    const tiedTo = new Map(
      all.map((c) => {
        const r = old.get(c)!;
        const op = r.payload.op;
        const made = createdBy(op);
        return [c, [...(made ? [`${made.part}:${made.id}`] : []), ...(r.payload.mergedInto ? [`fact:${r.payload.mergedInto}`] : []), ...(op?.kind === "fact.revise" ? [`fact:${op.factId}`] : []), ...(touchedBy.get(r.id) ?? [])]];
      }),
    );
    const decided = new Set(all.filter((c) => BUILDER_DECISION.test(old.get(c)!.reason ?? "")));
    const fixed = new Set(decided);
    const protectedKeys = new Set([...kept, ...[...decided].flatMap((c) => tiedTo.get(c)!)]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const c of all) {
        if (fixed.has(c) || !tiedTo.get(c)!.some((k) => protectedKeys.has(k))) continue;
        fixed.add(c);
        tiedTo.get(c)!.forEach((k) => protectedKeys.add(k));
        grew = true;
      }
    }
    const carried = decided.size;
    const keptCandidates = fixed.size - decided.size;
    for (const c of fixed) {
      const r = old.get(c)!;
      Object.assign(c, { status: r.status as Candidate["status"], reason: r.reason, proposal: r.payload });
    }
    const owned = new Set([...firstBefore.keys()].filter((k) => !protectedKeys.has(k)));

    // The merge starts from the world without the run's own records, its held facts as they were before it.
    const base: WorldState = { ...now, facts: { ...now.facts }, events: { ...now.events }, knowledge: { ...now.knowledge } };
    for (const key of owned) {
      const [part, id] = key.split(":") as [Part, string];
      const was = firstBefore.get(key);
      const map = base[PARTS[part]] as Record<string, unknown>;
      if (was) map[id] = was;
      else delete map[id];
    }
    const merging = all.filter((c) => !fixed.has(c));
    const { revisions } = mergeFacts(merging, base, await positionsFor(trx, worldId, merging, base));
    const heldBack: string[] = [];
    const allowed = revisions.filter((r) => {
      if (owned.has(`fact:${r.op.factId}`)) return true;
      heldBack.push(`${describe(now, r.op)} (the fact changed since, or is not this run's)`);
      return false;
    });

    // The world the new outcome makes, and the difference from the world as it is.
    // A record the world already holds exactly as the outcome has it is taken as it stands, so an entity retired since
    // cannot refuse what nothing changes.
    let target = base;
    for (const body of [...outcome(merging).map((c) => c.proposal.op!), ...allowed.map((r) => r.op)]) {
      const made = createdBy(body);
      if (made) {
        const idKey = made.part === "fact" ? "factId" : made.part === "event" ? "eventId" : "knowledgeId";
        const snapshot = Object.fromEntries(Object.entries(body).filter(([k]) => k !== "kind" && k !== idKey));
        const held = now[PARTS[made.part]][made.id];
        if (held && snapshotToken(held) === snapshotToken(snapshot)) {
          target = { ...target, [PARTS[made.part]]: { ...target[PARTS[made.part]], [made.id]: held } };
          continue;
        }
      }
      target = apply(target, { id: "remerge", seq: target.seq + 1, body, layer: "curator", actor: REMERGE, proposalId: null });
    }
    const removals: SingleOperationBody[] = [];
    const revises: SingleOperationBody[] = [];
    const adds: SingleOperationBody[] = [];
    const changes = { fact: { added: 0, removed: 0, revised: 0 }, event: { added: 0, removed: 0, revised: 0 }, knowledge: { added: 0, removed: 0, revised: 0 } };
    const lines: string[] = [];
    for (const part of Object.keys(PARTS) as Part[]) {
      const [a, b] = [now[PARTS[part]] as Record<string, unknown>, target[PARTS[part]] as Record<string, unknown>];
      for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        if (snapshotToken(a[id]) === snapshotToken(b[id])) continue;
        if (!owned.has(`${part}:${id}`) && a[id]) throw new Error(`re-merge would change ${part} ${id}, which this run does not own; refused`);
        if (!b[id]) {
          changes[part].removed += 1;
          removals.push(part === "fact" ? { kind: "fact.remove", factId: id } : part === "event" ? { kind: "event.remove", eventId: id } : { kind: "knowledge.remove", knowledgeId: id });
          if (part === "fact") lines.push(`- ${describe(now, a[id] as FactSnapshot)}`);
        } else if (!a[id]) {
          changes[part].added += 1;
          adds.push(
            part === "fact"
              ? { kind: "fact.state", factId: id, ...(b[id] as FactSnapshot) }
              : part === "event"
                ? { kind: "event.add", eventId: id, ...(b[id] as EventSnapshot) }
                : { kind: "knowledge.record", knowledgeId: id, ...(b[id] as KnowledgeSnapshot) },
          );
          if (part === "fact") lines.push(`+ ${describe(target, b[id] as FactSnapshot)}`);
        } else {
          changes[part].revised += 1;
          revises.push(
            part === "fact"
              ? { kind: "fact.revise", factId: id, ...(b[id] as FactSnapshot) }
              : part === "event"
                ? { kind: "event.revise", eventId: id, ...(b[id] as EventSnapshot) }
                : { kind: "knowledge.revise", knowledgeId: id, ...(b[id] as KnowledgeSnapshot) },
          );
          if (part === "fact") lines.push(`~ ${describe(target, b[id] as FactSnapshot)} (was: ${describe(now, a[id] as FactSnapshot)})`);
        }
      }
    }

    // The proposals as they now stand; the run's report counted again from them.
    const previous: RemergeReport["previous"] = { report: oldReport, proposals: [] };
    const moved: Record<string, number> = {};
    const updates: Candidate[] = [];
    for (const c of merging) {
      const r = old.get(c)!;
      if (r.status === c.status && r.reason === c.reason && snapshotToken(r.payload) === snapshotToken(JSON.parse(JSON.stringify(c.proposal)))) continue;
      updates.push(c);
      previous.proposals.push({ id: r.id, status: r.status, reason: r.reason, payload: r.payload });
      const move = `${r.status} -> ${c.status}`;
      moved[move] = (moved[move] ?? 0) + 1;
    }
    const report: RemergeReport = {
      id: options.dryRun ? "" : randomUUID(),
      order: 1 + Math.max(0, ...earlier.map((e) => (e.report as unknown as RemergeReport).order ?? 0)),
      run: runId,
      dryRun: !!options.dryRun,
      changes,
      lines,
      proposals: moved,
      kept: keptCandidates,
      carried,
      heldBack,
      passRate: { before: oldReport.passRate, after: 0 },
      seqs: [],
      previous,
      left: { proposals: [], report: "" },
    };
    const bodies = [...removals, ...revises, ...adds];
    log(`${bodies.length} changes to the world, ${updates.length} proposals changed`);
    if (options.dryRun) {
      report.passRate.after = factsReport(all, units, oldReport).passRate;
      return report;
    }

    const batches = Array.from({ length: Math.ceil(bodies.length / BATCH) }, (_, i) => ({
      kind: "batch" as const,
      label: `Re-merged facts run ${runId.slice(0, 8)}: ${bodies.length} changes (${i + 1} of ${Math.ceil(bodies.length / BATCH)})`,
      bodies: bodies.slice(i * BATCH, (i + 1) * BATCH),
    }));
    let stateHash = oldReport.stateHash;
    if (batches.length) {
      const result = await applyEditsInTransaction(trx, worldId, batches, REMERGE);
      if (result.rejected.length) throw new Error(`refused: ${result.rejected[0].reason}`);
      report.seqs = result.applied.map((o: Operation) => o.seq);
      const projected = await trx.selectFrom("projection_state").select("state_sha256").where("world_id", "=", worldId).executeTakeFirstOrThrow();
      stateHash = projected.state_sha256;
    }
    for (const c of updates) {
      await trx.updateTable("proposal").set({ status: c.status, reason: c.reason, payload: JSON.stringify(c.proposal) }).where("id", "=", c.id).execute();
    }
    const runReport = factsReport(all, units, { ...oldReport, stateHash });
    report.passRate.after = runReport.passRate;
    report.left = { proposals: updates.map((c) => ({ id: c.id, token: rowToken({ status: c.status, reason: c.reason, payload: c.proposal }) })), report: snapshotToken(JSON.parse(JSON.stringify(runReport))) };
    await trx.updateTable("builder_run").set({ report: JSON.stringify(runReport) }).where("id", "=", runId).execute();
    await trx
      .insertInto("builder_run")
      .values({ id: report.id, world_id: worldId, stage: REMERGE, params: JSON.stringify({ run: runId, prompts: [factsPrompt.id, factsPrompt.version, knowledgePrompt.id, knowledgePrompt.version, judgePrompt.id, judgePrompt.version] }), report: JSON.stringify(report) })
      .execute();
    return report;
  });
}

/**
 * Undoes a re-merge whole: its operations, newest first, then its proposals and the run's report as they were. Refused
 * while a later re-merge of the run stands, or once a proposal it changed was decided since (undo that decision first).
 */
export async function undoRemerge(db: Db, worldId: string, remergeId: string): Promise<{ seqs: number[] }> {
  return db.transaction().execute(async (trx) => {
    await lockWorld(trx, worldId);
    const row = await trx.selectFrom("builder_run").select("report").where("id", "=", remergeId).where("world_id", "=", worldId).where("stage", "=", REMERGE).forUpdate().executeTakeFirst();
    if (!row) throw new Error(`no re-merge ${remergeId} in this world`);
    const report = row.report as unknown as RemergeReport;
    if (report.undone) throw new Error("this re-merge is already undone");
    const others = await trx.selectFrom("builder_run").select(["id", "report"]).where("world_id", "=", worldId).where("stage", "=", REMERGE).where("params", "@>", JSON.stringify({ run: report.run })).where("id", "!=", remergeId).execute();
    const standing = others.find((l) => {
      const r = l.report as unknown as RemergeReport;
      return !r.undone && (r.order ?? 0) > (report.order ?? 0);
    });
    if (standing) throw new Error(`a later re-merge of this run stands (${standing.id}); undo it first`);
    const run = await trx.selectFrom("builder_run").select("report").where("id", "=", report.run).executeTakeFirstOrThrow();
    if (snapshotToken(run.report) !== report.left.report) throw new Error("the run's report changed since this re-merge; refused");
    const ids = report.left.proposals.map((p) => p.id);
    const now = ids.length ? await trx.selectFrom("proposal").select(["id", "status", "reason", "payload"]).where("id", "in", ids).forUpdate().execute() : [];
    const changed = report.left.proposals.filter((p) => {
      const r = now.find((x) => x.id === p.id);
      return !r || rowToken(r) !== p.token;
    });
    if (changed.length) throw new Error(`${changed.length} proposal(s) this re-merge changed were decided since, such as ${changed[0].id}; undo those decisions under Review first`);
    const seqs: number[] = [];
    for (const seq of [...report.seqs].reverse()) {
      const result = await applyEditsInTransaction(trx, worldId, [await undoBody(trx, worldId, seq, true)], REMERGE);
      if (result.rejected.length) throw new Error(`cannot undo operation ${seq}: ${result.rejected[0].reason}`);
      seqs.push(...result.applied.map((o) => o.seq));
    }
    for (const p of report.previous.proposals) {
      await trx.updateTable("proposal").set({ status: p.status, reason: p.reason, payload: JSON.stringify(p.payload) }).where("id", "=", p.id).execute();
    }
    await trx.updateTable("builder_run").set({ report: JSON.stringify(report.previous.report) }).where("id", "=", report.run).execute();
    await trx.updateTable("builder_run").set({ report: JSON.stringify({ ...report, undone: { seqs } }) }).where("id", "=", remergeId).execute();
    return { seqs };
  });
}

function describe(state: WorldState, f: FactSnapshot): string {
  const name = (id: string | null | undefined) => (id ? (state.entities[id]?.name ?? "?") : "");
  const words = `${name(f.subjectId)} ${linkLabel(f.link, state.links)} ${name(f.objectId)}`;
  const span = `${f.at}${f.until ? `..${f.until}` : ""}`;
  return `${f.says ? `${name(f.says)} says that ` : ""}${words} [${span}]${f.toldBy ? ` (told by ${name(f.toldBy)})` : ""}`;
}
