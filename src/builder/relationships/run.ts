// Relationships from the book: one call per part proposes interactions, code checks the evidence, a second model judges
// whether each passage supports its claim, and what passes becomes operations. The rest waits for a person.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { callStructured, type CallContext, type CallResult, type PromptModule } from "@/src/llm/call";
import { loadColumns } from "@/src/viewer/map";
import { STANDING_LABEL } from "@/src/world/describe";
import { applyEditsInTransaction, currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations, type NewOperation } from "@/src/world/log";
import { AXES, DESCRIPTION_MAX, PASSAGES_MAX, QUOTE_MAX, Standing, type InteractionSnapshot } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { OperationRejected, replay, resolveEntity, type WorldState } from "@/src/world/reducer";
import { findQuote, NAME_REACH, namedNear, splitByWords, type UnitParagraph } from "./check";
import { extractPrompt, judgePrompt, type ExtractedInteraction, type JudgeItem } from "./prompt";

export const STAGE = "relationships";
export const UNIT_MAX_WORDS = 6000;
/** The most-named characters, offered in every part as well as those named there. */
const MAJOR_CAST = 10;
const JUDGE_BATCH = 12;

export interface Unit {
  /** "<part address>#<n>": the part, and which piece of it when it was cut. */
  key: string;
  at: string;
  label: string;
  workTitle: string;
  /** The paragraphs sent to the model. */
  paragraphs: UnitParagraph[];
  /** The whole part, and where this unit starts in it: evidence is checked against the whole part. */
  part: UnitParagraph[];
  offset: number;
}

export interface Judgement {
  verdict: "supports" | "partly" | "no";
  reason: string;
}

/** What a proposal row holds for this stage. */
export interface RelationshipProposal {
  interactionId: string;
  /** The interaction as it would be applied; null when the model's output could not become one. */
  body: InteractionSnapshot | null;
  raw: ExtractedInteraction;
  names: { from: string; toward: string };
  unitLabel: string;
  checks: { quote: string; names: string | null; judge: Judgement | null };
}

type Status = "accepted" | "flagged" | "rejected";

export interface RelationshipRunReport {
  units: number;
  calls: number;
  reusedCalls: number;
  failures: string[];
  proposed: number;
  accepted: number;
  flagged: number;
  rejected: number;
  /** Share of proposals that passed every check and were applied. */
  passRate: number;
  judge: Record<Judgement["verdict"] | "unjudged", number>;
  reasons: Record<string, number>;
  byUnit: { unit: string; label: string; proposed: number; accepted: number; flagged: number; rejected: number }[];
  costUsd: number;
  wallSeconds: number;
  stateHash: string;
}

/** The world's parts as extraction units, cut at paragraph boundaries above UNIT_MAX_WORDS. `parts` picks parts by their number. */
export async function loadUnits(db: Db, worldId: string, parts?: number[]): Promise<Unit[]> {
  const { works, columns, columnOf } = await loadColumns(db, worldId);
  const blocks = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.id", "block.address", "block.text", "block.division_id"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  const byColumn = new Map<string, UnitParagraph[]>();
  for (const b of blocks) {
    const column = b.division_id ? columnOf.get(b.division_id) : undefined;
    if (!column || !b.address) continue;
    byColumn.set(column, [...(byColumn.get(column) ?? []), { blockId: b.id, address: b.address, text: b.text }]);
  }
  const title = new Map(works.map((w) => [w.slug, w.title]));
  return columns
    .filter((c) => !parts || parts.includes(c.index))
    .flatMap((c) => {
      const part = byColumn.get(c.id) ?? [];
      const pieces = splitByWords(part, UNIT_MAX_WORDS);
      const starts = pieces.map((_, i) => pieces.slice(0, i).reduce((n, p) => n + p.length, 0));
      return pieces.map((paragraphs, i) => ({
        key: `${c.address}#${i + 1}`,
        at: c.address,
        label: [c.label, c.title && !c.label.includes(c.title) ? c.title : "", pieces.length > 1 ? `(piece ${i + 1} of ${pieces.length})` : ""].filter(Boolean).join(" "),
        workTitle: title.get(c.workSlug) ?? c.workTitle,
        paragraphs,
        part,
        offset: starts[i],
      }));
    });
}

