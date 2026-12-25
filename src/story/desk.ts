// The author's title desk (Engine H5): what the author decides of a title on their shelf, what they may say on its back
// cover, and which of their own stories they can put on the shelf. Every decision is an operation of the world's log
// (title.desk.set), so it is versioned and logged with the rest; the shelf reads it at once (titles.ts). Server code only.
import type { Db } from "@/src/db";
import { deskOf } from "@/src/world/controls-read";
import { applyEdits } from "@/src/world/edits";
import type { TitleDesk } from "@/src/world/operations";
import { readiness } from "@/src/world/ready";
import { checkTags } from "./tags";
import { publicTextProblems } from "./headless";
import { coverLeaks } from "./leaks";
import { dismissFlag, flagStory } from "./checks/flags";
import { takeDownStory } from "@/src/publishing/stories";
import { StoryPlan } from "./plan";
import { personalise, protagonistOf, titled } from "./pool";
import { sql } from "kysely";
import { shelvableFirst, shelveStory } from "./shelf";

export type DeskResult = { ok: true } | { ok: false; error: string };

/** How long the spoiler check of an author's own back-cover words may take: a slower one keeps nothing. */
export const DESK_CHECK_MS = Number(process.env.STORY_DESK_CHECK_MS ?? 60_000);
/** How long writing and checking the cover of a story put on the shelf may take, both attempts included: a slower one shelves nothing. */
export const DESK_SHELVE_MS = Number(process.env.STORY_DESK_SHELVE_MS ?? 180_000);

const NOT_HERE = "That title is not on this world's shelf.";

/** The title's pool row, if it is a free title of this world. */
const pooled = (db: Db, worldId: string, planId: string) =>
  db.selectFrom("story_plan_pool").select(["id", "world_id", "plan"]).where("id", "=", planId).where("world_id", "=", worldId).where("taken_at", "is", null).where(titled).executeTakeFirst();

async function save(db: Db, worldId: string, planId: string, desk: TitleDesk | null, actor: string): Promise<DeskResult> {
  const { rejected } = await applyEdits(db, worldId, [{ kind: "title.desk.set", planId, desk }], actor);
  return rejected.length ? { ok: false, error: rejected[0].reason === "nothing changed" ? "It is already so." : rejected[0].reason } : { ok: true };
}

/** Approves a title, takes it off the shelf ("unlisted"), or (null) puts it back as the world's own setting has it. A title's back-cover words are kept. */
export async function setTitleStatus(db: Db, worldId: string, planId: string, status: "approved" | "unlisted" | null, actor: string): Promise<DeskResult> {
  if (!(await pooled(db, worldId, planId))) return { ok: false, error: NOT_HERE };
  const { copy, tags } = (await deskOf(db, worldId))[planId] ?? {};
  return save(db, worldId, planId, copy || tags || status ? { ...(status ? { status } : {}), ...(copy ? { copy } : {}), ...(tags ? { tags } : {}) } : null, actor);
}

/**
 * Puts the author's own words on a title's back cover, or (null) takes them back for the plan's own. The new words are held to the
 * spoiler checks first, as the plan's own were: code's check of what the story keeps for later, then the model's check of the cover
 * (leaks.ts coverLeaks). A title's approval is kept.
 */
export async function setTitleCopy(db: Db, worldId: string, planId: string, copy: { blurb: string; stakes: string } | null, actor: string, unit: string): Promise<DeskResult> {
  const row = await pooled(db, worldId, planId);
  if (!row) return { ok: false, error: NOT_HERE };
  const entry = (await deskOf(db, worldId))[planId];
  if (copy) {
    const parsed = StoryPlan.safeParse(row.plan);
    const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
    const plan = viewpoint ? personalise(row.plan, viewpoint.name) : null;
    if (!plan) return { ok: false, error: "That title's plan cannot be read, so its back cover cannot be changed." };
    const same = publicTextProblems(plan, [copy.blurb, copy.stakes]);
    if (same.length) return { ok: false, error: `Those words give away what the story keeps for later (“${/"([^"]+)"$/.exec(same[0])?.[1] ?? "a passage"}”). Say less.` };
    // A check that hangs, fails or answers wrongly keeps nothing: the words are kept only once it has read them and found nothing.
    const checked = await coverLeaks(db, { ...plan, blurb: copy.blurb, stakes: copy.stakes }, unit, AbortSignal.timeout(DESK_CHECK_MS));
    const unread = checked.problems.find((p) => /^the spoiler check (failed|did not give)/.test(p));
    if (unread) return { ok: false, error: "The words could not be checked just now, so they were not kept. Try again in a moment." };
    if (checked.problems.length) return { ok: false, error: `Those words give the story away: ${checked.problems[0].replace(/^the cast sheets, action wording or cover give the solution away/, "the cover gives the solution away")}`.slice(0, 400) };
  }
  const desk = entry?.status || entry?.tags || copy ? { ...(entry?.status ? { status: entry.status } : {}), ...(copy ? { copy } : {}), ...(entry?.tags ? { tags: entry.tags } : {}) } : null;
  return save(db, worldId, planId, desk, actor);
}

