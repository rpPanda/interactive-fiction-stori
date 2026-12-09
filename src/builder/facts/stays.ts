// Closing stays the merge leaves open: "is at" and "lives at" end only when a rival place is found, so someone who leaves
// off-page stays put. One call per part lists the stays that hold there and asks which the part ends; code checks the
// quote, the judge reads the passage, and an ending that passes closes the stay at that part. A doubted one goes to
// Review as the revision accepting it would make.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { callOrReuse, entityMentions, JUDGE_BATCH, loadUnits, pool, type Unit } from "@/src/builder/extract/common";
import { linkLabel } from "@/src/world/describe";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations } from "@/src/world/log";
import { ENTITY_KINDS, PASSAGES_MAX, type FactSnapshot, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { apply, nestedValues, replay, resolveForFacts, snapshotToken, type WorldState } from "@/src/world/reducer";
import { loadColumns } from "@/src/viewer/map";
import { judgePrompt, staysPrompt, type ExtractedFact } from "./prompt";
import { evidenceOf, STAGE as FACTS, type FactProposal } from "./run";

export const STAGE = "stays";
const STAY_LINKS = ["located_at", "lives_at"];

export interface StaysReport {
  units: number;
  calls: number;
  reusedCalls: number;
  failures: string[];
  ended: { accepted: number; flagged: number; rejected: number };
  /** The stays closed, in words. */
  lines: string[];
  costUsd: number;
  wallSeconds: number;
}

interface Ending {
  id: string;
  unit: Unit;
  callId: string;
  factId: string;
  proposal: FactProposal;
  status: "accepted" | "flagged" | "rejected";
  reason: string | null;
}

const snapshotOf = (state: WorldState, id: string): FactSnapshot => ({ ...state.facts[id] });

/**
 * Stays an earlier merge ended where a place within them (or around them) was recorded, as if it were a rival: "lives at
 * Hunsford" ended where "lives at Hunsford Parsonage" begins. Each is opened again up to its next real rival, or the
 * same stay told again, as the merge now settles them. Code only.
 */
export function reopenNested(state: WorldState, order: Map<string, number>): Extract<OperationBody, { kind: "fact.revise" }>[] {
  const at = (a: string | null) => (a === null ? Number.MAX_SAFE_INTEGER : (order.get(a) ?? Number.MAX_SAFE_INTEGER));
  const nested = nestedValues(state);
  const who = (f: FactSnapshot) => resolveForFacts(state, f.subjectId) ?? f.subjectId;
  const where = (f: FactSnapshot) => resolveForFacts(state, f.objectId) ?? f.objectId;
  const stays = Object.entries(state.facts).filter(([, f]) => STAY_LINKS.includes(f.link) && !f.says && f.status === "accepted");
  const revisions: Extract<OperationBody, { kind: "fact.revise" }>[] = [];
  for (const [factId, f] of stays) {
    if (f.until === null) continue;
    const others = stays.map(([, g]) => g).filter((g) => g !== f && g.link === f.link && who(g) === who(f));
    const startingAtEnd = others.filter((g) => g.at === f.until);
    const real = (g: FactSnapshot) => where(g) !== where(f) && !nested(f.link, where(f), where(g));
    if (!startingAtEnd.some((g) => nested(f.link, where(f), where(g))) || startingAtEnd.some(real)) continue;
    const next = others.filter((g) => at(g.at) > at(f.at) && (real(g) || where(g) === where(f))).sort((x, y) => at(x.at) - at(y.at))[0];
    const until = next?.at ?? null;
    if (until !== f.until) revisions.push({ kind: "fact.revise", factId, ...f, until });
  }
  return revisions;
}

export async function endStays(db: Db, options: { worldId: string; parts?: number[]; reuseRunIds?: string[]; concurrency?: number; log?: (m: string) => void }): Promise<StaysReport & { runId: string }> {
  const log = options.log ?? (() => {});
  const started = performance.now();
  const { worldId } = options;
  const units = await loadUnits(db, worldId, options.parts);
  if (!units.length) throw new Error("no parts to read");
  const read = await currentState(db, worldId);
  const { columns } = await loadColumns(db, worldId);
  const order = new Map(columns.map((c, i) => [c.address, i]));
  // Stays an older merge ended at a place within them are opened first, so the parts below can end them where the book does.
  const reopened = reopenNested(read, order);
  const state = reopened.reduce((st, body) => apply(st, { id: "reopen", seq: st.seq + 1, body, layer: "extracted", actor: STAGE, proposalId: null }), read);
  const label = new Map(columns.map((c) => [c.address, c.label]));
  const at = (a: string | null) => (a === null ? Number.MAX_SAFE_INTEGER : (order.get(a) ?? Number.MAX_SAFE_INTEGER));
  const { byBlock: mentions } = await entityMentions(db, worldId, [...ENTITY_KINDS]);
  const name = (id: string) => state.entities[id]?.name ?? "someone";
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({ id: runId, world_id: worldId, stage: STAGE, params: JSON.stringify({ parts: options.parts ?? null, reuseRunIds: options.reuseRunIds ?? [], prompts: [staysPrompt.id, staysPrompt.version, judgePrompt.id, judgePrompt.version] }) })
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
  const call = <I, O>(unit: string, tier: "strong" | "small", prompt: Parameters<typeof callOrReuse<I, O>>[1], input: I) =>
    callOrReuse({ db, stage: STAGE, tier, runId, unit }, prompt, input, options.reuseRunIds ?? []);

  const perUnit = await pool(units, options.concurrency ?? 6, async (unit): Promise<Ending[]> => {
    // The stays that hold when the part begins or start in it, of people or places the part names.
    const named = new Set(unit.paragraphs.flatMap((p) => [...(mentions.get(p.blockId) ?? [])]));
    const holding = Object.entries(state.facts).filter(
      ([, f]) => STAY_LINKS.includes(f.link) && !f.says && f.status === "accepted" && at(f.at) <= at(unit.at) && at(f.until) > at(unit.at) && (named.has(f.subjectId) || named.has(f.objectId)),
    );
    if (!holding.length) return [];
    const refs = new Map(holding.map(([id], i) => [`s${i + 1}`, id]));
    const stays = holding.map(([, f], i) => `s${i + 1} | ${name(f.subjectId)} | ${linkLabel(f.link, state.links)} | ${name(f.objectId)} | since ${f.at === unit.at ? "this part" : (label.get(f.at) ?? f.at)}`);
    const result = await call(`stays:${unit.key}`, "strong", staysPrompt, { workTitle: unit.workTitle, partLabel: unit.label, stays, paragraphs: unit.paragraphs.map((p) => p.text) });
    count(result);
    if (!result.ok) {
      failures.push(`${unit.key}: ${result.error}`);
      return [];
    }
    const endings: Ending[] = [];
    for (const item of result.output.ended) {
      const factId = refs.get(item.stay.trim());
      const raw = { subject: "", link: "", object: "", change: "ends", says: "", certainty: "stated", paragraphs: item.paragraphs, quote: item.quote } as ExtractedFact;
      const ending: Ending = {
        id: randomUUID(),
        unit,
        callId: result.callId,
        factId: factId ?? "",
        proposal: { kind: "fact", op: null, claim: "", raw, unitLabel: unit.label, checks: { quote: "not checked", names: null, judge: null } },
        status: "accepted",
        reason: null,
      };
      endings.push(ending);
      if (!factId || endings.some((e) => e !== ending && e.factId === factId)) {
        Object.assign(ending, { status: "rejected", reason: factId ? "names a stay twice" : "names no listed stay" });
        continue;
      }
      const ev = evidenceOf(item, unit);
      if ("error" in ev) {
        ending.proposal.checks.quote = ev.error;
        Object.assign(ending, { status: "rejected", reason: ev.error });
        continue;
      }
      ending.proposal.checks.quote = "found";
      const was = snapshotOf(state, factId);
      ending.proposal.op = { kind: "fact.revise", factId, ...was, until: unit.at, passages: [...new Set([...was.passages, ev.passages[0]])].slice(0, PASSAGES_MAX) };
      ending.proposal.before = was;
      ending.proposal.claim =
        was.link === "lives_at"
          ? `${name(was.subjectId)} no longer lives at ${name(was.objectId)}: they move away or die, or that home was in the past.`
          : `${name(was.subjectId)} is no longer at ${name(was.objectId)}: they leave it, or their visit there is over.`;
      // The judge sees the passage the quote is in, with the paragraph before it.
      (ending as Ending & { passages: string[] }).passages = [...(ev.found > 0 ? [`(context) ${unit.part[ev.found - 1].text}`] : []), unit.part[ev.found].text];
    }
    const judged = endings.filter((e) => e.status === "accepted") as (Ending & { passages: string[] })[];
    for (let b = 0; b * JUDGE_BATCH < judged.length; b++) {
      const batch = judged.slice(b * JUDGE_BATCH, (b + 1) * JUDGE_BATCH);
      const verdicts = await call(`judge:stays:${unit.key}#${b + 1}`, "small", judgePrompt, { workTitle: unit.workTitle, items: batch.map((e) => ({ passages: e.passages, claim: e.proposal.claim })) });
      count(verdicts);
      if (!verdicts.ok) failures.push(`${unit.key} judge ${b + 1}: ${verdicts.error}`);
      batch.forEach((e, i) => {
        const mine = verdicts.ok ? verdicts.output.verdicts.filter((x) => x.item === i + 1) : [];
        const v = mine.length === 1 ? mine[0] : undefined;
        e.proposal.checks.judge = v ? { verdict: v.verdict, reason: v.reason } : null;
        if (v?.verdict === "supports") return;
        // Endings are proposed generously and a wrong one closes a true stay: "no" is left out, "partly" goes to a person.
        Object.assign(e, { status: v?.verdict === "no" ? "rejected" : "flagged", reason: v ? `judged ${v.verdict}: ${v.reason}` : "not judged" });
      });
    }
    log(`  ${unit.label}: ${holding.length} stays, ${endings.filter((e) => e.status === "accepted").length} ended, ${endings.filter((e) => e.status === "flagged").length} doubted`);
    return endings;
  });

  // A stay ended in several parts ends at the first that passed its checks; a doubted ending counts only before it, and
  // only the first of those goes to a person.
  const all = perUnit.flat();
  const byPart = (x: Ending, y: Ending) => at(x.unit.at) - at(y.unit.at);
  for (const factId of new Set(all.filter((e) => e.status !== "rejected").map((e) => e.factId))) {
    const mine = all.filter((e) => e.factId === factId && e.status !== "rejected").sort(byPart);
    const passed = mine.find((e) => e.status === "accepted");
    const doubted = mine.find((e) => e.status === "flagged" && (!passed || byPart(e, passed) < 0));
    for (const e of mine) if (e !== passed && e !== doubted) Object.assign(e, { status: "rejected", reason: "ended in another part" });
  }

  const lines: string[] = [];
  await db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const was = replay(await loadOperations(trx, worldId));
    if (was.seq !== read.seq) throw new Error("the world changed while this run read the book; run it again");
    const reopenedNow = await appendInTransaction(trx, worldId, reopened.map((body) => ({ body, layer: "extracted" as const, actor: STAGE })));
    if (reopenedNow.rejected.length) throw new Error(`refused: ${reopenedNow.rejected.map((r) => r.reason).join("; ")}`);
    for (const r of reopened) lines.push(`opened again: ${name(state.facts[r.factId].subjectId)} ${linkLabel(r.link, state.links)} ${name(state.facts[r.factId].objectId)}, until ${r.until ?? "the end"}`);
    const now = reopenedNow.state;
    // A stay a person or another run changed meanwhile is left as it is now; its ending waits for a person.
    for (const e of all) {
      if (e.status === "accepted" && snapshotToken(now.facts[e.factId] ?? null) !== snapshotToken(e.proposal.before)) Object.assign(e, { status: "flagged", reason: "the stay changed while this run read the book" });
    }
    for (let i = 0; i < all.length; i += 200) {
      await trx
        .insertInto("proposal")
        .values(
          all.slice(i, i + 200).map((e) => ({
            id: e.id,
            run_id: runId,
            world_id: worldId,
            stage: FACTS,
            unit: `stays:${e.unit.key}`,
            model_call_id: e.callId || null,
            payload: JSON.stringify(e.proposal),
            status: e.status,
            reason: e.reason,
          })),
        )
        .execute();
    }
    const applied = all.filter((e) => e.status === "accepted");
    const result = await appendInTransaction(trx, worldId, applied.map((e) => ({ body: e.proposal.op as OperationBody, layer: "extracted" as const, actor: STAGE, proposalId: e.id })));
    if (result.rejected.length) throw new Error(`refused: ${result.rejected.map((r) => r.reason).join("; ")}`);
    for (const e of applied) lines.push(`${e.unit.label}: ${e.proposal.claim}`);
    await projectInTransaction(trx, worldId);
  });

  const n = (s: Ending["status"]) => all.filter((e) => e.status === s).length;
  const report: StaysReport = {
    units: units.length,
    calls,
    reusedCalls,
    failures,
    ended: { accepted: n("accepted"), flagged: n("flagged"), rejected: n("rejected") },
    lines,
    costUsd: Number(cost.toFixed(4)),
    wallSeconds: Math.round((performance.now() - started) / 1000),
  };
  await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
  return { runId, ...report };
}