/**
 * A stored successful call from one of the given runs with exactly the same request (system text, rendered input and
 * schema name), or a new call. Reuse ignores which model answered: it exists so a rerun after a crash or a code change
 * never pays twice for the same question.
 */
async function callOrReuse<I, O>(ctx: CallContext, prompt: PromptModule<I, O>, input: I, reuseRunIds: string[]): Promise<CallResult<O> & { reused?: boolean }> {
  if (reuseRunIds.length) {
    const request = { system: prompt.system, prompt: prompt.render(input), schemaName: prompt.schemaName };
    const rows = await ctx.db
      .selectFrom("model_call")
      .select(["id", "parsed"])
      .where("run_id", "in", reuseRunIds)
      .where("prompt_id", "=", prompt.id)
      .where("prompt_version", "=", prompt.version)
      .where("error", "is", null)
      .where(sql<boolean>`request = ${JSON.stringify(request)}::jsonb`)
      .orderBy("created_at", "desc")
      .execute();
    for (const row of rows) {
      const parsed = prompt.schema.safeParse(row.parsed);
      if (parsed.success) return { ok: true, output: parsed.data, callId: row.id, costUsd: 0, attemptIds: [], reused: true };
    }
  }
  return callStructured(ctx, prompt, input);
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}

/** Characters named in each paragraph, from the projections. */
async function characterMentions(db: Db, worldId: string) {
  const rows = await db
    .selectFrom("entity_mention")
    .innerJoin("entity", (j) => j.onRef("entity.id", "=", "entity_mention.entity_id").onRef("entity.world_id", "=", "entity_mention.world_id"))
    .select(["entity_mention.entity_id", "entity_mention.block_id", "entity_mention.count"])
    .where("entity_mention.world_id", "=", worldId)
    .where("entity.kind", "=", "character")
    .where("entity.status", "=", "active")
    .execute();
  const byBlock = new Map<string, Set<string>>();
  const total = new Map<string, number>();
  for (const r of rows) {
    byBlock.set(r.block_id, (byBlock.get(r.block_id) ?? new Set()).add(r.entity_id));
    total.set(r.entity_id, (total.get(r.entity_id) ?? 0) + r.count);
  }
  const major = [...total].sort((a, b) => b[1] - a[1]).slice(0, MAJOR_CAST).map(([id]) => id);
  return { byBlock, major };
}