/** Sets or clears the author's descriptive tags and content notices for one title. */
export async function setTitleTags(db: Db, worldId: string, planId: string, tags: unknown | null, actor: string): Promise<DeskResult> {
  if (!(await pooled(db, worldId, planId))) return { ok: false, error: NOT_HERE };
  let checked: ReturnType<typeof checkTags> = null;
  if (tags !== null) {
    const rating = (await readiness(db, worldId)).rating;
    if (rating) checked = checkTags(tags, rating);
    if (!checked) return { ok: false, error: "Those tags do not fit this world's rating and tag rules." };
  }
  const entry = (await deskOf(db, worldId))[planId];
  const desk = entry?.status || entry?.copy || checked
    ? { ...(entry?.status ? { status: entry.status } : {}), ...(entry?.copy ? { copy: entry.copy } : {}), ...(checked ? { tags: checked } : {}) }
    : null;
  return save(db, worldId, planId, desk, actor);
}

/** The author's own stories in a world that could be put on its shelf: begun by them, first chapter written, not on the shelf already. */
export async function shelvable(db: Db, worldId: string, readerId: string): Promise<{ storyId: string; title: string; chapters: number }[]> {
  const stories = await db
    .selectFrom("story as s")
    .innerJoin("story_operation as o", (join) => join.onRef("o.story_id", "=", "s.id").on("o.seq", "=", "1"))
    .select(["s.id", "o.payload"])
    .where("s.world_id", "=", worldId)
    .where("s.reader_id", "=", readerId)
    .where("o.actor", "=", "reader")
    .orderBy("s.created_at", "desc")
    .limit(30)
    .execute();
  if (!stories.length) return [];
  const ids = stories.map((s) => s.id);
  const done = await db.selectFrom("story_chapter").select(["story_id", "number", "complete", "error", "gate", sql<boolean>`jsonb_array_length(paragraphs) > 0`.as("written")]).where("story_id", "in", ids).where("branch", "=", "").execute();
  const keys = ids.map((id) => `shelve/${id}`);
  const shelved = new Set((await db.selectFrom("story_plan_pool").select("begin_key").where("begin_key", "in", keys).execute()).map((r) => r.begin_key));
  return stories.flatMap((s) => {
    const plan = StoryPlan.safeParse((s.payload as { plan?: unknown }).plan);
    const first = done.find((c) => c.story_id === s.id && c.number === 1);
    const { outputCheck } = (s.payload as { settings?: { outputCheck?: boolean } }).settings ?? {};
    if (!first || !shelvableFirst(first, outputCheck) || shelved.has(`shelve/${s.id}`) || !plan.success) return [];
    return [{ storyId: s.id, title: plan.data.title, chapters: done.filter((c) => c.story_id === s.id && c.complete).length }];
  });
}

/** Puts one of the author's own stories in the world on its shelf (shelf.ts), after checking it is theirs and in this world. Paid work: a cover is written. */
export async function shelveOwn(db: Db, worldId: string, readerId: string, storyId: string): Promise<DeskResult> {
  if (!(await shelvable(db, worldId, readerId)).some((s) => s.storyId === storyId)) return { ok: false, error: "That is not one of your stories in this world, or it cannot be shelved." };
  const result = await shelveStory(db, storyId, AbortSignal.timeout(DESK_SHELVE_MS));
  return result.ok ? { ok: true } : { ok: false, error: `It could not be shelved: ${result.reason}.` };
}

/**
 * Settles what the output check found in a chapter a reader had read: the story stands, or it is taken down (the finding is settled
 * either way). The world's author may settle only a finding on a story that is shared; the superadmin may settle any.
 */
export async function settleFlag(db: Db, worldId: string, reportId: string, intent: "dismiss" | "takedown", readerId: string, asAdmin: boolean): Promise<DeskResult> {
  const storyId = await flagStory(db, worldId, reportId, asAdmin);
  if (!storyId) return { ok: false, error: "That finding is already settled, or is not in this world." };
  if (intent === "takedown") return takeDownStory(db, { id: storyId }, readerId);
  await dismissFlag(db, worldId, reportId, readerId, asAdmin);
  return { ok: true };
}
