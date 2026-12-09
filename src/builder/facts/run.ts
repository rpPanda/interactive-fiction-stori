// Facts, events and knowledge from the book: two calls per part propose them, code checks the evidence and the link
// types, a judge reads each passage against its claim, and code merges what passes into one timeline of facts.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { findQuote, namedNear } from "@/src/builder/extract/check";
import { callOrReuse, castFor, castLine, entityMentions, JUDGE_BATCH, loadUnits, pool, type Judgement, type Unit } from "@/src/builder/extract/common";
import { linkLabel } from "@/src/world/describe";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, type NewOperation } from "@/src/world/log";
import { CORE_LINKS, DESCRIPTION_MAX, ENTITY_KINDS, PARTICIPANTS_MAX, PASSAGES_MAX, QUOTE_MAX, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { linkType, type WorldState } from "@/src/world/reducer";
import { factsPrompt, judgePrompt, knowledgePrompt, type ExtractedEvent, type ExtractedFact, type ExtractedKnowledge } from "./prompt";

export const STAGE = "facts";

type Kind = "fact" | "event" | "knowledge";
type Status = "accepted" | "flagged" | "rejected";

/** What a proposal row holds for this stage: the operation it would apply, and why it stands where it does. */
export interface FactProposal {
  kind: Kind;
  /** The operation as it would be applied; null when the model's output could not become one. */
  op: OperationBody | null;
  /** The claim in words, as the judge read it. */
  claim: string;
  raw: ExtractedEvent | ExtractedFact | ExtractedKnowledge;
  unitLabel: string;
  checks: { quote: string; names: string | null; judge: Judgement | null };
  /** For a fact the merge folded into an earlier one, or one that ended it: that fact's ID. */
  mergedInto?: string;
}

export interface Candidate {
  id: string;
  unit: Unit;
  callId: string;
  proposal: FactProposal;
  status: Status;
  reason: string | null;
  found: number | null;
  /** The extracted fact's change, for the merge. */
  change?: "holds" | "ends";
}

export interface FactsRunReport {
  units: number;
  calls: number;
  reusedCalls: number;
  failures: string[];
  byKind: Record<Kind, { proposed: number; accepted: number; flagged: number; rejected: number; merged: number }>;
  passRate: number;
  judge: Record<Judgement["verdict"] | "unjudged", number>;
  reasons: Record<string, number>;
  /** Facts per 1,000 words in each part: thin parts need a person. */
  coverage: { unit: string; label: string; words: number; facts: number; events: number; perThousand: number }[];
  costUsd: number;
  wallSeconds: number;
  stateHash: string;
}

export interface FactsOptions {
  worldId: string;
  parts?: number[];
  reuseRunIds?: string[];
  force?: boolean;
  concurrency?: number;
  log?: (message: string) => void;
}

const linkLine = (name: string, l: { label: string; from: readonly string[]; to: readonly string[]; holds: string }) =>
  `${name} | ${l.label} | ${l.from.join(", ")} -> ${l.to.join(", ")} | ${l.holds}`;

/** The evidence check every item meets: cited paragraphs of this unit, the quote in one of them or next to one. */
function evidenceOf(item: { paragraphs: number[]; quote: string }, unit: Unit): { passages: string[]; found: number } | { error: string } {
  const cited = [...new Set(item.paragraphs.filter((n) => n >= 1 && n <= unit.paragraphs.length).map((n) => unit.offset + n - 1))];
  if (!cited.length) return { error: "cites no paragraph of this part" };
  const quote = findQuote(item.quote, cited, unit.part);
  if ("error" in quote) return quote;
  return { found: quote.found, passages: [quote.found, ...cited.filter((i) => i !== quote.found)].slice(0, PASSAGES_MAX).map((i) => unit.part[i].address) };
}

export async function extractFacts(db: Db, options: FactsOptions): Promise<FactsRunReport & { runId: string }> {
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
  const { byBlock: mentions, major } = await entityMentions(db, worldId, [...ENTITY_KINDS]);
  const links = [...Object.entries(CORE_LINKS), ...Object.entries(state.links)].map(([name, l]) => linkLine(name, l));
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
        prompts: [factsPrompt.id, factsPrompt.version, knowledgePrompt.id, knowledgePrompt.version, judgePrompt.id, judgePrompt.version],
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
  const nameOf = (id: string) => state.entities[id]?.name ?? "someone";

  const perUnit = await pool(units, options.concurrency ?? 6, async (unit) => {
    const cast = castFor(unit, state, mentions, major);
    const refs = new Map(cast.map((id, i) => [`e${i + 1}`, id]));
    const input = { workTitle: unit.workTitle, partLabel: unit.label, cast: [...refs].map(([ref, id]) => castLine(ref, state.entities[id], true)), paragraphs: unit.paragraphs.map((p) => p.text) };
    const [factsCall, knowledgeCall] = await Promise.all([
      callOrReuse({ db, stage: STAGE, tier: "strong", runId, unit: `facts:${unit.key}` }, factsPrompt, { ...input, links }, options.reuseRunIds ?? []),
      callOrReuse({ db, stage: STAGE, tier: "strong", runId, unit: `knowledge:${unit.key}` }, knowledgePrompt, input, options.reuseRunIds ?? []),
    ]);
    count(factsCall);
    count(knowledgeCall);
    const candidates: Candidate[] = [];
    const ref = (r: string) => refs.get(r.trim());
    const named = (found: number, ids: string[]) => ids.filter((id) => !namedNear(found, id, mentions, unit.part, unit.part.length));
    const make = (kind: Kind, raw: FactProposal["raw"], callId: string): Candidate => ({
      id: randomUUID(),
      unit,
      callId,
      proposal: { kind, op: null, claim: "", raw, unitLabel: unit.label, checks: { quote: "not checked", names: null, judge: null } },
      status: "accepted",
      reason: null,
      found: null,
    });
    const reject = (c: Candidate, reason: string) => {
      c.status = "rejected";
      c.reason = reason;
      candidates.push(c);
    };
    // Shared tail: the evidence check, then a flag when an entity it names is never named in the part.
    const settle = (c: Candidate, item: { paragraphs: number[]; quote: string }, ids: string[], build: (passages: string[]) => { op: OperationBody; claim: string }) => {
      const ev = evidenceOf(item, unit);
      if ("error" in ev) {
        c.proposal.checks.quote = ev.error;
        return reject(c, ev.error);
      }
      c.proposal.checks.quote = "found";
      c.found = ev.found;
      Object.assign(c.proposal, build(ev.passages));
      const absent = named(ev.found, ids);
      if (absent.length) {
        c.proposal.checks.names = `${absent.map(nameOf).join(" and ")} not named in this part`;
        c.status = "flagged";
        c.reason = c.proposal.checks.names;
      }
      candidates.push(c);
    };
    const quote = (q: string) => q.trim().slice(0, QUOTE_MAX);

    if (!factsCall.ok) failures.push(`${unit.key} facts: ${factsCall.error}`);
    for (const e of factsCall.ok ? factsCall.output.events : []) {
      const c = make("event", e, factsCall.callId);
      const participants = [...new Set(e.participants.map(ref).filter((x): x is string => !!x))].slice(0, PARTICIPANTS_MAX);
      if (!participants.length) {
        reject(c, "names no one in the cast");
        continue;
      }
      const place = ref(e.place);
      const placeId = place && state.entities[place].kind === "place" ? place : null;
      const summary = e.summary.trim().slice(0, DESCRIPTION_MAX);
      if (!summary) {
        reject(c, "says nothing happens");
        continue;
      }
      settle(c, e, participants.slice(0, 2), (passages) => ({
        op: { kind: "event.add", eventId: randomUUID(), at: unit.at, summary, participants, placeId, told: e.told, after: null, passages, quote: quote(e.quote) },
        claim: e.told === "recalled" ? `Someone tells of an earlier event: ${summary}` : summary,
      }));
    }
    for (const f of factsCall.ok ? factsCall.output.facts : []) {
      const c = make("fact", f, factsCall.callId);
      c.change = f.change;
      const subject = ref(f.subject);
      const object = ref(f.object);
      const says = f.says.trim() ? ref(f.says) : null;
      const type = linkType(state, f.link.trim());
      if (!subject || !object) {
        reject(c, "names an entity not in the cast");
        continue;
      }
      if (subject === object) {
        reject(c, "links an entity to itself");
        continue;
      }
      if (!type) {
        reject(c, `uses a link that is not declared (${f.link})`);
        continue;
      }
      // The types fit: a place cannot be married.
      const [sk, ok] = [state.entities[subject].kind, state.entities[object].kind];
      if (!type.from.includes(sk as never) || !type.to.includes(ok as never)) {
        reject(c, `the types do not fit: a ${sk} cannot ${type.label} a ${ok}`);
        continue;
      }
      if (says === undefined || (says && state.entities[says].kind !== "character")) {
        reject(c, "gives as speaker someone not a character in the cast");
        continue;
      }
      const words = `${nameOf(subject)} ${linkLabel(f.link.trim(), state.links)} ${nameOf(object)}`;
      settle(c, f, [subject, object], (passages) => ({
        op: {
          kind: "fact.state",
          factId: randomUUID(),
          subjectId: subject,
          link: f.link.trim(),
          objectId: object,
          at: unit.at,
          until: null,
          says,
          certainty: f.certainty,
          status: "accepted",
          note: "",
          passages,
          quote: quote(f.quote),
        },
        claim: `${says ? `${nameOf(says)} says that ` : ""}${f.change === "ends" ? `it stops being true that ${words}` : words}.`,
      }));
    }
    if (!knowledgeCall.ok) failures.push(`${unit.key} knowledge: ${knowledgeCall.error}`);
    for (const k of knowledgeCall.ok ? knowledgeCall.output.knowledge : []) {
      const c = make("knowledge", k, knowledgeCall.callId);
      const who = ref(k.who);
      const other = k.other.trim() ? ref(k.other) : null;
      if (!who || state.entities[who].kind !== "character") {
        reject(c, "names no character in the cast");
        continue;
      }
      if (other === undefined || (other && (other === who || state.entities[other].kind !== "character"))) {
        reject(c, "names as the other someone not another character in the cast");
        continue;
      }
      const what = k.what.trim().slice(0, DESCRIPTION_MAX);
      if (!what) {
        reject(c, "says nothing about what is known");
        continue;
      }
      settle(c, k, [who, ...(other ? [other] : [])], (passages) => ({
        op: { kind: "knowledge.record", knowledgeId: randomUUID(), whoId: who, act: k.act, what, otherId: other, at: unit.at, passages, quote: quote(k.quote), certainty: k.certainty },
        claim: `${nameOf(who)} ${k.act}${other ? ` ${k.act === "reveals" ? "to" : "from"} ${nameOf(other)}` : ""}: ${what}`,
      }));
    }

    // The judge sees each passage, with the paragraph before it, and the claim; never the extractor's notes.
    const judged = candidates.filter((c) => c.proposal.op);
    for (let b = 0; b * JUDGE_BATCH < judged.length; b++) {
      const batch = judged.slice(b * JUDGE_BATCH, (b + 1) * JUDGE_BATCH);
      const items = batch.map((c) => {
        const op = c.proposal.op as { passages: string[] };
        const cited = op.passages.map((a) => unit.part.find((p) => p.address === a)!.text);
        const before = c.found! > 0 ? [`(context) ${unit.part[c.found! - 1].text}`] : [];
        return { passages: [...before, ...cited], claim: c.proposal.claim };
      });
      const verdicts = await callOrReuse({ db, stage: STAGE, tier: "small", runId, unit: `judge:${unit.key}#${b + 1}` }, judgePrompt, { workTitle: unit.workTitle, items }, options.reuseRunIds ?? []);
      count(verdicts);
      if (!verdicts.ok) failures.push(`${unit.key} judge ${b + 1}: ${verdicts.error}`);
      batch.forEach((c, i) => {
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
    return candidates;
  });

  const all = perUnit.flat();
  mergeFacts(all, state);

  // One transaction under the world lock: another run that finished first is refused, and the projections never lag the log.
  const hash = await db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    await refuseDone(trx);
    for (let i = 0; i < all.length; i += 200) {
      await trx
        .insertInto("proposal")
        .values(
          all.slice(i, i + 200).map((c) => ({
            id: c.id,
            run_id: runId,
            world_id: worldId,
            stage: STAGE,
            unit: c.unit.key,
            model_call_id: c.callId || null,
            payload: JSON.stringify(c.proposal),
            status: c.status,
            reason: c.reason,
          })),
        )
        .execute();
    }
    const applied = all.filter((c) => c.status === "accepted" && c.proposal.op && !c.proposal.mergedInto);
    const ops: NewOperation[] = applied.map((c) => ({ body: c.proposal.op!, layer: "extracted", actor: STAGE, proposalId: c.id }));
    const result = await appendInTransaction(trx, worldId, ops);
    for (const { index, reason } of result.rejected) {
      applied[index].status = "rejected";
      applied[index].reason = `refused by the world: ${reason}`;
      await trx.updateTable("proposal").set({ status: "rejected", reason: applied[index].reason }).where("id", "=", applied[index].id).execute();
    }
    return (await projectInTransaction(trx, worldId)).hash;
  });

  const reasons: Record<string, number> = {};
  for (const c of all) {
    if (!c.reason) continue;
    const key = c.reason.replace(/^.* not named in this part/, "an entity not named in this part").replace(/:.*$/, "").replace(/\(.*\)$/, "").trim();
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  const byKind = Object.fromEntries(
    (["fact", "event", "knowledge"] as const).map((k) => {
      const mine = all.filter((c) => c.proposal.kind === k);
      const n = (s: Status) => mine.filter((c) => c.status === s).length;
      return [k, { proposed: mine.length, accepted: n("accepted"), flagged: n("flagged"), rejected: n("rejected"), merged: mine.filter((c) => c.proposal.mergedInto).length }];
    }),
  ) as FactsRunReport["byKind"];
  const judge = { supports: 0, partly: 0, no: 0, unjudged: 0 };
  for (const c of all) if (c.proposal.op) judge[c.proposal.checks.judge?.verdict ?? "unjudged"] += 1;
  const report: FactsRunReport = {
    units: units.length,
    calls,
    reusedCalls,
    failures,
    byKind,
    passRate: all.length ? Number((all.filter((c) => c.status === "accepted").length / all.length).toFixed(3)) : 0,
    judge,
    reasons,
    coverage: units.map((u) => {
      const words = u.paragraphs.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
      const mine = all.filter((c) => c.unit.key === u.key && c.status === "accepted");
      const facts = mine.filter((c) => c.proposal.kind === "fact").length;
      return { unit: u.key, label: u.label, words, facts, events: mine.filter((c) => c.proposal.kind === "event").length, perThousand: Number(((facts * 1000) / Math.max(words, 1)).toFixed(2)) };
    }),
    costUsd: Number(cost.toFixed(4)),
    wallSeconds: Math.round((performance.now() - started) / 1000),
    stateHash: hash,
  };
  await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
  return { runId, ...report };
}

type FactOp = Extract<OperationBody, { kind: "fact.state" }>;

/**
 * Merges accepted facts in book order (part, then the paragraph holding the quote), in place: the same fact found again
 * adds its passage to the first; on a link that holds one value, a narrated fact ends the subject's earlier one at its
 * part, which may be the same part (someone arrives, then leaves), and two from one paragraph go to a person; an "ends"
 * closes the open fact it names. Claims never end or contradict anything: they are only what someone said.
 * Pure apart from the candidates it changes.
 */
export function mergeFacts(input: Candidate[], state: WorldState): void {
  const unitOrder = new Map<Candidate["unit"], number>();
  for (const c of input) if (!unitOrder.has(c.unit)) unitOrder.set(c.unit, unitOrder.size);
  const where = (c: Candidate) => (c.unit.offset ?? 0) + (c.found ?? 0);
  const candidates = [...input].sort((a, b) => unitOrder.get(a.unit)! - unitOrder.get(b.unit)! || where(a) - where(b));
  const open = new Map<string, Candidate>();
  const symmetric = (f: FactOp) => !!linkType(state, f.link)?.symmetric;
  // A symmetric fact is the same either way round.
  const keyOf = (f: FactOp) => {
    const [a, b] = symmetric(f) ? [f.subjectId, f.objectId].sort() : [f.subjectId, f.objectId];
    return `${a}|${f.link}|${b}|${f.says ?? ""}`;
  };
  const ends = (g: FactOp) => (symmetric(g) ? [g.subjectId, g.objectId] : [g.subjectId]);
  for (const c of candidates) {
    if (c.proposal.kind !== "fact" || c.status !== "accepted" || !c.proposal.op) continue;
    const f = c.proposal.op as FactOp;
    const key = keyOf(f);
    const earlier = open.get(key);
    if (c.change === "ends") {
      c.proposal.op = null;
      if (!earlier) {
        c.status = "flagged";
        c.reason = "ends a fact the book has not stated";
        continue;
      }
      const first = earlier.proposal.op as FactOp;
      first.until = f.at;
      c.proposal.mergedInto = first.factId;
      open.delete(key);
      continue;
    }
    if (earlier) {
      const first = earlier.proposal.op as FactOp;
      if (first.passages.length < PASSAGES_MAX) first.passages = [...new Set([...first.passages, ...f.passages])].slice(0, PASSAGES_MAX);
      c.proposal.mergedInto = first.factId;
      continue;
    }
    if (!f.says && linkType(state, f.link)?.holds === "one") {
      // Rivals hold the same one-value link from the same side; for a symmetric link, from either side.
      const mine = ends(f);
      const rivals = [...open.values()].filter((o) => {
        const g = o.proposal.op as FactOp;
        return !g.says && g.link === f.link && keyOf(g) !== keyOf(f) && ends(g).some((x) => mine.includes(x));
      });
      const clash = rivals.find((o) => (o.proposal.op as FactOp).at === f.at && where(o) === where(c));
      if (clash) {
        c.status = "flagged";
        const other = clash.proposal.op as FactOp;
        c.reason = `contradicts another fact in the same paragraph: ${state.entities[other.subjectId]?.name ?? "?"} ${linkLabel(other.link, state.links)} ${state.entities[other.objectId]?.name ?? "?"}`;
        continue;
      }
      for (const o of rivals) {
        (o.proposal.op as FactOp).until = f.at;
        open.delete(keyOf(o.proposal.op as FactOp));
      }
    }
    open.set(key, c);
  }
}