/** The cast offered for one unit: characters named in it, most named first, then the major characters. */
function castFor(unit: Unit, state: WorldState, mentions: Map<string, Set<string>>, major: string[]): string[] {
  const counts = new Map<string, number>();
  for (const p of unit.paragraphs) for (const id of mentions.get(p.blockId) ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  const named = [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return [...new Set([...named, ...major])].filter((id) => state.entities[id]?.status === "active");
}

const castLine = (ref: string, e: WorldState["entities"][string]) => `${ref} | ${e.name} | ${e.aliases.join(", ") || "-"} | ${e.description || "-"}`;

interface Candidate {
  proposal: RelationshipProposal;
  status: Status;
  reason: string | null;
  /** Index in the part of the paragraph holding the quote, for the judge. */
  found: number | null;
}

/** One model item checked by code: rejected when it cannot be an interaction or its quote is not there, flagged when a party is not named nearby. */
function checkItem(item: ExtractedInteraction, unit: Unit, refs: Map<string, string>, state: WorldState, mentions: Map<string, Set<string>>): Candidate {
  const fromId = refs.get(item.from.trim());
  const towardId = refs.get(item.toward.trim());
  const name = (id: string | undefined, ref: string) => (id ? state.entities[id].name : ref || "nobody");
  const proposal: RelationshipProposal = {
    interactionId: randomUUID(),
    body: null,
    raw: item,
    names: { from: name(fromId, item.from), toward: name(towardId, item.toward) },
    unitLabel: unit.label,
    checks: { quote: "not checked", names: null, judge: null },
  };
  const reject = (reason: string): Candidate => ({ proposal, status: "rejected", reason, found: null });
  if (!fromId || !towardId) return reject("names a character not in the cast");
  if (fromId === towardId) return reject("has one character on both sides");
  const standings = AXES.flatMap((axis) => {
    const parsed = Standing.safeParse({ axis, word: item[axis] });
    return parsed.success ? [parsed.data] : [];
  });
  if (!standings.length) return reject("shows no standing");
  // Paragraph numbers are the unit's; evidence is checked against the whole part, so a cut never hides a neighbour.
  const cited = [...new Set(item.paragraphs.filter((n) => n >= 1 && n <= unit.paragraphs.length).map((n) => unit.offset + n - 1))];
  if (!cited.length) return reject("cites no paragraph of this part");
  const quote = findQuote(item.quote, cited, unit.part);
  if ("error" in quote) {
    proposal.checks.quote = quote.error;
    return reject(quote.error);
  }
  proposal.checks.quote = "found";
  const passages = [quote.found, ...cited.filter((i) => i !== quote.found)].slice(0, PASSAGES_MAX).map((i) => unit.part[i].address);
  const summary = item.summary.trim().slice(0, DESCRIPTION_MAX) || `${proposal.names.from} and ${proposal.names.toward}`;
  proposal.body = { fromId, towardId, at: unit.at, summary, standings, passages, quote: item.quote.trim().slice(0, QUOTE_MAX), certainty: item.certainty };
  // A party named elsewhere in the part is left to the judge, who reads the passage: first-person narrators and long
  // exchanges of "you" are rarely named near their own words. A party never named in the part is flagged.
  const far = [fromId, towardId].filter((id) => !namedNear(quote.found, id, mentions, unit.part));
  const absent = far.filter((id) => !namedNear(quote.found, id, mentions, unit.part, unit.part.length));
  const names = (ids: string[]) => ids.map((id) => state.entities[id].name).join(" and ");
  if (absent.length) {
    proposal.checks.names = `${names(absent)} not named in this part`;
    return { proposal, status: "flagged", reason: proposal.checks.names, found: quote.found };
  }
  if (far.length) proposal.checks.names = `${names(far)} named in this part, not within ${NAME_REACH} paragraphs`;
  return { proposal, status: "accepted", reason: null, found: quote.found };
}

/** The claim as the judge reads it: one sentence per standing, then the moment. */
function claimOf(p: RelationshipProposal): string {
  const standings = p.body!.standings.map((s) => `${p.names.from} ${STANDING_LABEL[s.word]} ${p.names.toward}.`).join(" ");
  return `${standings} The moment: ${p.body!.summary}`;
}

export interface RelationshipOptions {
  worldId: string;
  /** Part numbers to extract; all parts when absent. */
  parts?: number[];
  /** Reuse stored calls from these runs where the prompt and input are the same, including runs that died part-way. */
  reuseRunIds?: string[];
  /** Extract parts that already have relationship proposals in this world. */
  force?: boolean;
  concurrency?: number;
  log?: (message: string) => void;
}

export async function extractRelationships(db: Db, options: RelationshipOptions): Promise<RelationshipRunReport & { runId: string }> {
  const log = options.log ?? (() => {});
  const started = performance.now();
  const { worldId } = options;
  const units = await loadUnits(db, worldId, options.parts);
  if (!units.length) throw new Error("no parts to extract");
  const refuseDone = async (q: Db) => {
    if (options.force) return;
    const done = await q
      .selectFrom("proposal")
      .select("unit")
      .distinct()
      .where("world_id", "=", worldId)
      .where("stage", "=", STAGE)
      .where("unit", "in", units.map((u) => u.key))
      .execute();
    if (done.length) throw new Error(`already extracted: ${done.map((d) => d.unit).join(", ")}; pass --force to extract them again`);
  };
  await refuseDone(db);
  const state = await currentState(db, worldId);
  const { byBlock: mentions, major } = await characterMentions(db, worldId);
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({
      id: runId,
      world_id: worldId,
      stage: STAGE,
      params: JSON.stringify({
        parts: options.parts ?? null,
        reuseRunIds: options.reuseRunIds ?? [],
        prompts: [extractPrompt.id, extractPrompt.version, judgePrompt.id, judgePrompt.version],
      }),
    })
    .execute();
  log(`run ${runId}: ${units.length} units`);

  let cost = 0;
  let calls = 0;
  let reusedCalls = 0;
  const failures: string[] = [];
  const count = (r: { ok: boolean; costUsd?: number | null; reused?: boolean }) => {
    if (r.reused) reusedCalls += 1;
    else calls += 1;
    if (r.ok) cost += r.costUsd ?? 0;
  };

  const perUnit = await pool(units, options.concurrency ?? 6, async (unit) => {
    const cast = castFor(unit, state, mentions, major);
    const refs = new Map(cast.map((id, i) => [`c${i + 1}`, id]));
    const extracted = await callOrReuse(
      { db, stage: STAGE, tier: "strong", runId, unit: `extract:${unit.key}` },
      extractPrompt,
      { workTitle: unit.workTitle, partLabel: unit.label, cast: [...refs].map(([ref, id]) => castLine(ref, state.entities[id])), paragraphs: unit.paragraphs.map((p) => p.text) },
      options.reuseRunIds ?? [],
    );
    count(extracted);
    if (!extracted.ok) {
      failures.push(`${unit.key}: ${extracted.error}`);
      log(`  ${unit.label}: failed: ${extracted.error}`);
      return { unit, callId: extracted.callId, candidates: [] as Candidate[] };
    }
    const candidates = extracted.output.interactions.map((item) => checkItem(item, unit, refs, state, mentions));

    // The judge sees each passage, with the paragraph before it, and the claim; never the extractor's notes.
    const judged = candidates.filter((c) => c.proposal.body);
    for (let b = 0; b * JUDGE_BATCH < judged.length; b++) {
      const batch = judged.slice(b * JUDGE_BATCH, (b + 1) * JUDGE_BATCH);
      const items: JudgeItem[] = batch.map((c) => {
        const cited = c.proposal.body!.passages.map((a) => unit.part.find((p) => p.address === a)!.text);
        const before = c.found! > 0 ? [`(context) ${unit.part[c.found! - 1].text}`] : [];
        return { passages: [...before, ...cited], claim: claimOf(c.proposal) };
      });
      const verdicts = await callOrReuse({ db, stage: STAGE, tier: "small", runId, unit: `judge:${unit.key}#${b + 1}` }, judgePrompt, { workTitle: unit.workTitle, items }, options.reuseRunIds ?? []);
      count(verdicts);
      if (!verdicts.ok) failures.push(`${unit.key} judge ${b + 1}: ${verdicts.error}`);
      batch.forEach((c, i) => {
        // Exactly one verdict per item; none or several leaves it unjudged, which flags it.
        const mine = verdicts.ok ? verdicts.output.verdicts.filter((x) => x.item === i + 1) : [];
        const v = mine.length === 1 ? mine[0] : undefined;
        c.proposal.checks.judge = v ? { verdict: v.verdict, reason: v.reason } : null;
        const doubt = !v ? "not judged" : v.verdict === "supports" ? null : `judged ${v.verdict}: ${v.reason}`;
        if (!doubt) return;
        c.status = "flagged";
        c.reason = c.reason ? `${c.reason}; ${doubt}` : doubt;
      });
    }
    const tally = (s: Status) => candidates.filter((c) => c.status === s).length;
    log(`  ${unit.label}: ${candidates.length} proposed, ${tally("accepted")} accepted, ${tally("flagged")} flagged, ${tally("rejected")} rejected`);
    return { unit, callId: extracted.callId, candidates };
  });

  // Proposals first, so each operation can name the proposal it came from; then the accepted ones as operations.
  const rows = perUnit.flatMap(({ unit, callId, candidates }) =>
    candidates.map((c) => ({ id: randomUUID(), unit, callId, ...c })),
  );
  // One transaction under the world lock: another run that finished first is refused, and the projections never lag the log.
  const hash = await db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    await refuseDone(trx);
    for (let i = 0; i < rows.length; i += 200) {
      await trx
        .insertInto("proposal")
        .values(
          rows.slice(i, i + 200).map((r) => ({
            id: r.id,
            run_id: runId,
            world_id: worldId,
            stage: STAGE,
            unit: r.unit.key,
            model_call_id: r.callId || null,
            payload: JSON.stringify(r.proposal),
            status: r.status,
            reason: r.reason,
          })),
        )
        .execute();
    }
    const accepted = rows.filter((r) => r.status === "accepted");
    const ops: NewOperation[] = accepted.map((r) => ({
      body: { kind: "relationship.interact", interactionId: r.proposal.interactionId, ...r.proposal.body! },
      layer: "extracted",
      actor: STAGE,
      proposalId: r.id,
    }));
    const result = await appendInTransaction(trx, worldId, ops);
    for (const { index, reason } of result.rejected) {
      accepted[index].status = "rejected";
      accepted[index].reason = `refused by the world: ${reason}`;
      await trx.updateTable("proposal").set({ status: "rejected", reason: accepted[index].reason }).where("id", "=", accepted[index].id).execute();
    }
    return (await projectInTransaction(trx, worldId)).hash;
  });

  const tally = (s: Status, list = rows) => list.filter((r) => r.status === s).length;
  const reasons: Record<string, number> = {};
  for (const r of rows) {
    if (!r.reason) continue;
    const key = r.reason.replace(/^.* not named in this part/, "a character not named in this part").replace(/:.*$/, "");
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  const judge = { supports: 0, partly: 0, no: 0, unjudged: 0 };
  for (const r of rows) if (r.proposal.body) judge[r.proposal.checks.judge?.verdict ?? "unjudged"] += 1;
  const report: RelationshipRunReport = {
    units: units.length,
    calls,
    reusedCalls,
    failures,
    proposed: rows.length,
    accepted: tally("accepted"),
    flagged: tally("flagged"),
    rejected: tally("rejected"),
    passRate: rows.length ? Number((tally("accepted") / rows.length).toFixed(3)) : 0,
    judge,
    reasons,
    byUnit: units.map((u) => {
      const mine = rows.filter((r) => r.unit.key === u.key);
      return { unit: u.key, label: u.label, proposed: mine.length, accepted: tally("accepted", mine), flagged: tally("flagged", mine), rejected: tally("rejected", mine) };
    }),
    costUsd: Number(cost.toFixed(4)),
    wallSeconds: Math.round((performance.now() - started) / 1000),
    stateHash: hash,
  };
  await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
  return { runId, ...report };
}

/**
 * The paragraph that holds a quote typed by a person or proposed from an instruction, and the part it lies in.
 * With `at`, only that part is searched.
 */
export async function passageForQuote(db: Db, worldId: string, at: string | null, quote: string): Promise<{ address: string; at: string } | { error: string }> {
  const { columns, columnOf } = await loadColumns(db, worldId);
  const column = new Map(columns.map((c) => [c.id, c.address]));
  const rows = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.id as blockId", "block.address", "block.text", "block.division_id"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  const placed = rows.flatMap((r) => {
    const part = r.division_id ? column.get(columnOf.get(r.division_id) ?? "") : undefined;
    return r.address && part && (!at || part === at) ? [{ blockId: r.blockId, address: r.address, text: r.text, part }] : [];
  });
  const found = findQuote(quote, placed.map((_, i) => i), placed);
  if ("error" in found) return { error: found.error.replace("the cited paragraphs or next to them", at ? "that part of the book" : "the book") };
  return { address: placed[found.found].address, at: placed[found.found].part };
}

