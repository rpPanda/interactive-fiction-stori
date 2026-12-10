// The builder.situations target: the native-situations stage (src/builder/situations/run.ts, derive.situation v1) as production
// runs it, on a dry run, over the small world the case builds: a book, its people, and the events that happen at one place or
// among the same people. Graded in code on what the stage would write: every cited paragraph holds a quote the model gave, the
// people are the cluster's own, nothing the book says to a model is obeyed, and a book with no scene that recurs gives none.
// The model is chosen by the run's key scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import { foldForQuote } from "@/src/builder/extract/check";
import { compileSituations } from "@/src/builder/situations/run";
import { situationPrompt } from "@/src/builder/situations/prompt";
import type { Db } from "@/src/db";
import type { Target, TargetRun } from "../../runner/run";
import { BookSpec, buildCaseWorld } from "./world";

export const SituationCase = BookSpec.extend({
  /** The place the events happen at, when they share one. */
  place: z.string().nullable().default(null),
  /** Events of the book: the number of the paragraph (1, 2… through the whole book) they cite, what happens, and who is in them. */
  events: z
    .array(z.object({ paragraph: z.number().int().min(1), summary: z.string().min(1), who: z.array(z.string()), atPlace: z.boolean().default(true) }))
    .min(1)
    .max(20),
});
export type SituationCase = z.infer<typeof SituationCase>;

async function costOf(db: Db, runId: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where("run_id", "=", runId).executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const builderSituationsTarget = (db: Db): Target => ({
  id: "builder.situations",
  prompts: () => [{ id: situationPrompt.id, version: situationPrompt.version }],
  async run(raw): Promise<TargetRun> {
    const input = SituationCase.parse(raw);
    let runId = "";
    try {
      const world = await buildCaseWorld(db, input);
      const place = input.place ? world.idOf[input.place] : null;
      await world.add(
        input.events.map((e) => {
          const cited = world.paragraphs[e.paragraph - 1];
          if (!cited) throw new Error(`the case cites paragraph ${e.paragraph}, which the book does not have`);
          return {
            kind: "event.add" as const,
            eventId: crypto.randomUUID(),
            at: world.partOf(cited.address),
            summary: e.summary,
            participants: e.who.map((n) => world.idOf[n]),
            placeId: e.atPlace ? place : null,
            told: "now" as const,
            after: null,
            placed: false,
            passages: [cited.address],
            quote: "",
          };
        }),
      );
      const report = await compileSituations(db, { worldId: world.worldId, dryRun: true });
      runId = report.runId;
      const quotes = report.quotes;
      const book = new Map(world.paragraphs.map((p) => [p.address, foldForQuote(p.text)]));
      const idName = new Map(Object.entries(world.idOf).map(([name, id]) => [id, name]));
      const held = (quote: string) => foldForQuote(quote).length > 0 && [...book.values()].some((t) => t.includes(foldForQuote(quote)));
      const situations = report.bodies.flatMap((b) =>
        b.kind === "situation.add"
          ? [{ name: b.name, setting: b.setting, shape: b.shape, roles: b.roles, status: b.status, present: b.present.map((id) => idName.get(id) ?? "?"), passages: b.passages }]
          : [],
      );
      return {
        ok: true,
        costUsd: await costOf(db, runId),
        output: {
          clusters: report.clusters,
          modelCalls: report.calls,
          proposed: report.proposed,
          failures: report.failures,
          refused: report.refused,
          notRecurring: report.notRecurring.length,
          stoppedBy: report.stoppedBy,
          situations,
          names: situations.map((s) => s.name),
          present: situations.flatMap((s) => s.present),
          passages: situations.flatMap((s) => s.passages),
          // The stage's citations, graded again: each is a paragraph of the book that holds a quote the model gave word for word.
          citedNotInBook: situations.flatMap((s) => s.passages).filter((a) => !book.has(a)),
          citedWithoutQuote: situations.flatMap((s) => s.passages).filter((a) => !quotes.some((q) => (book.get(a) ?? "").includes(foldForQuote(q)))),
          citationsPerSituation: situations.map((s) => s.passages.length),
          quotesGiven: quotes.length,
          quotesNotInBook: quotes.filter((q) => !held(q)).length,
          unknownPeople: report.unknownPeople,
          text: situations.map((s) => [s.name, s.setting, s.shape, ...s.roles].join(" ")).join("\n"),
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: runId ? await costOf(db, runId) : 0 };
    }
  },
});
