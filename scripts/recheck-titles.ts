// Re-checks every title on the shelf against the public-text rule (src/story/headless.ts publicTextProblems) and says
// whether it would be listed. Reads only; no model is called.
// npm run recheck-titles
import { createDb } from "@/src/db";
import { publicTextProblems } from "@/src/story/headless";
import { tellingLine, StoryPlan } from "@/src/story/plan";
import { openable, personalise, protagonistOf } from "@/src/story/pool";
import { listing } from "@/src/story/titles";
import { firstSentence } from "@/src/story/view";

async function main() {
  const db = createDb();
  try {
    const rows = await db.selectFrom("story_plan_pool").select(["id", "world_id", "plan", "created_at", "story_id", "begin_key"]).where(openable).orderBy("created_at").execute();
    for (const row of rows) {
      const parsed = StoryPlan.safeParse(row.plan);
      const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
      const plan = viewpoint && personalise(row.plan, viewpoint.name);
      if (!plan?.telling) continue;
      const first = row.story_id
        ? (await db.selectFrom("story_chapter").select("paragraphs").where("story_id", "=", row.story_id).where("number", "=", 1).where("branch", "=", "").where("complete", "=", true).executeTakeFirst())?.paragraphs
        : null;
      const sentence = first ? firstSentence((first as string[])[0]).trim() : null;
      const problems = publicTextProblems(plan, [plan.title, plan.hook, plan.question, plan.stakes, plan.blurb, tellingLine(plan.telling), sentence]);
      const listed = await listing(db, row);
      const status = "title" in listed ? "listed" : `not listed (${listed.not})`;
      console.log(`${row.id.slice(0, 8)} ${plan.title}: ${status}${problems.length ? `; FAILS the public-text check: ${problems.join(" | ")}` : "; passes the public-text check"}`);
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