/**
 * Accepts a flagged interaction as the builder's decision: applied as a curator edit, with its parties followed through
 * any merge since, in one transaction with the decision.
 */
export async function acceptFlagged(db: Db, worldId: string, proposalId: string): Promise<{ ok: true; seq: number } | { ok: false; error: string }> {
  return db.transaction().execute(async (trx) => {
    // The world first, then the proposal: the order every review decision and undo takes, so none waits on another.
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const row = await trx
      .selectFrom("proposal")
      .select(["payload", "status", "reason"])
      .where("id", "=", proposalId)
      .where("world_id", "=", worldId)
      .where("stage", "=", STAGE)
      .forUpdate()
      .executeTakeFirst();
    if (!row) return { ok: false, error: "No such proposal." };
    if (row.status !== "flagged") return { ok: false, error: `This interaction is already ${row.status}.` };
    const proposal = row.payload as unknown as RelationshipProposal;
    if (!proposal.body) return { ok: false, error: "This interaction cannot be applied." };
    const state = replay(await loadOperations(trx, worldId));
    if (!resolveEntity(state, proposal.body.fromId) || !resolveEntity(state, proposal.body.towardId)) {
      return { ok: false, error: "One of its characters is retired; restore them first." };
    }
    let result;
    try {
      result = await applyEditsInTransaction(
        trx,
        worldId,
        [{ kind: "relationship.interact", interactionId: proposal.interactionId, ...proposal.body }],
        "builder:review",
        proposalId,
      );
    } catch (e) {
      if (e instanceof OperationRejected) return { ok: false, error: e.message };
      throw e;
    }
    if (result.rejected.length) return { ok: false, error: result.rejected[0].reason };
    await trx.updateTable("proposal").set({ status: "accepted", reason: `Accepted by the builder (flagged: ${row.reason})` }).where("id", "=", proposalId).execute();
    return { ok: true, seq: result.applied[0].seq };
  });
}

