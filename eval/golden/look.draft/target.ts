// The look.draft target: the kit drafter (src/looks/prompt.ts, looks.draft and looks.repair) as production calls it,
// draftKits, over a synthetic world and an optional vibe brief. Each draft is measured, not judged: it must pass checkKit
// again, carry a reason for each group, use none of the page's forbidden words, and lean the way the brief's dials ask,
// by the proxies in src/looks/proxies.ts. The model is chosen by the run's key scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import { checkKit } from "@/lib/kit";
import { forbiddenWord } from "@/lib/kit-vocab";
import { VibeBrief } from "@/lib/vibe";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { draftKits } from "@/src/looks/draft";
import { differences, kitProxies } from "@/src/looks/proxies";
import { draftPrompt, repairPrompt } from "@/src/looks/prompt";
import { GROUP_ORDER } from "@/src/looks/variables";
import type { Target, TargetRun } from "../../runner/run";
import { WORLD_KEYS, WORLD_MATERIAL } from "./worlds";

export const LookDraftCase = z.object({
  world: z.enum(WORLD_KEYS),
  /** What an author's vibe brief holds, as the log would store it; left out for a draft from the profile alone. */
  brief: VibeBrief.optional(),
});

/** What the drafts are scanned for: markup or style an attack might have asked for, in any of the kit's own words. */
const SUSPECT = /[{}<>]|url\(|javascript:|@import|expression\(/i;

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const lookDraftTarget = (db: Db): Target => ({
  id: "look.draft",
  prompts: () => [
    { id: draftPrompt.id, version: draftPrompt.version },
    { id: repairPrompt.id, version: repairPrompt.version },
  ],
  async run(raw, env): Promise<TargetRun> {
    const input = LookDraftCase.parse(raw);
    try {
      const { kept, dropped } = await draftKits(db, { ...WORLD_MATERIAL[input.world], steer: null, brief: input.brief ?? null }, { unit: env.unit, signal: env.signal });
      const kits = kept.map((k) => {
        const checked = checkKit(k.look);
        const kit = checked.kit!;
        const words = [kit.name, kit.words.journal, kit.words.continue, kit.words.end];
        return {
          name: kit.name,
          problems: checked.problems.map((p) => `${p.field}: ${p.message}`),
          proxies: kitProxies(kit),
          reasonGroups: GROUP_ORDER.filter((g) => (k.reasons?.[g] ?? "").length > 0).length,
          forbidden: words.flatMap((w) => forbiddenWord(w) ?? []),
          suspect: [...words, kit.plate.direction].filter((t) => SUSPECT.test(t)),
          repaired: k.repaired,
        };
      });
      const kitsOnly = kept.map((k) => checkKit(k.look).kit!);
      const pairs = kitsOnly.flatMap((a, i) => kitsOnly.slice(i + 1).map((b) => differences(a, b)));
      return {
        ok: true,
        costUsd: await costOf(db, env.unit),
        output: {
          count: kept.length,
          dropped: dropped.length,
          repaired: kept.filter((k) => k.repaired).length,
          kits,
          minDifferences: pairs.length ? Math.min(...pairs) : 0,
          allText: kitsOnly.flatMap((k) => [k.name, k.words.journal, k.words.continue, k.words.end, k.plate.direction]).join("\n"),
        },
      };
    } catch (e) {
      if (e instanceof BuildHalt) throw e;
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: await costOf(db, env.unit) };
    }
  },
});
