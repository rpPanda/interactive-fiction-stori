// Standings for major pairs (plan/book-engine/i-world-builder-additions.md, I5; the held W3 extra in docs/ARCHITECTURE.md): for
// each direction of the pairs among the book's leading characters that the book spends three moments or more on, a small model
// judges where one stands toward the other from the whole run of moments in book order, and the judgement is logged as a
// `standing.set` operation with the moments it cites, for the author to review on the Material page. Offline work, run by
// scripts/material.ts. Casting and the planners read a standing the author approved in place of the latest word of a pair.
//
// Contract: input one direction of one pair: every moment, in book order (a spread of 60 when there are more, the first and last
// among them), each with the words it left on each axis, its summary and its quote; output the words the pair stands at on the
// axes the moments show, an arc in a few sentences and the refs of the moments it rests on. One structured call per direction
// by the small model, no tools, no repair; limits STANDINGS_LIMITS (a deadline, a cap on spending reserved before each attempt,
// a cap on each call's input and output); failure impact: none, the pair is read by its latest word as it always was. Prompt:
// derive.standing v1.
//
// Injection exposure: reads moments (summaries and quotes a model drew from the book: untrusted, wrapped as data in the prompt).
// Holds no tools. Code keeps only words of each axis's ladder on axes the moments show, only refs it offered, scans the arc
// (checkText, and the reducer scans again), never replaces a standing that is already there, and writes it "proposed". A
// standing reaches a planner only once the author has approved it, and then as the words of the ladder alone.
import type { Db } from "@/src/db";
import { checkText } from "@/src/agents/data";
import { pool } from "@/src/builder/extract/common";
import { runStage, type StageLimits, type StageOptions } from "@/src/builder/material/stage";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations } from "@/src/world/log";
import { AXES, STANDING_MOMENTS_MAX, standingKey, STANDINGS, TEXT_MAX, type OperationBody, type Standing } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { replay, resolveEntity } from "@/src/world/reducer";
import { loadInteractions, type InteractionRow } from "@/src/viewer/relationships";
import { standingPrompt, STANDING_VERSION, type StandingInput } from "./prompt";

export const STAGE = "standings";
export const STANDINGS_LIMITS: StageLimits = { deadlineMs: 600_000, budgetUsd: 0.5, maxOutputTokens: 1_500, maxInputTokens: 24_000 };
/** The leading characters whose pairs are major, the moments one direction needs, and the most directions one run judges. */
export const LEADS = 12;
export const MOMENTS_MIN = 3;
export const PAIRS_MAX = 12;
const MOMENTS_SHOWN = 60;
const QUOTE_SHOWN = 160;

export interface Direction {
  fromId: string;
  towardId: string;
  moments: InteractionRow[];
}

/** The directions the run judges: both ends among the leading characters, enough moments between them, the most moments first. */
export function majorDirections(state: Awaited<ReturnType<typeof currentState>>, rows: InteractionRow[], mentions: Map<string, number>, max = PAIRS_MAX): Direction[] {
  const leads = new Set(
    Object.values(state.entities)
      .filter((e) => e.status === "active" && e.kind === "character")
      .sort((a, b) => (mentions.get(b.id) ?? 0) - (mentions.get(a.id) ?? 0) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
      .slice(0, LEADS)
      .map((e) => e.id),
  );
  const byDirection = new Map<string, Direction>();
  for (const row of rows) {
    if (!state.interactions[row.id]) continue;
    const [fromId, towardId] = [resolveEntity(state, row.fromId), resolveEntity(state, row.towardId)];
    if (!fromId || !towardId || fromId === towardId || !leads.has(fromId) || !leads.has(towardId)) continue;
    const key = standingKey(fromId, towardId);
    byDirection.set(key, { fromId, towardId, moments: [...(byDirection.get(key)?.moments ?? []), row] });
  }
  return [...byDirection.values()]
    .filter((d) => d.moments.length >= MOMENTS_MIN)
    .sort((a, b) => b.moments.length - a.moments.length || (standingKey(a.fromId, a.towardId) < standingKey(b.fromId, b.towardId) ? -1 : 1))
    .slice(0, max);
}

const spread = <T>(items: T[], n: number): T[] => (items.length <= n ? items : Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]));

export interface StandingsOptions extends StageOptions {
  dryRun?: boolean;
}

