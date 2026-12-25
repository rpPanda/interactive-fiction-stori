// Facts, events and knowledge from the book: two calls per part propose them, code checks the evidence and the link
// types, a judge reads each passage against its claim, and code merges what passes into one timeline of facts.
import { randomUUID } from "node:crypto";
import type { Fence } from "@/src/builder/job/stages";
import type { Db } from "@/src/db";
import { findQuote, foldForQuote, namedNear } from "@/src/builder/extract/check";
import { callOrReuse, castFor, castLine, entityMentions, JUDGE_BATCH, loadUnits, pool, type Judgement, type Unit } from "@/src/builder/extract/common";
import type { CallResult, PromptModule } from "@/src/llm/call";
import type { Tier } from "@/src/llm/providers";
import { linkLabel } from "@/src/world/describe";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations, type NewOperation } from "@/src/world/log";
import { loadColumns } from "@/src/viewer/map";
import { CORE_LINKS, DESCRIPTION_MAX, ENTITY_KINDS, PARTICIPANTS_MAX, PASSAGES_MAX, QUOTE_MAX, type EventSnapshot, type FactSnapshot, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { apply, linkType, nestedValues, OperationRejected, replay, resolveEntity, resolveForFacts, snapshotToken, type WorldState } from "@/src/world/reducer";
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
  /** For a flagged ending: the fact as it stood, which acceptance requires unchanged. */
  before?: FactSnapshot;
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
  concurrency?: number;
  log?: (message: string) => void;
  fence?: Fence;
}

const linkLine = (name: string, l: { label: string; from: readonly string[]; to: readonly string[]; holds: string }) =>
  `${name} | ${l.label} | ${l.from.join(", ")} -> ${l.to.join(", ")} | ${l.holds}`;

/** The evidence check every item meets: cited paragraphs of this unit, the quote in one of them or next to one. */
export function evidenceOf(item: { paragraphs: number[]; quote: string }, unit: Unit): { passages: string[]; found: number } | { error: string } {
  const cited = [...new Set(item.paragraphs.filter((n) => n >= 1 && n <= unit.paragraphs.length).map((n) => unit.offset + n - 1))];
  if (!cited.length) return { error: "cites no paragraph of this part" };
  const quote = findQuote(item.quote, cited, unit.part);
  if ("error" in quote) return quote;
  return { found: quote.found, passages: [quote.found, ...cited.filter((i) => i !== quote.found)].slice(0, PASSAGES_MAX).map((i) => unit.part[i].address) };
}