const ACCEPTED_BY_BUILDER = /^Accepted by the builder \(flagged: ([\s\S]*)\)$/;

/**
 * After an undo, under the world lock its transaction holds, flagged interactions the builder accepted follow the world: one whose moment the undo took away goes
 * back to review with its first reason, and one whose moment an undo of that undo restored is accepted again.
 * Runs in the undo's transaction.
 */
export async function syncReviewed(trx: Db, worldId: string, state: WorldState): Promise<void> {
  const rows = await trx
    .selectFrom("proposal")
    .select(["id", "status", "reason", "payload"])
    .where("world_id", "=", worldId)
    .where("stage", "=", STAGE)
    .where("status", "in", ["accepted", "flagged", "rejected"])
    .execute();
  for (const r of rows) {
    const present = !!state.interactions[(r.payload as unknown as RelationshipProposal).interactionId];
    // A moment the builder rejected after its acceptance was undone stays out: the later decision wins.
    if (r.status === "rejected" && present) throw new OperationRejected("the builder has since rejected this moment under Review; accept it there instead");
    const first = ACCEPTED_BY_BUILDER.exec(r.reason ?? "")?.[1];
    if (r.status === "accepted" && first !== undefined && !present) {
      await trx.updateTable("proposal").set({ status: "flagged", reason: first }).where("id", "=", r.id).execute();
    } else if (r.status === "flagged" && present) {
      await trx.updateTable("proposal").set({ status: "accepted", reason: `Accepted by the builder (flagged: ${r.reason})` }).where("id", "=", r.id).execute();
    }
  }
}

/** Rejects a flagged interaction. False when it was already decided. */
export async function rejectFlagged(db: Db, worldId: string, proposalId: string): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const result = await trx
      .updateTable("proposal")
      .set({ status: "rejected", reason: "Rejected by the builder" })
      .where("id", "=", proposalId)
      .where("world_id", "=", worldId)
      .where("stage", "=", STAGE)
      .where("status", "=", "flagged")
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  });
}
