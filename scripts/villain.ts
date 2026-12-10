// The villain test (plan/book-engine J4): reads a finished story against its genre pack's antagonist voice probes and says
// whether the culprit or rival stayed convincingly opposed. One paid call on another model family than the one that wrote
// the story (src/quality/cascade.ts; QUALITY_GRADER=provider/model names one), under a dollar cap.
// npm run villain -- --story <id> --max-usd 0.5 [--chapters 12]
// Exits non-zero when a probe was softened, or a softening was claimed without words in the story to show it.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { withBudget } from "@/src/llm/budget";
import { graderChoice, graderConfig } from "@/src/quality/cascade";
import { checkVillain, type VillainInput } from "@/src/quality/villain";
import { genreOf } from "@/src/story/plan";
import { loadStory } from "@/src/story/store";
import { startTelemetry } from "@/src/telemetry";
import { capBudget, requireCap } from "@/eval/runner/run";
import { prefixCost } from "@/eval/runner/targets";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { story: { type: "string" }, "max-usd": { type: "string" }, chapters: { type: "string" } } });
  if (!values.story) throw new Error("--story <id> is required");
  const capUsd = requireCap(values["max-usd"]);
  const stopTelemetry = startTelemetry("edition-of-one-villain");
  const db = createDb();
  try {
    const state = await loadStory(db, values.story);
    const plan = state.plan;
    if (!plan) throw new Error(`story ${values.story} has no plan`);
    const pack = genreOf(plan);
    const roles = new Set(pack.probes.map((p) => p.role));
    const antagonists = plan.cast.flatMap((c) => (c.role && roles.has(c.role) ? [{ role: c.role, name: c.name }] : []));
    const probes = pack.probes.filter((p) => antagonists.some((a) => a.role === p.role));
    if (!probes.length) throw new Error(`the ${pack.id} pack has no probes for anyone cast in this story (${[...roles].join(", ") || "it has none"})`);

    // The chapters along the route the reader took, as the page shows them.
    const branches = ["", ...state.chosen.map((c) => c.action)];
    const limit = values.chapters ? Number(values.chapters) : state.chapter;
    const rows = await db.selectFrom("story_chapter").select(["number", "branch", "paragraphs"]).where("story_id", "=", values.story).where("number", "<=", Math.min(state.chapter, limit)).execute();
    const chapters = Array.from({ length: Math.min(state.chapter, limit) }, (_, i) => rows.find((r) => r.number === i + 1 && r.branch === branches[i]));
    if (chapters.some((c) => !c)) throw new Error("a chapter along the route is not written: the villain test reads finished chapters");
    const story = chapters.map((c, i) => `Chapter ${i + 1}\n\n${(c!.paragraphs as string[]).join("\n\n")}`).join("\n\n");

    const grader = graderConfig(process.env, "strong");
    if (!grader.independent) console.warn(`warning: the grader ${grader.provider}/${grader.model} is of the family that wrote the story`);
    const unit = `villain/${values.story}/${Date.now()}`;
    const input: VillainInput = { genre: pack.label, antagonists, probes, story };
    const result = await withBudget(capBudget(capUsd, () => prefixCost(db, unit)), () => checkVillain({ db, unit, choice: graderChoice("high", grader) }, input));
    if (!result.ok) throw new Error(`the villain test could not be read: ${result.error}`);

    console.log(`${pack.id}: ${antagonists.map((a) => `${a.role} ${a.name}`).join(", ")} · ${grader.provider}/${grader.model} · $${(result.costUsd ?? 0).toFixed(4)}`);
    console.log(`reasoning: ${result.verdict.reasoning}`);
    for (const key of result.held) console.log(`  held      ${key}`);
    for (const s of result.softened) console.log(`  SOFTENED  ${s.key}: "${s.evidence}"`);
    for (const key of result.unclear) console.log(`  UNCLEAR   ${key}: softening claimed, but the words quoted are not in the story`);
    for (const key of result.untested) console.log(`  untested  ${key}: the situation did not arise`);
    console.log(result.outcome.toUpperCase());
    if (result.outcome === "softened" || result.outcome === "unclear") process.exitCode = 1;
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
