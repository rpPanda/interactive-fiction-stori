// What waits for a person under Review: items an extraction stage found but a check doubted. Server code only.
import type { Db } from "@/src/db";
import { operationOf, REVIEWED_STAGES } from "@/src/builder/extract/review";
import type { FactProposal } from "@/src/builder/facts/run";
import { standingWords } from "@/src/world/describe";
import type { OperationBody } from "@/src/world/operations";
import { pairKey } from "./relationships";

export interface FlaggedItem {
  id: string;
  stage: string;
  /** "moment", "fact", "event" or "what someone knows". */
  what: string;
  line: string;
  detail: string;
  quote: string;
  passage: string | null;
  reason: string;
  /** For a moment, its pair, so the pair page can show its own. */
  pair: string | null;
  weight: number;
}

const WHAT: Record<string, string> = { "relationship.interact": "moment", "fact.state": "fact", "fact.revise": "ending", "event.add": "event", "knowledge.record": "what someone knows" };

/** The entities an operation names, in order of importance. */
export function namedIn(op: OperationBody): string[] {
  switch (op.kind) {
    case "relationship.interact":
      return [op.fromId, op.towardId];
    case "fact.state":
    case "fact.revise":
      return [op.subjectId, op.objectId];
    case "event.add":
      return op.participants;
    case "knowledge.record":
      return [op.whoId, ...(op.otherId ? [op.otherId] : [])];
    default:
      return [];
  }
}

/** Flagged items with their entities followed through merges; those about the most-named entities first. */
export async function getFlagged(db: Db, worldId: string, which: "flagged" | "rejected" = "flagged"): Promise<FlaggedItem[]> {
  let q = db
    .selectFrom("proposal")
    .select(["id", "stage", "payload", "reason"])
    .where("world_id", "=", worldId)
    .where("stage", "in", REVIEWED_STAGES)
    .where("status", "=", which);
  // Rejected: only what a person rejected, which they can reopen; what code refused stays in the build report.
  if (which === "rejected") q = q.where("reason", "like", "Rejected by the builder%");
  const rows = await q.execute();
  const entities = await db.selectFrom("entity").select(["id", "name", "status", "merged_into", "mention_count"]).where("world_id", "=", worldId).execute();
  const byId = new Map(entities.map((e) => [e.id, e]));
  const resolve = (id: string) => {
    let e = byId.get(id);
    for (let hops = 0; e?.status === "merged" && e.merged_into && hops < 20; hops++) e = byId.get(e.merged_into);
    return e?.status === "active" ? e : undefined;
  };
  return rows
    .flatMap((r): FlaggedItem[] => {
      const op = operationOf(r.stage, r.payload);
      if (!op) return [];
      const parties = namedIn(op).map(resolve);
      if (!parties.length || parties.some((p) => !p)) return [];
      const [first, second] = parties as NonNullable<(typeof parties)[number]>[];
      // An ending's own words: its quote, and the passage it adds to the fact it ends.
      const ending = op.kind === "fact.revise" ? (r.payload as unknown as FactProposal) : null;
      const all = "passages" in op ? op.passages : [];
      // With the fact's passages full, the ending's may not be kept: then no link rather than the fact's own.
      const passages = ending ? all.filter((a) => !ending.before?.passages.includes(a)) : all;
      const quote = ending ? ending.raw.quote : "quote" in op ? op.quote : "";
      const base = { id: r.id, stage: r.stage, what: WHAT[op.kind] ?? op.kind, quote, passage: passages[0] ?? null, reason: r.reason ?? "" };
      const weight = Math.min(...parties.slice(0, 2).map((p) => p!.mention_count));
      if (op.kind === "relationship.interact") {
        if (first.id === second?.id) return [];
        return [{ ...base, line: `${first.name} \u2192 ${second.name}: ${standingWords(op.standings)}`, detail: op.summary, pair: pairKey(first.id, second.id), weight }];
      }
      return [{ ...base, line: (r.payload as unknown as FactProposal).claim, detail: "", pair: null, weight }];
    })
    .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
}
