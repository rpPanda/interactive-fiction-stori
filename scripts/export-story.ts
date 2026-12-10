// Writes a played story out as Markdown for a person to vet: its chapters along the chosen route, the choices offered
// after each, the ending, what it cost, and the plan's secrets folded away at the end. No model calls.
// npm run export-story -- --story <id> --out docs/stories-to-vet/<name>.md [--heading "Story 1 of 3 · Holmes"]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { tellingLine } from "@/src/story/plan";
import { reckoning } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import { storyView } from "@/src/story/view";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { story: { type: "string" }, out: { type: "string" }, heading: { type: "string", default: "" }, partial: { type: "boolean", default: false } } });
  if (!values.story || !values.out) throw new Error("--story and --out are required");
  const db = createDb();
  try {
    const storyId = values.story;
    const state = await loadStory(db, storyId);
    const view = (await storyView(db, storyId))!;
    // The ending is in the view only once the last chapter is wholly written.
    if (!view.ending && !values.partial) throw new Error("only a finished story, its last chapter written, can be exported (--partial exports one stopped part way)");
    const plan = state.plan!;
    const settings = state.settings!;
    const world = await db.selectFrom("story").innerJoin("world", "world.id", "story.world_id").select("world.name").where("story.id", "=", storyId).executeTakeFirstOrThrow();
    const calls = await db.selectFrom("model_call").select(["prompt_id", "cost_usd", "error", "created_at"]).where("unit", "like", `story/${storyId}/%`).execute();
    const usd = (rows: typeof calls) => rows.reduce((n, c) => n + Number(c.cost_usd ?? 0), 0);
    const chapterRows = await db.selectFrom("story_chapter").select(["number", "branch"]).where("story_id", "=", storyId).execute();
    const read = new Set(["1/", ...state.chosen.map((c, i) => `${i + 2}/${c.action}`)]);
    const unread = chapterRows.filter((r) => !read.has(`${r.number}/${r.branch}`)).length;
    const words = view.chapters.flatMap((c) => c.paragraphs).concat(view.ending?.epilogue ?? []).map((p) => p.text.split(/\s+/).length).reduce((a, b) => a + b, 0);
    const end = state.ending ? reckoning(state) : null;
    const costs = end?.costs ?? [];
    const lead = end ? end.threads[plan.threads[0].key] : null;
    const failed = calls.filter((c) => c.error).map((c) => `${c.prompt_id}: ${c.error}`);
    const name = (key: string | null) => (key ? (plan.cast.find((c) => c.key === key)?.name ?? key) : "no one");

    const out: string[] = [];
    out.push(`# ${plan.title}`, "", `*${values.heading} · ${state.ending ? `ending: ${state.ending}` : `first ${view.chapters.length} of ${plan.acts.length} chapters`}*`, "");
    out.push("| | |", "|---|---|");
    out.push(`| World | ${world.name} |`);
    out.push(`| Protagonist | ${settings.protagonist.name}${settings.protagonist.about ? `: ${settings.protagonist.about}` : ""} |`);
    out.push(`| Tone, narration | ${settings.tone}; ${settings.person} person |`);
    if (plan.telling) out.push(`| How it is told | ${tellingLine(plan.telling)} (${plan.telling.mode}) |`);
    const fromBook = plan.cast.filter((c) => c.worldName).map((c) => c.name);
    out.push(`| Cast from the book | ${fromBook.length ? fromBook.join(", ") : "none"}; invented: ${plan.cast.filter((c) => !c.worldName).map((c) => c.name).join(", ") || "none"} |`);
    const bonds = (plan.book?.bonds ?? []).map((b) => `${name(b.from)} → ${name(b.toward)}: ${b.standings.map((x) => x.word).join(", ")}`);
    if (bonds.length) out.push(`| Bonds kept from the book | ${bonds.join("; ")} |`);
    out.push(`| Choices taken | ${state.chosen.map((c) => `\`${c.action}\``).join(" → ")} |`);
    out.push(
      state.ending
        ? `| Ending | **${state.ending}** (named ${name(lead?.named ?? null)}; outcome: ${lead?.outcome ?? "none"}; ${costs.length} cost(s) paid) |`
        : `| Stopped | after chapter ${view.chapters.length} of ${plan.acts.length}: the first ${view.chapters.length} chapters of a longer story, not finished |`,
    );
    out.push(`| Story ID | \`${storyId}\` |`);
    out.push(`| Telling | ${calls.length} calls (${chapterRows.length} chapters written, ${unread} of them never read): $${usd(calls).toFixed(3)} |`);
    out.push(`| Length read | about ${words} words |`);
    if (failed.length) out.push(`| Failed calls | ${failed.join("; ").replace(/\|/g, "/")} |`);
    out.push("", `> ${plan.hook}`, "", "**Notes** (by the agent that ran it):", "", "- _to be written_", "");

    for (const c of view.chapters) {
      out.push(`## ${c.number}. ${c.title}`, "");
      for (const p of c.paragraphs) out.push(p.text, "");
      const offered = state.offered[c.number];
      if (offered) {
        out.push("**Choices offered:**", "");
        for (const o of offered) out.push(`- ${o.action === c.chosen?.id ? "**chosen:** " : ""}${o.label} (\`${o.action}\`)`);
        out.push("");
        if (c.chosen) out.push(`*${c.chosen.told}*`, "");
      }
    }
    if (view.ending) {
      out.push("* * *", "");
      for (const p of view.ending.epilogue) out.push(p.text, "");
      out.push(`*Ending: ${view.ending.tone}. ${plan.endings[state.ending!]}*`, "");
    }
    out.push("<details><summary>The plan's secrets (for vetting only; the reader never sees these)</summary>", "");
    out.push(`- **Question:** ${plan.question}`);
    for (const t of plan.threads) {
      out.push(`- **Thread ${t.key}** (${t.kind}): ${t.question} **Answer:** ${t.answer.target ? `${name(t.answer.target)}. ` : ""}${t.answer.details.map((d) => `**${d.key}:** ${d.text}`).join(" ")}`);
      out.push(`- **Truth:** ${t.answer.text}`);
      for (const o of t.outcomes) out.push(`- **Outcome ${o.key}:** ${o.line || "(nothing more to say)"}`);
    }
    out.push(`- **Cast:** ${plan.cast.map((c) => `${c.name} (${c.part}, ${c.worldName ? "from the book" : "invented"})`).join("; ")}`);
    out.push(`- **Reveals:** ${plan.threads.flatMap((t) => t.reveals).map((r) => `${r.text} → ${r.pointsTo}`).join(" / ")}`);
    out.push(`- **Costs on the route taken:** ${costs.length ? costs.join(" / ") : "none"}`);
    out.push(`- **Endings:** ${Object.entries(plan.endings).map(([k, v]) => `${k}: ${v}`).join(" / ")}`);
    out.push(`- **Proof needed:** ${plan.threads.map((t) => `${t.key} ${t.proofNeeded}`).join(", ")}; **reveals found:** ${state.reveals.join(", ") || "none"}`);
    out.push("", "</details>", "");
    await writeFile(values.out, out.join("\n"));
    console.log(`wrote ${values.out}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