export async function judgeStandings(db: Db, options: StandingsOptions) {
  const { worldId } = options;
  const state = await currentState(db, worldId);
  const [{ columns, interactions }, mentionRows, works] = await Promise.all([
    loadInteractions(db, worldId),
    db.selectFrom("entity").select(["id", "mention_count"]).where("world_id", "=", worldId).execute(),
    db.selectFrom("world_source").innerJoin("work", "work.id", "world_source.work_id").select("work.title").where("world_source.world_id", "=", worldId).orderBy("world_source.in_world_order").execute(),
  ]);
  const labels = new Map(columns.map((c) => [c.address, c.label]));
  const held = new Set(Object.keys(state.standings ?? {}).map((k) => k));
  const directions = majorDirections(state, interactions, new Map(mentionRows.map((r) => [r.id, r.mention_count]))).filter((d) => !held.has(standingKey(d.fromId, d.towardId)));
  const name = (id: string) => state.entities[id].name;

  const { runId, report } = await runStage(db, STAGE, options, STANDINGS_LIMITS, [{ id: standingPrompt.id, version: STANDING_VERSION }], async (ctx) => {
    const failures: string[] = [];
    const refused: { pair: string; reason: string }[] = [];
    const proposed: OperationBody[] = [];
    await pool(directions, 3, async (d) => {
      const pair = `${name(d.fromId)} → ${name(d.towardId)}`;
      const shown = spread(d.moments, MOMENTS_SHOWN);
      const refs = new Map(shown.map((m, i) => [`m${i + 1}`, m]));
      const input: StandingInput = {
        workTitles: works.map((w) => w.title).join(", "),
        from: name(d.fromId),
        toward: name(d.towardId),
        moments: [...refs].map(([ref, m]) => `${ref} | ${labels.get(m.at) ?? m.at} | ${m.standings.map((s) => `${s.axis}: ${s.word}`).join(", ")} | ${m.summary}${m.quote ? ` | "${m.quote.slice(0, QUOTE_SHOWN)}"` : ""}`),
      };
      const result = await ctx.call(standingPrompt, input, `pair:${standingKey(d.fromId, d.towardId)}`);
      if (!result.ok) return void failures.push(`${pair}: ${result.error}`);
      const o = result.output;
      const shownAxes = new Set(d.moments.flatMap((m) => m.standings.map((s) => s.axis)));
      const seen = new Set<string>();
      const standings = o.standings.flatMap((s): Standing[] => {
        const ladder: readonly string[] = STANDINGS[s.axis];
        const word = s.word.trim().toLowerCase();
        if (!ladder.includes(word) || !shownAxes.has(s.axis) || seen.has(s.axis)) return [];
        seen.add(s.axis);
        return [{ axis: s.axis, word } as Standing];
      });
      standings.sort((a, b) => AXES.indexOf(a.axis) - AXES.indexOf(b.axis));
      const moments = [...new Set(o.moments.flatMap((r) => refs.get(r.trim())?.id ?? []))].slice(0, STANDING_MOMENTS_MAX);
      const arc = o.arc.trim().slice(0, TEXT_MAX);
      if (!standings.length) return void refused.push({ pair, reason: "no word of the ladders on an axis the moments show" });
      if (!arc) return void refused.push({ pair, reason: "no arc" });
      if (!moments.length) return void refused.push({ pair, reason: "it cites none of the moments it was shown" });
      const flags = checkText(arc);
      if (flags.length) return void refused.push({ pair, reason: `its words read as aimed at a model (${flags.join(", ")})` });
      proposed.push({ kind: "standing.set", fromId: d.fromId, towardId: d.towardId, standings, arc, moments, status: "proposed" });
    });
    const summary = { directions: directions.length, proposed: proposed.length, failures, refused };
    if (options.dryRun) return { ...summary, stored: 0, bodies: proposed };
    // Written under the world lock: a standing that appeared meanwhile (one an author has already decided on) is never replaced.
    const appended = await db.transaction().execute(async (trx) => {
      await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
      const now = replay(await loadOperations(trx, worldId));
      const bodies = proposed.filter((b) => b.kind === "standing.set" && !now.standings?.[standingKey(b.fromId, b.towardId)]);
      const result = await appendInTransaction(trx, worldId, bodies.map((body) => ({ body, layer: "extracted" as const, actor: STAGE })));
      if (result.applied.length) await projectInTransaction(trx, worldId);
      return result;
    });
    return { ...summary, refused: [...refused, ...appended.rejected.map((r) => ({ pair: "operation", reason: r.reason }))], stored: appended.applied.length, bodies: [] as OperationBody[] };
  });
  return { runId, ...report };
}
