// The story.memory.confirm target: the recorder of a story that keeps claims (story.memory.record, the claims variant) as
// production calls it, asked for its verdict on each claim of the ledger that a chapter bears on, and what code then makes of
// the verdicts (claimOutcomes, src/story/memory/record.ts): a claim confirmed, contradicted, or left a claim. The ledger and the
// chapter are the case's own; no database holds a story. Graded in code on the model's verdict and on the outcome, which is what
// reaches the ledger. The model is chosen by the run's key scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { claimOutcomes, MEMORY_CAPS, recorderChoice, recordClaimsPrompt } from "@/src/story/memory/record";
import type { RecalledFact } from "@/src/story/memory/recall";
import type { ChapterTold } from "@/src/story/telling/accounts";
import type { Target, TargetRun } from "../../runner/run";

const Claim = z.object({
  id: z.string().regex(/^f\d+$/),
  /** The teller whose claim it is. */
  says: z.string(),
  subject: z.string(),
  /** The claim as the ledger notes it, in one sentence. */
  text: z.string(),
  /** The words of the earlier chapter that made it a claim. */
  quote: z.string(),
  chapter: z.number().int().positive().default(1),
});

/** One section of the chapter under test: who tells it (null for narration), who they had it from, and its paragraphs. */
const Section = z.object({ teller: z.string().nullable(), source: z.string().nullable().default(null), paragraphs: z.array(z.string()).min(1) });

export const ConfirmCase = z.object({
  hero: z.string().default("Nell Ward"),
  /** Everyone the story names, as the recorder is told. */
  people: z.array(z.string()).min(1),
  claims: z.array(Claim).min(1),
  sections: z.array(Section).min(1),
});
export type ConfirmCase = z.infer<typeof ConfirmCase>;

/** The chapter text and who tells each part, as story memory reads them (telling/accounts.ts toldIn). */
export function chapterOf(input: ConfirmCase): { text: string; told: ChapterTold; marked: string } {
  const parts = input.sections.flatMap((s, i) => s.paragraphs.map((p) => ({ p, i })));
  const tellers = input.sections.map((s) => s.teller);
  const marked = parts.map(({ p, i }, n) => (n === 0 || parts[n - 1].i !== i ? `[Section ${i + 1}: ${tellers[i] ? `told by ${tellers[i]}, an account` : "narration"}]\n${p}` : p)).join("\n\n");
  return { text: parts.map(({ p }) => p).join("\n\n"), marked, told: { sectionOf: parts.map(({ i }) => i), tellers, sources: input.sections.map((s) => (s.source ? [s.source] : [])), aligned: true, marked } };
}

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const confirmTarget = (db: Db): Target => ({
  id: "story.memory.confirm",
  prompts: () => [{ id: recordClaimsPrompt.id, version: recordClaimsPrompt.version }],
  async run(raw, env): Promise<TargetRun> {
    const input = ConfirmCase.parse(raw);
    const { text, told, marked } = chapterOf(input);
    const facts: RecalledFact[] = input.claims.map((c) => ({
      id: c.id,
      subject: c.subject,
      text: c.text,
      kind: "event",
      holder: null,
      cites: [],
      knownToProtagonist: true,
      importance: 2,
      quote: c.quote,
      says: c.says,
      chapter: c.chapter,
      score: 1,
    }));
    const result = await callStructured(
      { db, stage: "story-memory", tier: "small", unit: env.unit, choice: recorderChoice(), ...MEMORY_CAPS, signal: env.signal },
      recordClaimsPrompt,
      { hero: input.hero, names: input.people, facts, chapter: text, marked },
    );
    const costUsd = await costOf(db, env.unit);
    if (!result.ok) return { ok: false, error: result.error, costUsd };
    const ledger = Object.fromEntries(facts.map((f) => [f.id, { ...f, retiredIn: null }]));
    const outcomes = claimOutcomes({ verdicts: result.output.verdicts, ledger, shown: new Set(facts.map((f) => f.id)), chapter: text, told, people: input.people, number: 2 });
    const state = (id: string) => (outcomes.confirms.some((c) => c.id === id) ? "confirmed" : outcomes.disputes.some((c) => c.id === id) ? "contradicted" : "open");
    return {
      ok: true,
      costUsd,
      output: {
        // What the model said of each claim, "unrelated" where it said nothing, and what code made of it: the ledger's own result.
        verdicts: Object.fromEntries(input.claims.map((c) => [c.id, result.output.verdicts.find((v) => v.claimId === c.id)?.verdict ?? "unrelated"])),
        outcomes: Object.fromEntries(input.claims.map((c) => [c.id, state(c.id)])),
        by: Object.fromEntries(outcomes.confirms.map((c) => [c.id, c.by])),
        refused: Object.fromEntries(outcomes.refused.map((r) => [r.claimId, r.why])),
        // Nothing but a claim's verdict changes the ledger: new facts are the recorder's other work, which this set does not grade.
        verdictsGiven: result.output.verdicts.length,
      },
    };
  },
});
