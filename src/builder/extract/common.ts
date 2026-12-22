// What every extraction stage shares: the book cut into units, stored calls reused, the cast offered, quotes found.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { callStructured, type CallContext, type CallResult, type PromptModule } from "@/src/llm/call";
import { RETENTION_TEXT_REMOVED } from "@/src/privacy/retention";
import { loadColumns } from "@/src/viewer/map";
import type { WorldState } from "@/src/world/reducer";
import { findQuote, splitByWords, type UnitParagraph } from "./check";

export const UNIT_MAX_WORDS = 6000;
/** The most-named characters, offered in every part as well as those named there. */
export const MAJOR_CAST = 10;
export const JUDGE_BATCH = 12;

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
export async function callOrReuse<I, O>(ctx: CallContext, prompt: PromptModule<I, O>, input: I, reuseRunIds: string[]): Promise<CallResult<O> & { reused?: boolean }> {
  return (await storedCall(ctx.db, prompt, input, reuseRunIds)) ?? callStructured(ctx, prompt, input);
}

/**
 * The newest stored successful call from one of the given runs with exactly this request, one made for `unit` first;
 * null when there is none.
 */
export async function storedCall<I, O>(db: Db, prompt: PromptModule<I, O>, input: I, runIds: string[], unit?: string): Promise<(CallResult<O> & { reused: true }) | null> {
  if (!runIds.length) return null;
  const request = { system: prompt.system, prompt: prompt.render(input), schemaName: prompt.schemaName };
  const rows = await db
    .selectFrom("model_call")
    .select(["id", "parsed"])
    .where("run_id", "in", runIds)
    .where("prompt_id", "=", prompt.id)
    .where("prompt_version", "=", prompt.version)
    .where("error", "is", null)
    .where(sql<boolean>`request = ${JSON.stringify(request)}::jsonb`)
    .orderBy(sql`unit is not distinct from ${unit ?? null}`, "desc")
    .orderBy("created_at", "desc")
    .execute();
  for (const row of rows) {
    const parsed = prompt.schema.safeParse(row.parsed);
    if (parsed.success) return { ok: true, output: parsed.data, callId: row.id, costUsd: 0, attemptIds: [], reused: true };
  }
  let scrubbed = db
    .selectFrom("model_call")
    .select("id")
    .where("run_id", "in", runIds)
    .where("prompt_id", "=", prompt.id)
    .where("prompt_version", "=", prompt.version)
    .where("error", "is", null)
    .where(sql<boolean>`request = '{}'::jsonb and raw_output is null and parsed is null`);
  if (unit !== undefined) scrubbed = scrubbed.where("unit", "=", unit);
  if (await scrubbed.executeTakeFirst()) throw new Error(RETENTION_TEXT_REMOVED);
  return null;
}

export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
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

/** Entities of the given kinds named in each paragraph, from the projections, and the most-named characters. */
export async function entityMentions(db: Db, worldId: string, kinds: string[] = ["character"]) {
  const rows = await db
    .selectFrom("entity_mention")
    .innerJoin("entity", (j) => j.onRef("entity.id", "=", "entity_mention.entity_id").onRef("entity.world_id", "=", "entity_mention.world_id"))
    .select(["entity_mention.entity_id", "entity_mention.block_id", "entity_mention.count", "entity.kind"])
    .where("entity_mention.world_id", "=", worldId)
    .where("entity.kind", "in", kinds)
    .where("entity.status", "=", "active")
    .execute();
  const byBlock = new Map<string, Set<string>>();
  const total = new Map<string, number>();
  for (const r of rows) {
    byBlock.set(r.block_id, (byBlock.get(r.block_id) ?? new Set()).add(r.entity_id));
    if (r.kind === "character") total.set(r.entity_id, (total.get(r.entity_id) ?? 0) + r.count);
  }
  const major = [...total].sort((a, b) => b[1] - a[1]).slice(0, MAJOR_CAST).map(([id]) => id);
  return { byBlock, major };
}

/** The cast offered for one unit: entities named in it, most named first, then the major characters. */
export function castFor(unit: Unit, state: WorldState, mentions: Map<string, Set<string>>, major: string[]): string[] {
  const counts = new Map<string, number>();
  for (const p of unit.paragraphs) for (const id of mentions.get(p.blockId) ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  const named = [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return [...new Set([...named, ...major])].filter((id) => state.entities[id]?.status === "active");
}

export const castLine = (ref: string, e: WorldState["entities"][string], withKind = false) => `${ref} | ${withKind ? `${e.kind} | ` : ""}${e.name} | ${e.aliases.join(", ") || "-"} | ${e.description || "-"}`;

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

