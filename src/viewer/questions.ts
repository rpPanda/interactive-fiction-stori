// The Questions queue: what a check doubted and what the author asked to change, as one list of questions over passages.
// Server code only; the wording and grouping are in question-words.ts.
import type { Db } from "@/src/db";
import type { EditProposal } from "@/src/builder/edit/run";
import { MAJOR_CAST } from "@/src/builder/extract/common";
import { operationOf, REVIEWED_STAGES } from "@/src/builder/extract/review";
import type { FactProposal } from "@/src/builder/facts/run";
import type { RelationshipProposal } from "@/src/builder/relationships/run";
import type { OperationBody } from "@/src/world/operations";
import { inkStep, loadColumns, passageLabel, unitWord } from "./map";
import { passageHref, topLabels } from "./queries";
import { excerptOf, isStrengthOnly, namesMissing, shapesStories, wordQuestion, type Person, type Question, type Verdict } from "./question-words";
import { loadInteractions } from "./relationships";
import { namedIn } from "./review";

export interface QuestionQueue {
  questions: Question[];
  /** The people stories meet most; a question about only them shapes stories. */
  main: string[];
  /** Instructions the author wrote lately that have not become questions: still being read, failed, or nothing to change. */
  requests: { id: string; instruction: string; state: "working" | "failed" | "empty"; detail: string }[];
}

/**
 * The author's words as they said them. A "Not quite" on a line of a page files the line with it, as an instruction;
 * here it reads as what they said, with the line it was about.
 */
export function authorWords(instruction: string): string {
  const note = /^On this page, the line \u201c([\s\S]*?)\u201d reads \u201c[\s\S]*?\u201d; the author says it is not quite right: ([\s\S]*)$/.exec(instruction);
  return note ? `${note[2]} (about \u201c${note[1]}\u201d)` : instruction;
}

const ABOUT: Partial<Record<OperationBody["kind"], string>> = { "fact.state": "A fact", "fact.revise": "An ending", "event.add": "An event", "knowledge.record": "What someone knows" };

/** The entities an asked change is about, whichever field names them. */
function entitiesOf(op: OperationBody | null): string[] {
  if (!op) return [];
  switch (op.kind) {
    case "entity.rename":
    case "entity.alias.add":
    case "entity.alias.remove":
    case "entity.describe":
    case "entity.retire":
    case "entity.restore":
    case "entity.persona":
      return [op.kind === "entity.persona" ? op.personaId : op.entityId];
    case "entity.add":
      return [op.entityId];
    case "entity.merge":
      return [op.intoId, op.fromId];
    case "entity.split":
      return [op.fromId];
    default:
      return namedIn(op);
  }
}

