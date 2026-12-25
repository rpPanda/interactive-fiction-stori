import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { personalise, protagonistOf } from "@/src/story/pool";
import { StoryPlan } from "@/src/story/plan";
import { appendStoryOperations, createStory } from "@/src/story/store";

/** Gives a pool row what a listed title has: a template story with its first chapter and the offer after it written (`first` replaces the first choice's label or told line). */
export async function writeTemplate(db: Db, planId: string, sentence = "The lamps went out on Brook Street at nine.", first: { label?: string; told?: string } = {}): Promise<string> {
  const row = await db.selectFrom("story_plan_pool").select(["world_id", "plan"]).where("id", "=", planId).executeTakeFirstOrThrow();
  const parsed = StoryPlan.safeParse(row.plan);
  const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
  // A plan that does not say whose story it is cannot be a title, so it gets no template.
  if (!viewpoint) return "";
  const plan = personalise(row.plan, viewpoint.name)!;
  const settings = { protagonist: { name: viewpoint.name, about: viewpoint.about }, tone: "tense", person: "third" as const };
  const storyId = await createStory(db, row.world_id, { kind: "story.start", plan, settings }, "shelf");
  await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify({}), title: "One", paragraphs: JSON.stringify([sentence]), complete: true }).execute();
  const actions = plan.actions.filter((a) => a.after === 1 && !a.requires.reveals.length && !a.requires.flags.length).slice(0, 2);
  await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: 1, choices: actions.map((a, i) => ({ action: a.key, label: a.label, told: a.label, title: `After ${a.key}`, ...(i === 0 ? first : {}) })) }], "director");
  await db.updateTable("story_plan_pool").set({ story_id: storyId }).where("id", "=", planId).execute();
  return storyId;
}

/** A pool row of the plan, listed (with its template written) unless `listed` is false. */
export async function shelvePlan(db: Db, worldId: string, plan: unknown, createdAt = new Date("2026-01-01"), listed = true): Promise<string> {
  const id = randomUUID();
  await db.insertInto("story_plan_pool").values({ id, world_id: worldId, plan: JSON.stringify(plan), created_at: createdAt }).execute();
  if (listed) await writeTemplate(db, id);
  return id;
}
