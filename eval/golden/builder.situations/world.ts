// The small books and worlds the builder.* sets read: each case writes its own, from the case's input, over a fresh database
// row per run. Synthetic, no real book text. A case names a book (chapters of paragraphs) and the people, places and things in
// it; the target adds the records its stage reads.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { createEvalWorld, markEvalWork } from "@/eval/runner/clean";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";

export const PersonSpec = z.object({ name: z.string().min(1), aliases: z.array(z.string()).default([]), kind: z.enum(["character", "place", "item"]).default("character") });
export type PersonSpec = z.infer<typeof PersonSpec>;

export const BookSpec = z.object({
  title: z.string().min(1),
  /** Chapters, each a list of paragraphs. */
  chapters: z.array(z.array(z.string().min(1)).min(1)).min(1).max(10),
  people: z.array(PersonSpec).min(1).max(30),
});
export type BookSpec = z.infer<typeof BookSpec>;

export interface CaseWorld {
  worldId: string;
  /** Every paragraph of the book in order, by address. */
  paragraphs: { address: string; text: string }[];
  /** Entity IDs by name. */
  idOf: Record<string, string>;
  /** The part of the book (chapter) a paragraph is in. */
  partOf: (address: string) => string;
}

const actor = "author:eval";

/** A book and a world on it with the cast of the spec added; the records come from the caller, through `add`. */
export async function buildCaseWorld(db: Db, spec: BookSpec): Promise<CaseWorld & { add: (bodies: OperationBody[]) => Promise<void> }> {
  const raw = `# ${spec.title}\n\n${spec.chapters.map((paragraphs, i) => `## Chapter ${i + 1}\n\n${paragraphs.join("\n\n")}`).join("\n\n")}\n`;
  const slug = `eval-${randomUUID().slice(0, 8)}`;
  const { workId } = await ingestBook(db, { raw, format: "markdown", rightsBasis: "public_domain_us", title: spec.title, slug });
  // The world and the book are this run's own, marked as its: removed when it ends (clean.ts).
  await markEvalWork(db, workId, { own: true });
  const worldId = await createEvalWorld(db, `${spec.title} (eval)`);
  await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  const rows = await db.selectFrom("block").select(["address", "text"]).where("work_id", "=", workId).where("kind", "=", "paragraph").orderBy("position").execute();
  const paragraphs = rows.flatMap((r) => (r.address ? [{ address: r.address, text: r.text }] : []));
  const idOf = Object.fromEntries(spec.people.map((p) => [p.name, randomUUID()]));
  const add = async (bodies: OperationBody[]) => {
    const result = await applyEdits(db, worldId, bodies, actor);
    if (result.rejected.length) throw new Error(`the case's records were refused: ${result.rejected.map((r) => r.reason).join("; ")}`);
  };
  await add(spec.people.map((p) => ({ kind: "entity.add", entityId: idOf[p.name], entityKind: p.kind, name: p.name, description: "", aliases: p.aliases, sourceDivisions: [] })));
  return { worldId, paragraphs, idOf, partOf: (address) => address.split("/").slice(0, 2).join("/"), add };
}

/** What the calls named under a prefix have cost: the rows themselves, kept after the run's world is gone, so this is what an audit of the run finds too. */
export async function costUnder(db: Db, prefix: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${prefix.length}) = ${prefix}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}