/** Every open question for a world, in the order a person would answer them: asked first, then book order. */
export async function getQuestions(db: Db, worldId: string): Promise<QuestionQueue> {
  const [flagged, pending, entities, labels, { columns }] = await Promise.all([
    db.selectFrom("proposal").select(["id", "stage", "payload", "reason"]).where("world_id", "=", worldId).where("stage", "in", REVIEWED_STAGES).where("status", "=", "flagged").execute(),
    db
      .selectFrom("proposal")
      .innerJoin("builder_run", "builder_run.id", "proposal.run_id")
      .select(["proposal.id", "proposal.payload", "builder_run.params"])
      .where("proposal.world_id", "=", worldId)
      .where("builder_run.stage", "=", "edit")
      .where("proposal.status", "=", "pending")
      .execute(),
    db.selectFrom("entity").select(["id", "name", "kind", "status", "merged_into", "mention_count"]).where("world_id", "=", worldId).execute(),
    topLabels(db, worldId),
    loadColumns(db, worldId),
  ]);
  const unit = unitWord(labels);
  const byId = new Map(entities.map((e) => [e.id, e]));
  const resolve = (id: string) => {
    let e = byId.get(id);
    for (let hops = 0; e?.status === "merged" && e.merged_into && hops < 20; hops++) e = byId.get(e.merged_into);
    return e?.status === "active" ? e : undefined;
  };
  const name = (id: string) => byId.get(id)?.name ?? "someone";
  const person = (e: { id: string; name: string; mention_count: number }): Person => ({ id: e.id, name: e.name, mentions: e.mention_count });
  const main = new Set(
    entities
      .filter((e) => e.status === "active" && e.kind === "character")
      .sort((a, b) => b.mention_count - a.mention_count || a.id.localeCompare(b.id))
      .slice(0, MAJOR_CAST)
      .map((e) => e.id),
  );
  const columnOf = new Map(columns.map((c, i) => [c.address, i]));

  // The paragraph each passage cites, to show the words around its quote.
  const cited = (op: OperationBody | null): string[] => (op && "passages" in op ? op.passages : []);
  const firsts = new Set<string>();
  const doubts = flagged.flatMap((r) => {
    const op = operationOf(r.stage, r.payload);
    if (!op) return [];
    const parties = namedIn(op).map(resolve);
    if (!parties.length || parties.some((p) => !p)) return [];
    const [first, second] = parties as NonNullable<(typeof parties)[number]>[];
    if (op.kind === "relationship.interact" && first.id === second?.id) return [];
    const ending = op.kind === "fact.revise" ? (r.payload as unknown as FactProposal) : null;
    // With the fact's passages full, an ending's may not be kept: then no link rather than the fact's own.
    const passage = (ending ? cited(op).filter((a) => !ending.before?.passages.includes(a)) : cited(op))[0] ?? null;
    if (passage) firsts.add(passage);
    return [{ r, op, parties: parties as NonNullable<(typeof parties)[number]>[], passage, ending }];
  });
  const text = new Map<string, string>(
    firsts.size ? (await db.selectFrom("block").select(["address", "text"]).where("address", "in", [...firsts]).execute()).map((b) => [b.address!, b.text]) : [],
  );

  const place = (at: string | undefined) => (at ? passageLabel(`${at}/p1`, unit, false).replace(/, paragraph \d+$/, "") : "");
  const questions: Question[] = [];

  for (const { r, op, parties, passage, ending } of doubts) {
    const payload = r.payload as unknown as RelationshipProposal | FactProposal;
    const judge = payload.checks.judge;
    const verdict: Verdict | null = judge?.verdict ?? null;
    const matched = parties.filter((p) => (payload.checks.names ?? "").includes(p.name));
    const absent = namesMissing(payload.checks.names) ? (matched.length ? matched : parties).map((p) => p.name) : [];
    const claim = "claim" in payload ? payload.claim : "";
    const wording = wordQuestion({ source: "doubt", op, claim, verdict, why: judge?.reason ?? "", absent, name: (id) => resolve(id)?.name ?? name(id) });
    const quote = ending ? ending.raw.quote : "quote" in op ? op.quote : "";
    const at = "at" in op ? op.at : undefined;
    const people = [...new Map(parties.map((p) => [p.id, person(p)])).values()].sort((a, b) => b.mentions - a.mentions);
    questions.push({
      id: r.id,
      asked: false,
      instruction: null,
      ...wording,
      where: place(at),
      about: op.kind === "relationship.interact" ? `${name(op.fromId)} toward ${name(op.towardId)}` : (ABOUT[op.kind] ?? "A doubt"),
      column: at ? (columnOf.get(at) ?? null) : null,
      quote: excerptOf(passage ? text.get(passage) : undefined, quote),
      passage: passage ? { href: passageHref(passage), label: passageLabel(passage, unit, false) } : null,
      diff: null,
      strengthOnly: isStrengthOnly(op, payload.checks),
      people,
      shape: shapesStories(people, false, main),
    });
  }

  for (const r of pending) {
    const proposal = r.payload as unknown as EditProposal;
    const instruction = authorWords((r.params as { instruction: string }).instruction);
    const op = proposal.body;
    const wording = wordQuestion({
      source: "asked",
      op,
      summary: proposal.summary,
      why: proposal.change?.why ?? "",
      moved: proposal.effects ?? [],
      name,
      kindOf: (id) => byId.get(id)?.kind ?? "",
    });
    const named = entitiesOf(op).flatMap((id) => {
      const e = resolve(id) ?? byId.get(id);
      return e ? [person(e)] : [];
    });
    const people = [...new Map(named.map((p) => [p.id, p])).values()].sort((a, b) => b.mentions - a.mentions);
    const at = op && "at" in op ? op.at : undefined;
    const passage = cited(op)[0] ?? null;
    questions.push({
      id: r.id,
      asked: true,
      instruction,
      ...wording,
      where: place(at),
      about: "You asked",
      column: at ? (columnOf.get(at) ?? null) : null,
      quote: [],
      passage: passage ? { href: passageHref(passage), label: passageLabel(passage, unit, false) } : null,
      diff: proposal.was || proposal.now ? { was: proposal.was, now: proposal.now } : null,
      strengthOnly: false,
      people,
      shape: true,
    });
  }

  // Instructions still being read, or that came to nothing, so a request is never silently missing.
  const runs = await db
    .selectFrom("builder_run")
    .select(["id", "params", "report", "created_at"])
    .where("world_id", "=", worldId)
    .where("stage", "=", "edit")
    .where("created_at", ">", new Date(Date.now() - 3_600_000))
    .orderBy("created_at", "desc")
    .limit(10)
    .execute();
  const requests: QuestionQueue["requests"] = runs.flatMap((run): QuestionQueue["requests"] => {
    const instruction = authorWords((run.params as { instruction: string }).instruction);
    const report = run.report as { status: string; error?: string; notes?: string; proposed?: number } | null;
    const request = (state: "working" | "failed" | "empty", detail = "") => [{ id: run.id, instruction, state, detail }];
    if (!report) return Date.now() - run.created_at.getTime() > 5 * 60_000 ? request("failed", "The server stopped before it finished. Send it again.") : request("working");
    if (report.status === "failed") return request("failed", report.error ?? "It could not be read.");
    return report.proposed ? [] : request("empty", report.notes ?? "");
  });

  const order = (q: Question) => q.column ?? Number.MAX_SAFE_INTEGER;
  questions.sort((a, b) => Number(b.asked) - Number(a.asked) || order(a) - order(b) || (a.passage?.href ?? "").localeCompare(b.passage?.href ?? "") || a.id.localeCompare(b.id));
  return { questions, main: [...main], requests };
}

export interface PairStrip {
  /** One cell per part of the book: how much the two share (an ink step, 0 for none) and whether a question is there. */
  cells: { step: number; question: boolean }[];
  moments: number;
  shared: number;
  asked: number;
}

/** Where two people meet across the book, and which of those parts hold a question about them. */
export async function pairStrip(db: Db, worldId: string, a: string, b: string, questions: Pick<Question, "column">[]): Promise<PairStrip> {
  const { columns, interactions } = await loadInteractions(db, worldId, { entityId: a, otherId: b });
  const counts = new Map<string, number>();
  for (const i of interactions) counts.set(i.columnId, (counts.get(i.columnId) ?? 0) + 1);
  const asked = new Set(questions.flatMap((x) => (x.column === null ? [] : [x.column])));
  const cells = columns.map((c, i) => ({ step: inkStep(counts.get(c.id) ?? 0), question: asked.has(i) }));
  return { cells, moments: interactions.length, shared: cells.filter((c) => c.step).length, asked: cells.filter((c) => c.question).length };
}