/** Positions of paragraphs by address, and of parts in the world's order, for ordering records. */
async function positions(db: Db, worldId: string, addresses: string[]): Promise<Position> {
  const { columns } = await loadColumns(db, worldId);
  const part = new Map(columns.map((c, i) => [c.address, i]));
  const wanted = [...new Set(addresses.filter(Boolean))];
  const blocks = wanted.length ? await db.selectFrom("block").select(["address", "position"]).where("address", "in", wanted).execute() : [];
  const block = new Map(blocks.map((b) => [b.address!, b.position]));
  return (at, passage) => [part.get(at) ?? Number.MAX_SAFE_INTEGER, passage ? (block.get(passage) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER];
}

/** What one part's extraction works from: the world as its calls saw it, who is named where, and how calls are made. */
export interface UnitEnv {
  state: WorldState;
  /** Entities named in each paragraph, by block ID. */
  mentions: Map<string, Set<string>>;
  links: string[];
  /** A new run calls the model or reuses a stored call; a re-merge only finds stored ones. */
  call: <I, O>(unit: string, tier: Tier, prompt: PromptModule<I, O>, input: I) => Promise<CallResult<O> & { reused?: boolean }>;
  count: (r: { ok: boolean; costUsd?: number | null; reused?: boolean }) => void;
  failures: string[];
}

export async function extractFacts(db: Db, options: FactsOptions): Promise<FactsRunReport & { runId: string }> {
  const log = options.log ?? (() => {});
  const started = performance.now();
  const { worldId } = options;
  const units = await loadUnits(db, worldId, options.parts);
  if (!units.length) throw new Error("no parts to extract");
  // A part is extracted once. Extracting it again must become a diff a person reviews (W4), never a second copy.
  const refuseDone = async (q: Db) => {
    const done = await q
      .selectFrom("proposal")
      .select("unit")
      .distinct()
      .where("world_id", "=", worldId)
      .where("stage", "=", STAGE)
      .where("unit", "in", units.map((u) => u.key))
      .execute();
    if (done.length) throw new Error(`already extracted: ${done.map((d) => d.unit).join(", ")}`);
  };
  await refuseDone(db);
  const state = await currentState(db, worldId);
  const { byBlock: mentions, major } = await entityMentions(db, worldId, [...ENTITY_KINDS]);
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
  const env: UnitEnv = {
    state,
    mentions,
    links: linksFor(state),
    call: (unit, tier, prompt, input) => callOrReuse({ db, stage: STAGE, tier, runId, unit }, prompt, input, options.reuseRunIds ?? []),
    count: (r) => {
      if (r.reused) reusedCalls += 1;
      else calls += 1;
      if (r.ok) cost += r.costUsd ?? 0;
    },
    failures: [],
  };
  const perUnit = await pool(units, options.concurrency ?? 6, async (unit) => {
    const candidates = await proposeUnit(unit, castFor(unit, state, mentions, major), env);
    const tally = (s: Status) => candidates.filter((c) => c.status === s).length;
    log(`  ${unit.label}: ${candidates.length} proposed, ${tally("accepted")} accepted, ${tally("flagged")} flagged, ${tally("rejected")} rejected`);
    return candidates;
  });

  const all = perUnit.flat();

  // One transaction under the world lock: another run that finished first is refused, the merge sees the facts the world
  // holds at that moment, and the projections never lag the log.
  const hash = await db.transaction().execute(async (trx) => {
    await options.fence?.(trx);
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    await refuseDone(trx);
    const now = replay(await loadOperations(trx, worldId));
    const { revisions } = mergeFacts(all, now, await positionsFor(trx, worldId, all, now));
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
    const applied = outcome(all);
    const ops: NewOperation[] = [
      ...applied.map((c): NewOperation => ({ body: c.proposal.op!, layer: "extracted", actor: STAGE, proposalId: c.id })),
      ...revisions.map((r): NewOperation => ({ body: r.op, layer: "extracted", actor: STAGE, proposalId: r.proposalId })),
    ];
    const result = await appendInTransaction(trx, worldId, ops);
    // Every fact was checked against the world before the merge used it, so a refusal here is a bug: fail the run whole.
    if (result.rejected.length) throw new Error(`refused after the merge: ${result.rejected.map((r) => r.reason).join("; ")}`);
    return (await projectInTransaction(trx, worldId)).hash;
  });

  const report = factsReport(all, units, {
    calls,
    reusedCalls,
    failures: env.failures,
    costUsd: Number(cost.toFixed(4)),
    wallSeconds: Math.round((performance.now() - started) / 1000),
    stateHash: hash,
  });
  await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
  return { runId, ...report };
}

/** The link types offered to the model: the core ones, then the world's own. */
export const linksFor = (state: WorldState) => [...Object.entries(CORE_LINKS), ...Object.entries(state.links)].map(([name, l]) => linkLine(name, l));

/** Positions for every record the merge orders: the candidates' first passages and the held facts'. */
export const positionsFor = (db: Db, worldId: string, all: Candidate[], state: WorldState) =>
  positions(db, worldId, [...all.flatMap((c) => (c.proposal.op && "passages" in c.proposal.op ? c.proposal.op.passages.slice(0, 1) : [])), ...Object.values(state.facts).map((f) => f.passages[0] ?? "")]);

/** The candidates whose own operation the merge applies as a new record. */
export const outcome = (all: Candidate[]) => all.filter((c) => c.status === "accepted" && c.proposal.op && !c.proposal.mergedInto);

/** One part's candidates: two calls propose, code checks the evidence and the names, and the judge reads each passage. */
export async function proposeUnit(unit: Unit, cast: string[], env: UnitEnv): Promise<Candidate[]> {
  const { state, mentions } = env;
  const nameOf = (id: string) => state.entities[id]?.name ?? "someone";
  const refs = new Map(cast.map((id, i) => [`e${i + 1}`, id]));
  const input = { workTitle: unit.workTitle, partLabel: unit.label, cast: [...refs].map(([ref, id]) => castLine(ref, state.entities[id], true)), paragraphs: unit.paragraphs.map((p) => p.text) };
  const [factsCall, knowledgeCall] = await Promise.all([
    env.call(`facts:${unit.key}`, "strong", factsPrompt, { ...input, links: env.links }),
    env.call(`knowledge:${unit.key}`, "strong", knowledgePrompt, input),
  ]);
  env.count(factsCall);
  env.count(knowledgeCall);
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
  // A name followed by a possessive still names: "Lady Catherine's" folds to "lady catherines".
  const namesIn = (q: string, id: string) => {
    const text = ` ${foldForQuote(q)} `;
    return [state.entities[id].name, ...state.entities[id].aliases].some((n) => {
      const folded = foldForQuote(n.replace(/^(the|a|an) /i, ""));
      return folded && (text.includes(` ${folded} `) || text.includes(` ${folded}s `));
    });
  };
  // Shared tail: the evidence check, then a flag when an entity it names is never named in the part.
  const settle = (
    c: Candidate,
    item: { paragraphs: number[]; quote: string },
    ids: string[],
    build: (passages: string[]) => { op: OperationBody; claim: string },
    /** For a fact: its parties. A quote that names neither gets a note, not a flag: kin and first-person narrators are rarely named. */
    parties: string[] = [],
  ) => {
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
    } else if (parties.length && !parties.some((id) => namesIn(item.quote, id))) {
      c.proposal.checks.names = "the quote names neither party";
    }
    candidates.push(c);
  };
  const quote = (q: string) => q.trim().slice(0, QUOTE_MAX);

  if (!factsCall.ok) env.failures.push(`${unit.key} facts: ${factsCall.error}`);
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
    settle(c, e, [...participants, ...(placeId ? [placeId] : [])], (passages) => ({
      op: { kind: "event.add", eventId: randomUUID(), at: unit.at, summary, participants, placeId, told: e.told, after: null, placed: false, passages, quote: quote(e.quote) },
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
    settle(c, f, [subject, object, ...(says ? [says] : [])], (passages) => ({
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
    }), [subject, object]);
  }
  if (!knowledgeCall.ok) env.failures.push(`${unit.key} knowledge: ${knowledgeCall.error}`);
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
    const verdicts = await env.call(`judge:${unit.key}#${b + 1}`, "small", judgePrompt, { workTitle: unit.workTitle, items });
    env.count(verdicts);
    if (!verdicts.ok) env.failures.push(`${unit.key} judge ${b + 1}: ${verdicts.error}`);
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
  return candidates;
}

/** A run's report from its candidates as they finally stand, with the counts only the run itself knows. */
export function factsReport(
  all: Candidate[],
  units: Unit[],
  run: Pick<FactsRunReport, "calls" | "reusedCalls" | "failures" | "costUsd" | "wallSeconds" | "stateHash">,
): FactsRunReport {
  const applied = new Set(outcome(all));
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
  return {
    units: units.length,
    calls: run.calls,
    reusedCalls: run.reusedCalls,
    failures: run.failures,
    byKind,
    passRate: all.length ? Number((all.filter((c) => c.status === "accepted").length / all.length).toFixed(3)) : 0,
    judge,
    reasons,
    // Per part, pieces together: what was applied as a new record, against the part's words.
    coverage: [...new Set(units.map((u) => u.at))].map((at) => {
      const pieces = units.filter((u) => u.at === at);
      const words = pieces.reduce((n, u) => n + u.paragraphs.reduce((m, p) => m + p.text.split(/\s+/).filter(Boolean).length, 0), 0);
      const mine = all.filter((c) => c.unit.at === at && applied.has(c));
      const facts = mine.filter((c) => c.proposal.op!.kind === "fact.state").length;
      const label = pieces[0].label.replace(/ \(piece \d+ of \d+\)$/, "");
      return { unit: at, label, words, facts, events: mine.filter((c) => c.proposal.op!.kind === "event.add").length, perThousand: Number(((facts * 1000) / Math.max(words, 1)).toFixed(2)) };
    }),
    costUsd: run.costUsd,
    wallSeconds: run.wallSeconds,
    stateHash: run.stateHash,
  };
}

type FactOp = Extract<OperationBody, { kind: "fact.state" }>;
type FactRevise = Extract<OperationBody, { kind: "fact.revise" }>;

/** A fact's own fields, without an operation's kind and ID around them. */
const snapshotOf = (f: FactSnapshot): FactSnapshot => ({
  subjectId: f.subjectId,
  link: f.link,
  objectId: f.objectId,
  at: f.at,
  until: f.until,
  says: f.says,
  certainty: f.certainty,
  status: f.status,
  note: f.note,
  passages: f.passages,
  quote: f.quote,
  ...(f.toldBy ? { toldBy: f.toldBy } : {}),
});

/** Where a record sits in the book, for ordering: its part's place across the world's books, then its first paragraph's. */
export type Position = (at: string, passage: string | undefined) => [number, number];

const before = (a: [number, number], b: [number, number]) => a[0] - b[0] || a[1] - b[1];

/** Someone's whereabouts as an event shows them: who is at which place in which part. */
interface Placing {
  at: string;
  part: number;
  /** After every fact told in the same part. */
  pos: [number, number];
  placeId: string;
  /** The characters who take part, as facts see them. */
  who: Set<string>;
  /** The candidate that found the event; null for an event the world already holds. */
  by: Candidate | null;
  passage: string | undefined;
}

/** The places events put people: events told as happening then, at a place, that the run accepts or the world holds. */
function eventPlacings(input: Candidate[], state: WorldState, part: (at: string) => number): Placing[] {
  const place = (e: EventSnapshot, by: Candidate | null): Placing[] => {
    if (e.told !== "now" || !e.placeId || part(e.at) === Number.MAX_SAFE_INTEGER) return [];
    const who = new Set([...e.participants].map((id) => resolveForFacts(state, id) ?? id).filter((id) => state.entities[id]?.kind === "character"));
    return who.size ? [{ at: e.at, part: part(e.at), pos: [part(e.at), Number.MAX_SAFE_INTEGER], placeId: resolveForFacts(state, e.placeId) ?? e.placeId, who, by, passage: e.passages[0] }] : [];
  };
  return [
    ...Object.values(state.events).flatMap((e) => place(e, null)),
    ...input.flatMap((c) => (c.proposal.op?.kind === "event.add" && c.status === "accepted" ? place(c.proposal.op, c) : [])),
  ].sort((a, b) => a.part - b.part);
}

/**
 * Merges this run's facts with each other and with the facts the world already holds, in book order (part, then the
 * paragraph holding the quote). In place on the candidates; returns revisions of facts the world already holds.
 * - The same fact found again adds its passage to the first, new or held.
 * - On a link that holds one value, a narrated fact ends the subject's other open value at its part (the same part when
 *   someone arrives and then leaves); two from the same paragraph go to a person.
 * - An ending closes the open fact it names and adds its passage; one that names no open fact is refused. A flagged
 *   ending carries, as its operation, the revision a person would accept.
 * - An event that puts someone at a place ends the "is at" stay they have held since an earlier part, unless it is at that
 *   place or one within or around it (`closeStaysAt`); only the "is at" stays, and only ones nothing else has ended.
 * - A claim stays a claim until narration states the same fact, or a second speaker does: then it becomes a fact (the plan's
 *   "narration that confirms a claim makes it a fact"). An unconfirmed claim never ends or contradicts anything.
 * - A claim a party makes about themselves counts as a fact that keeps its speaker as its source (toldBy), when the judge
 *   supports it, its link is not located_at, and no narrated fact contradicts it.
 * A candidate whose own fact the world would refuse is refused before it changes anything else.
 */
export function mergeFacts(input: Candidate[], state: WorldState, position: Position): { revisions: { op: FactRevise; proposalId: string }[] } {
  const symmetric = (link: string) => !!linkType(state, link)?.symmetric;
  // One key per fact, whoever says it: a claim and the narration of the same fact meet here.
  const keyOf = (f: { subjectId: string; link: string; objectId: string }) => {
    const [a, b] = symmetric(f.link) ? [f.subjectId, f.objectId].sort() : [f.subjectId, f.objectId];
    return `${a}|${f.link}|${b}`;
  };
  const ends = (f: { subjectId: string; objectId: string; link: string }) => (symmetric(f.link) ? [f.subjectId, f.objectId] : [f.subjectId]);
  // Places one within the other, by the world's part_of facts and this run's own: a stay in one is not a rival of the other.
  const nested = nestedValues(state, input.flatMap((c) => (c.proposal.op?.kind === "fact.state" && c.status === "accepted" && c.change !== "ends" ? [c.proposal.op] : [])));
  const nests = (a: FactSnapshot, b: FactSnapshot) => nested(a.link, resolveForFacts(state, a.objectId) ?? a.objectId, resolveForFacts(state, b.objectId) ?? b.objectId);
  // Endpoints as facts see them: through merges, and from a persona to whoever wears it.
  const resolved = (f: FactOp | FactSnapshot) => ({ ...f, subjectId: resolveForFacts(state, f.subjectId) ?? f.subjectId, objectId: resolveForFacts(state, f.objectId) ?? f.objectId, says: f.says ? (resolveEntity(state, f.says) ?? f.says) : null });

  /** An open fact or claim: one this run states, or one the world holds whose revision is kept here until the end. */
  interface Open {
    factId: string;
    fact: FactSnapshot;
    candidate: Candidate | null;
    touchedBy: string | null;
    /** Where it was last stated: a rival stated in that same paragraph is a clash, not a change. */
    last: [number, number];
  }
  /** Open claims by fact, every speaker's: a claim is confirmed by the second source, whichever was extracted first. */
  const claims = new Map<string, Open[]>();
  const held = new Map<string, Open>();
  /** Every accepted narrated fact, ended or not: what a new value on a one-value link must not overlap. */
  const intervals: Open[] = [];
  for (const [factId, f] of Object.entries(state.facts)) {
    if (f.status !== "accepted") continue;
    const o: Open = { factId, fact: { ...f }, candidate: null, touchedBy: null, last: position(f.at, f.passages[f.passages.length - 1]) };
    held.set(factId, o);
    if (!f.says) intervals.push(o);
    if (f.until !== null) continue;
    const key = keyOf(resolved(f));
    // A narrated fact outranks a claim of the same fact.
    if (f.says) claims.set(key, [...(claims.get(key) ?? []), o]);
  }
  const part = (at: string) => position(at, undefined)[0];
  const startOf = (o: Open) => position(o.fact.at, o.fact.passages[0]);
  /** The narrated fact with this key that holds at a position, else an open claim of it; null when neither. */
  const holding = (key: string, at: [number, number], speaker: string | null): Open | null =>
    intervals.find((o) => keyOf(resolved(o.fact)) === key && before(startOf(o), at) <= 0 && (o.fact.until === null || part(o.fact.until) > at[0])) ??
    // Else a claim of it not ended by the narration since: preferably another speaker's (a confirmation), earliest first.
    [...(claims.get(key) ?? [])].filter((o) => !endedBetween(key, startOf(o), at)).sort((a, b) => Number(resolved(a.fact).says === speaker) - Number(resolved(b.fact).says === speaker) || before(startOf(a), startOf(b)))[0] ??
    null;
  const touch = (o: Open, by: Candidate | null) => {
    if (!o.candidate && by) o.touchedBy = by.id;
  };
  const close = (o: Open, at: string, by: Candidate | null, passage?: string) => {
    o.fact.until = at;
    if (passage && o.fact.passages.length < PASSAGES_MAX && !o.fact.passages.includes(passage)) o.fact.passages = [...o.fact.passages, passage];
    touch(o, by);
  };
  const pos = (c: Candidate) => {
    const f = c.proposal.op as FactOp;
    return position(f.at, f.passages[0]);
  };
  /**
   * On a one-value link, intervals never overlap. A narrated fact ends each rival that started before it, at its own part;
   * a rival that starts after it (an earlier part extracted later) ends it instead, at the rival's part. A rival stated in
   * the same paragraph is a clash for a person.
   */
  const settleRivals = (fact: FactSnapshot, key: string, c: Candidate): Open | null => {
    if (fact.says || linkType(state, fact.link)?.holds !== "one") return null;
    const mine = ends(resolved(fact));
    const start = position(fact.at, fact.passages[0]);
    // Rivals: values of the same link from the same side whose interval still runs at or after this one's start.
    const rivals = intervals.filter(
      (o) => o.fact !== fact && !o.fact.says && o.fact.link === fact.link && keyOf(resolved(o.fact)) !== key && !nests(o.fact, fact) && ends(resolved(o.fact)).some((x) => mine.includes(x)) && (o.fact.until === null || part(o.fact.until) > start[0] || before(position(o.fact.at, o.fact.passages[0]), start) >= 0),
    );
    const clash = rivals.find((o) => before(o.last, pos(c)) === 0);
    if (clash) return clash;
    // The same fact told again from a later start bounds this one too: two separate stretches, not one stretched back.
    for (const o of intervals) {
      if (o.fact !== fact && !o.fact.says && keyOf(resolved(o.fact)) === key && before(startOf(o), start) > 0 && (fact.until === null || startOf(o)[0] < part(fact.until))) fact.until = o.fact.at;
    }
    for (const o of rivals) {
      const theirs = position(o.fact.at, o.fact.passages[0]);
      if (before(theirs, start) < 0) {
        // It started earlier and still runs here: it ends where this one starts.
        close(o, fact.at, c);
      } else if (fact.until === null || theirs[0] < part(fact.until)) {
        // It starts later: this one ends where it starts.
        fact.until = o.fact.at;
      }
    }
    return null;
  };
  const clashReason = (o: Open) =>
    `contradicts another fact in the same paragraph: ${state.entities[o.fact.subjectId]?.name ?? "?"} ${linkLabel(o.fact.link, state.links)} ${state.entities[o.fact.objectId]?.name ?? "?"}`;
  const candidates = input.filter((c) => c.proposal.kind === "fact" && c.proposal.op && c.status !== "rejected").sort((a, b) => before(pos(a), pos(b)));
  /** Narrated endings of a fact that did not hold where they were told. */
  const unheld: { c: Candidate; key: string; at: string; passages: string[]; pos: [number, number]; doubt: string | null }[] = [];
  /** Whether an undoubted narrated ending of this fact is told between two positions: then two tellings are two stretches. */
  const endedBetween = (key: string, a: [number, number], b: [number, number]) => {
    const [lo, hi] = before(a, b) < 0 ? [a, b] : [b, a];
    return unheld.some((u) => u.key === key && !u.doubt && before(u.pos, lo) > 0 && before(u.pos, hi) < 0);
  };

  // Where events put people. Each runs once every fact told in an earlier part is settled, and before any told later, so a
  // stay told again after it is a stretch of its own.
  const placings = eventPlacings(input, state, part);
  let placed = 0;
  const placeBefore = (limit: [number, number] | null) => {
    for (; placed < placings.length && (!limit || before(placings[placed].pos, limit) < 0); placed++) closeStaysAt(placings[placed]);
  };
  /**
   * An event that puts someone at a place ends the "is at" stay they have held since an earlier part, unless that stay is
   * at the place or one within it or around it (one home told wider or closer). A stay told again in the event's own part,
   * or anything but "is at", is left: a home is not left by going out to dinner.
   */
  const closeStaysAt = (p: Placing) => {
    for (const o of intervals) {
      const f = resolved(o.fact);
      if (o.fact.link !== "located_at" || o.fact.until !== null || !p.who.has(f.subjectId)) continue;
      if (startOf(o)[0] >= p.part || o.last[0] >= p.part || f.objectId === p.placeId || nested(o.fact.link, f.objectId, p.placeId)) continue;
      // A stay the world holds is revised only on the word of an event this run found.
      if (o.candidate || p.by) close(o, p.at, p.by, p.passage);
    }
  };

  for (const c of candidates) {
    placeBefore(pos(c));
    const f = c.proposal.op as FactOp;
    const key = keyOf(resolved(f));
    const earlier = holding(key, pos(c), resolved(f).says);
    if (c.change === "ends") {
      if (f.says) {
        c.status = "rejected";
        c.reason = "only a character says it ended; a claim ends nothing";
        c.proposal.op = null;
        continue;
      }
      // An ending applies only to a narrated fact that holds where the ending is told, so it can shorten one, never extend it.
      if (!earlier || earlier.fact.says) {
        // A party's own account may yet count as told; then this ends it, or, when doubted, goes to a person.
        unheld.push({ c, key, at: f.at, passages: f.passages, pos: pos(c), doubt: c.status === "flagged" ? c.reason : null });
        c.status = "rejected";
        c.reason = "ends a fact that does not hold there";
        c.proposal.op = null;
        continue;
      }
      if (c.status === "flagged") {
        // A person decides; accepting applies exactly this revision, and only while the fact is as it is now.
        const was = snapshotOf(earlier.fact);
        const revised: FactRevise = { kind: "fact.revise", factId: earlier.factId, ...was, until: f.at, passages: [...new Set([...was.passages, ...f.passages])].slice(0, PASSAGES_MAX) };
        c.proposal.op = revised;
        c.proposal.before = was;
        continue;
      }
      close(earlier, f.at, c, f.passages[0]);
      c.proposal.mergedInto = earlier.factId;
      c.proposal.op = null;
      continue;
    }
    if (c.status !== "accepted") continue;
    try {
      apply(state, { id: "check", seq: state.seq + 1, body: f, layer: "extracted", actor: STAGE, proposalId: null });
    } catch (e) {
      if (!(e instanceof OperationRejected)) throw e;
      c.status = "rejected";
      c.reason = `refused by the world: ${e.message}`;
      continue;
    }
    if (earlier) {
      const speaker = resolved(f).says;
      const claimed = resolved(earlier.fact).says;
      // Narration, or a second speaker, confirms a claim: it becomes a fact, and then ends its rivals like one.
      if (claimed && speaker !== claimed) {
        // It holds from the confirmation: the narration, or the later of the two speakers in source order, whichever part
        // was extracted first. Its passage and words come first; the other's passage stays as evidence.
        const byThis = !speaker || before(pos(c), startOf(earlier)) >= 0;
        const lead = byThis ? { at: f.at, passages: f.passages, quote: f.quote } : earlier.fact;
        const other = byThis ? earlier.fact.passages : f.passages;
        const confirmed: FactSnapshot = {
          ...snapshotOf(earlier.fact),
          says: null,
          at: lead.at,
          passages: [...new Set([...lead.passages.slice(0, 1), ...other, ...lead.passages.slice(1)])].slice(0, PASSAGES_MAX),
          quote: lead.quote,
          note: speaker ? "Confirmed by a second speaker." : "Confirmed by the narration.",
        };
        const clash = settleRivals(confirmed, key, c);
        if (clash) {
          c.status = "flagged";
          c.reason = clashReason(clash);
          continue;
        }
        Object.assign(earlier.fact, confirmed);
        claims.set(key, (claims.get(key) ?? []).filter((o) => o !== earlier));
        if (!intervals.includes(earlier)) intervals.push(earlier);
        touch(earlier, c);
        earlier.last = pos(c);
        c.proposal.mergedInto = earlier.factId;
        continue;
      }
      if (claimed && before(pos(c), startOf(earlier)) < 0) {
        // The same speaker said it earlier than the claim on record: the claim dates from the earlier statement, whose
        // passage and words lead, so a later confirmation is measured from it.
        earlier.fact.at = f.at;
        earlier.fact.passages = [...new Set([...f.passages.slice(0, 1), ...earlier.fact.passages])].slice(0, PASSAGES_MAX);
        earlier.fact.quote = f.quote;
      } else if (earlier.fact.passages.length < PASSAGES_MAX) {
        earlier.fact.passages = [...new Set([...earlier.fact.passages, ...f.passages])].slice(0, PASSAGES_MAX);
      }
      touch(earlier, c);
      if (before(pos(c), earlier.last) > 0) earlier.last = pos(c);
      c.proposal.mergedInto = earlier.factId;
      continue;
    }
    const clash = settleRivals(f as unknown as FactSnapshot, key, c);
    if (clash) {
      c.status = "flagged";
      c.reason = clashReason(clash);
      continue;
    }
    // The open fact is the candidate's own operation, so later endings, folds and confirmations change what it applies.
    const added: Open = { factId: f.factId, fact: f as unknown as FactSnapshot, candidate: c, touchedBy: null, last: pos(c) };
    if (f.says) claims.set(key, [...(claims.get(key) ?? []), added]);
    else intervals.push(added);
  }
  placeBefore(null);
  // A character's own account counts as told (the owner's decision of 9 December 2026): a claim whose speaker is one of
  // its two parties, on any link but located_at (whereabouts in an account are often past), that the judge supports and
  // no narrated fact contradicts, becomes a fact. Its speaker stays as its source. In book order, so one account settled
  // as a fact can contradict a later one.
  const toReview: { u: (typeof unheld)[number]; o: Open }[] = [];
  const accounts = [...claims.values()]
    .flat()
    .filter((o) => o.candidate?.status === "accepted")
    .sort((a, b) => before(startOf(a), startOf(b)));
  for (const o of accounts) {
    const r = resolved(o.fact);
    if (o.fact.link === "located_at" || (r.says !== r.subjectId && r.says !== r.objectId) || o.candidate!.proposal.checks.judge?.verdict !== "supports") continue;
    const key = keyOf(r);
    if (linkType(state, o.fact.link)?.holds === "one") {
      // Contradicted: another value from the same side holds where it is told, or starts in the same part.
      const mine = ends(r);
      const start = startOf(o);
      const contradicted = intervals.find(
        (x) =>
          x.fact.link === o.fact.link &&
          keyOf(resolved(x.fact)) !== key &&
          !nests(x.fact, o.fact) &&
          ends(resolved(x.fact)).some((e) => mine.includes(e)) &&
          (startOf(x)[0] === start[0] || (before(startOf(x), start) <= 0 && (x.fact.until === null || part(x.fact.until) > start[0]))),
      );
      if (contradicted) {
        // The narration refutes it: a claim, for a person to look at.
        o.candidate!.status = "flagged";
        o.candidate!.reason = `their own account, but ${clashReason(contradicted).replace(/^contradicts another fact in the same paragraph: /, "the narration says ")}`;
        continue;
      }
    }
    const speaker = o.fact.says!;
    Object.assign(o.fact, { says: null, toldBy: speaker, note: `Told by ${state.entities[r.says!]?.name ?? "a character"}: their own account, not contradicted.`.slice(0, DESCRIPTION_MAX) });
    // Nothing holds where it starts, so only a later value, or a narrated ending, can bound it.
    settleRivals(o.fact, key, o.candidate!);
    const endings = unheld
      .filter((u) => u.key === key && before(u.pos, startOf(o)) > 0 && (o.fact.until === null || u.pos[0] < part(o.fact.until)))
      .sort((a, b) => before(a.pos, b.pos));
    const ending = endings.find((u) => !u.doubt);
    if (ending) {
      close(o, ending.at, ending.c, ending.passages[0]);
      Object.assign(ending.c, { status: "accepted", reason: null });
      ending.c.proposal.mergedInto = o.factId;
      unheld.splice(unheld.indexOf(ending), 1);
    }
    // A doubted ending before it goes to a person, as the revision accepting it would make.
    const doubted = endings.find((u) => u.doubt && (!ending || before(u.pos, ending.pos) < 0));
    if (doubted) {
      unheld.splice(unheld.indexOf(doubted), 1);
      toReview.push({ u: doubted, o });
    }
    claims.set(key, (claims.get(key) ?? []).filter((x) => x !== o));
    intervals.push(o);
  }
  for (const { u, o } of toReview) {
    const was = snapshotOf(o.fact);
    u.c.proposal.op = { kind: "fact.revise", factId: o.factId, ...was, until: u.at, passages: [...new Set([...was.passages, ...u.passages])].slice(0, PASSAGES_MAX) };
    u.c.proposal.before = was;
    Object.assign(u.c, { status: "flagged", reason: u.doubt });
  }
  const revisions = [...held.values()]
    .filter((o) => o.touchedBy && snapshotToken(o.fact) !== snapshotToken(state.facts[o.factId]))
    .map((o) => ({ op: { kind: "fact.revise" as const, factId: o.factId, ...o.fact }, proposalId: o.touchedBy! }));
  return { revisions };
}
