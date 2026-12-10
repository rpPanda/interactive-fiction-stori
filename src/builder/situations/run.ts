// Native situations (plan/book-engine/i-world-builder-additions.md, I2): the scenes a book keeps returning to, compiled into
// scene templates a story can play (setting, who is usually there, the shape of the scene, passages that show it), logged as
// `situation.add` operations for the author to review on the Material page. Offline work, run for a world by
// scripts/material.ts; nothing here runs for a reader.
//
// Contract: input one cluster of the world's events that share a place or their people in at least three parts of the book
// (found by code: clusters.ts), with the paragraphs they cite; output whether the cluster is one scene that recurs and, if so,
// its template and two to four quotes. One structured call per cluster by the small model, no tools, no repair; the stage's
// limits (SITUATIONS_LIMITS) are a deadline for the run, a cap on spending reserved before each attempt, and a cap on each
// call's input and output; failure impact: none, a cluster that fails or is refused is left out and a rerun asks again.
// Prompt: derive.situation v1.
//
// Injection exposure: reads the book's text and the world's records (untrusted, wrapped as data in the prompt). Holds no
// tools and writes nothing itself: code builds each operation, looks every quote up word for word in the book (a quote the book
// does not hold gives no citation, and a scene with fewer than two cited paragraphs is refused), keeps only people from the
// cluster's own list, scans every string (checkText, and the reducer scans again) and writes the situation as "proposed". A
// proposal reaches a story or an agent only once the author has approved it on the Material page, and then as data.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { checkText } from "@/src/agents/data";
import { pool } from "@/src/builder/extract/common";
import { loadParagraphs, Book } from "@/src/builder/material/cite";
import { runStage, type StageLimits, type StageOptions } from "@/src/builder/material/stage";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations } from "@/src/world/log";
import { NAME_MAX, SITUATION_PASSAGES_MAX, TEXT_MAX, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { replay } from "@/src/world/reducer";
import { loadColumns } from "@/src/viewer/map";
import { sceneClusters } from "./clusters";
import { situationPrompt, SITUATION_VERSION, type SituationInput } from "./prompt";

export const STAGE = "situations";
export const SITUATIONS_LIMITS: StageLimits = { deadlineMs: 600_000, budgetUsd: 0.5, maxOutputTokens: 3_000, maxInputTokens: 24_000 };
/** The most clusters one run reads, and the most situations a world holds. */
export const CLUSTERS_MAX = 8;
export const SITUATIONS_MAX = 30;
/** Cited paragraphs a scene needs to count as recurring. */
export const CITATIONS_MIN = 2;
const PASSAGE_CHARS = 1_200;

export interface SituationsOptions extends StageOptions {
  /** Read and report without writing. */
  dryRun?: boolean;
}

export async function compileSituations(db: Db, options: SituationsOptions) {
  const { worldId } = options;
  const log = options.log ?? (() => {});
  const state = await currentState(db, worldId);
  const [{ columns }, paragraphs, works] = await Promise.all([
    loadColumns(db, worldId),
    loadParagraphs(db, worldId),
    db.selectFrom("world_source").innerJoin("work", "work.id", "world_source.work_id").select("work.title").where("world_source.world_id", "=", worldId).orderBy("world_source.in_world_order").execute(),
  ]);
  const order = new Map(columns.map((c, i) => [c.address, i]));
  const labels = new Map(columns.map((c) => [c.address, c.label]));
  const book = new Book(paragraphs);
  const text = new Map(paragraphs.map((p) => [p.address, p.text]));
  const clusters = sceneClusters(state, order, CLUSTERS_MAX);
  const name = (id: string) => state.entities[id]?.name ?? "someone";
  log(`${clusters.length} clusters of events that recur`);

  const { runId, report } = await runStage(db, STAGE, options, SITUATIONS_LIMITS, [{ id: situationPrompt.id, version: SITUATION_VERSION }], async (ctx) => {
    const failures: string[] = [];
    const refused: { cluster: string; reason: string }[] = [];
    const notRecurring: string[] = [];
    const unknownPeople: string[] = [];
    /** What the model said it quoted, kept so that a citation can be checked against the book again. */
    const quotes: string[] = [];
    const proposed: OperationBody[] = [];
    await pool(clusters, 3, async (cluster) => {
      const cites = [...new Set(cluster.events.flatMap((e) => e.passages.slice(0, 1)))];
      const cast = new Map(cluster.people.map((id) => [name(id).trim(), id]));
      const input: SituationInput = {
        workTitles: works.map((w) => w.title).join(", "),
        place: cluster.placeId ? name(cluster.placeId) : null,
        people: [...cast.keys()],
        events: cluster.events.map((e) => `${labels.get(e.at) ?? e.at} | ${e.summary} | ${e.who.map(name).join(", ") || "no one named"}`),
        passages: cites.flatMap((a) => (text.has(a) ? [text.get(a)!.slice(0, PASSAGE_CHARS)] : [])),
      };
      const result = await ctx.call(situationPrompt, input, `cluster:${cluster.key}`);
      if (!result.ok) {
        failures.push(`${cluster.key}: ${result.error}`);
        return;
      }
      const o = result.output;
      quotes.push(...o.quotes);
      if (!o.recurs) {
        notRecurring.push(cluster.key);
        return;
      }
      const [title, setting, shape] = [o.name, o.setting, o.shape].map((t) => t.trim());
      const roles = [...new Set(o.roles.map((r) => r.trim().slice(0, NAME_MAX)).filter((r) => /[\p{L}\p{N}]/u.test(r)))].slice(0, 6);
      if (!title || !setting || !shape) return void refused.push({ cluster: cluster.key, reason: "the template is incomplete" });
      const flags = checkText(title, setting, shape, ...roles);
      if (flags.length) return void refused.push({ cluster: cluster.key, reason: `its words read as aimed at a model (${flags.join(", ")})` });
      const cited = book.cite(o.quotes);
      if (cited.addresses.length < CITATIONS_MIN) return void refused.push({ cluster: cluster.key, reason: `fewer than ${CITATIONS_MIN} of its quotes are in the book (${cited.refused.length} are not)` });
      const present = o.present.map((n) => cast.get(n.trim()));
      unknownPeople.push(...o.present.filter((_, i) => !present[i]));
      proposed.push({
        kind: "situation.add",
        situationId: randomUUID(),
        name: title.slice(0, NAME_MAX),
        setting: setting.slice(0, TEXT_MAX),
        present: [...new Set(present.filter((p): p is string => !!p))],
        roles,
        shape: shape.slice(0, TEXT_MAX),
        passages: cited.addresses.slice(0, SITUATION_PASSAGES_MAX),
        status: "proposed",
      });
    });
    if (options.dryRun) return { clusters: clusters.length, proposed: proposed.length, stored: 0, failures, refused, notRecurring, unknownPeople, quotes, bodies: proposed };
    // Written under the world lock against the world as it is then: a scene that cites a paragraph an earlier situation already
    // cites (a hidden one included) is not proposed twice, and a world holds a bounded number.
    const appended = await db.transaction().execute(async (trx) => {
      await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
      const now = replay(await loadOperations(trx, worldId));
      const taken = new Set(Object.values(now.situations ?? {}).flatMap((s) => s.passages));
      const room = SITUATIONS_MAX - Object.keys(now.situations ?? {}).length;
      const bodies = proposed.filter((b) => b.kind === "situation.add" && !b.passages.some((p) => taken.has(p))).slice(0, Math.max(0, room));
      const result = await appendInTransaction(trx, worldId, bodies.map((body) => ({ body, layer: "extracted" as const, actor: STAGE })));
      if (result.applied.length) await projectInTransaction(trx, worldId);
      return result;
    });
    return {
      clusters: clusters.length,
      proposed: proposed.length,
      stored: appended.applied.length,
      failures,
      refused: [...refused, ...appended.rejected.map((r) => ({ cluster: "operation", reason: r.reason }))],
      notRecurring,
      unknownPeople,
      quotes,
      bodies: [] as OperationBody[],
    };
  });
  return { runId, ...report };
}
