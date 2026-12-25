// Putting a story that was already made on the shelf as a title. A title is a free plan row (titles.ts); the story it
// was made from stays the reader's, and the title never shows its id or any chapter after the first. What a title
// keeps from it is a template story, made by "shelf": the plan, the settings and a copy of the first chapter and the
// offer after it, so the title opens at once (the template is never listed or read by a reader).
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { writeCover } from "./cover";
import { sql } from "kysely";
import { validatePlan } from "./headless";
import { planningProblems } from "./planner";
import type { StoryPlan } from "./plan";
import type { ShelfSlot } from "./genres";
import { inSlot, openable, personalise, planFitsPublication, protagonistOf, publicationCheck, titled } from "./pool";
import { allowedCanons, defaultCanon } from "@/src/world/controls";
import { controlsAt } from "@/src/world/controls-read";
import { DEFAULT_TONE } from "./terms";
import { StoryClosed } from "./state";
import { StoryPlan as PlanSchema } from "./plan";
import { appendIn, createStoryIn, loadStory, loadStoryOperations } from "./store";
import { prepare } from "./play";
import { writeChapter } from "./telling/write";

export type Shelved = { ok: true; planId: string; fresh: boolean } | { ok: false; reason: string };

/** The begin key a shelved story's title row carries, which makes shelving it again change nothing. */
const shelvedKey = (storyId: string) => `shelve/${storyId}`;

/**
 * Whether a story's first chapter can be shelved: whole, unfailed and not empty, and released by the output check. A story begun
 * without the check keeps the chapter it has, which may have no gate.
 */
export function shelvableFirst(first: { complete: boolean; error: string | null; written: boolean; gate: string | null }, outputCheck?: boolean): boolean {
  if (!first.complete || first.error !== null || !first.written) return false;
  return outputCheck ? first.gate === "released" : first.gate === null || first.gate === "released";
}

/**
 * Makes a title of a finished novel-rules story: its plan with telling close on its protagonist, a blurb and stakes
 * written from what a reader may see (cover.ts), and its first chapter copied for the title to open on. The title's
 * default tone is the story's own. Refuses a story begun under the old rules, one whose first chapter is not written (or, begun
 * with the output check, not released by it), and one whose cover fails the spoiler check twice. Idempotent per story.
 */
export async function shelveStory(db: Db, storyId: string, signal?: AbortSignal): Promise<Shelved> {
  const key = shelvedKey(storyId);
  const earlier = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", key).executeTakeFirst();
  if (earlier) return { ok: true, planId: earlier.id, fresh: false };

  const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", storyId).executeTakeFirst();
  if (!story) return { ok: false, reason: "there is no such story" };
  const state = await loadStory(db, storyId).catch((e: unknown) => {
    if (e instanceof StoryClosed) return null;
    throw e;
  });
  if (!state?.plan || !state.settings) return { ok: false, reason: "the story was begun under the old rules" };
  const { settings } = state;
  // A story begun with the output check has its first chapter released by that check (write.ts) before it may be shelved; an older
  // story's first chapter has no gate, or one the check released.
  const first = await db.selectFrom("story_chapter").select(["brief", "title", "paragraphs", "gate", "complete", "error", sql<boolean>`jsonb_array_length(paragraphs) > 0`.as("written")]).where("story_id", "=", storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirst();
  if (!first || !shelvableFirst(first, settings.outputCheck)) return { ok: false, reason: "its first chapter is not written, or has not passed its output check" };

  const hero = settings.protagonist;
  const told: StoryPlan = {
    ...state.plan,
    telling: state.plan.telling ?? { mode: "close", viewpoints: [{ name: hero.name, about: hero.about || "the one the story follows" }], person: settings.person },
  };
  const problems = [...validatePlan(told, settings), ...planningProblems(told, settings, { requireSpecificStakes: false })];
  if (problems.length) return { ok: false, reason: `its plan no longer passes the checks: ${problems[0]}` };

  let plan = told;
  if (!told.blurb || !told.stakes) {
    const cover = await writeCover(db, told, `shelve/${storyId}`, signal);
    if (!cover.ok) return { ok: false, reason: `its cover was refused twice by the spoiler check: ${cover.problems[0]}` };
    plan = { ...told, blurb: cover.blurb, stakes: cover.stakes };
  }

  const offer = (await loadStoryOperations(db, storyId)).find((op) => op.body.kind === "choice.offer" && op.body.after === 1)?.body;
  const planId = randomUUID();
  const placed = await db.transaction().execute(async (trx) => {
    // Two shelvings at once: the key is unique, so one of them stands.
    const claimed = await trx.insertInto("story_plan_pool").values({ id: planId, world_id: story.world_id, plan: JSON.stringify(plan), begin_key: key, world_seq: story.world_seq }).onConflict((oc) => oc.column("begin_key").doNothing()).returning("id").executeTakeFirst();
    if (!claimed) return false;
    const templateId = await createStoryIn(trx, story.world_id, { kind: "story.start", plan, settings }, "shelf", story.world_seq);
    await trx.insertInto("story_chapter").values({ story_id: templateId, number: 1, branch: "", brief: JSON.stringify(first.brief), title: first.title, paragraphs: JSON.stringify(first.paragraphs), complete: true, gate: first.gate }).execute();
    if (offer) await appendIn(trx, templateId, [offer], "director");
    await trx.updateTable("story_plan_pool").set({ story_id: templateId }).where("id", "=", planId).execute();
    return templateId;
  });
  if (!placed) {
    const raced = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", key).executeTakeFirstOrThrow();
    return { ok: true, planId: raced.id, fresh: false };
  }
  // Plans the chapters behind the offer from the offer's own titles; no model is called.
  if (offer) await prepare(db, placed, { models: false });
  return { ok: true, planId, fresh: true };
}

/** Titles on a world's shelf (in one slot, when given) whose first chapter or the offer after it is not written, and whose chapter has not already failed (a failure waits for a person). */
export async function titlesAwaitingFirstChapter(db: Db, worldId: string, slot?: ShelfSlot): Promise<string[]> {
  const all = await db
    .selectFrom("story_plan_pool as p")
    .leftJoin("story_chapter as c", (join) => join.onRef("c.story_id", "=", "p.story_id").on("c.number", "=", 1).on("c.branch", "=", ""))
    .select(["p.id", "p.story_id", "p.world_seq", "c.complete", "c.error"])
    .where("p.world_id", "=", worldId)
    .where("p.taken_at", "is", null)
    .where(titled)
    .$if(Boolean(slot), (q) => q.where(inSlot(slot!)))
    .orderBy("p.created_at")
    .orderBy("p.id")
    .execute();
  // A title planned against another version than the one new stories read gets no chapter written, even before it is retired.
  const fits = publicationCheck(db);
  const rows = (await Promise.all(all.map(async (r) => ((await fits(worldId, r.world_seq)) ? [r] : [])))).flat();
  const ids = rows.flatMap((r) => (r.story_id ? [r.story_id] : []));
  const ops = ids.length ? await db.selectFrom("story_operation").select(["story_id", "payload"]).where("kind", "=", "choice.offer").where("story_id", "in", ids).execute() : [];
  const offered = new Set(ops.filter((o) => (o.payload as { after?: number }).after === 1).map((o) => o.story_id));
  return rows.filter((r) => !r.error && !(r.complete && r.story_id && offered.has(r.story_id))).map((r) => r.id);
}

/** The title's template story, made on first need (with the viewpoint's name in place of the placeholder), at the default tone. */
async function templateStory(db: Db, planId: string): Promise<string | null> {
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${`edition-of-one:template:${planId}`}))`.execute(trx);
    const row = await trx.selectFrom("story_plan_pool").select(["world_id", "world_seq", "plan", "story_id"]).where("id", "=", planId).where(openable).executeTakeFirst();
    if (!row) return null;
    if (row.story_id) return row.story_id;
    const parsed = PlanSchema.safeParse(row.plan);
    const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
    const plan = viewpoint && personalise(row.plan, viewpoint.name);
    if (!plan || !viewpoint) return null;
    // The title's default terms are the author's, where they set any (Engine H4).
    const controls = await controlsAt(trx, row.world_id, row.world_seq);
    const own = plan.canon === "after" ? "after" : defaultCanon(controls);
    const settings = { protagonist: { name: viewpoint.name, about: viewpoint.about }, tone: controls.tone ?? DEFAULT_TONE, person: plan.telling?.person ?? ("third" as const), ...(own && allowedCanons(controls).includes(own) ? { canon: own } : {}), ...(plan.castPolicy ? { cast: plan.castPolicy } : {}), ...(plan.seat ? { seat: plan.seat } : {}), outputCheck: true as const };
    const storyId = await createStoryIn(trx, row.world_id, { kind: "story.start", plan, settings }, "shelf", row.world_seq);
    await trx.updateTable("story_plan_pool").set({ story_id: storyId }).where("id", "=", planId).execute();
    return storyId;
  });
}

/**
 * Writes a title's first chapter and the offer after it, once, on the title's default terms. Paid work: the caller
 * holds a budget reservation (service.ts). A chapter that fails keeps its error and is left alone until a person looks.
 * `prepared` (a title written ahead of any reader) holds the chapter whole and gives it the developmental review (write.ts).
 */
export async function writeFirstChapter(db: Db, planId: string, options: { prepared?: true } = {}): Promise<void> {
  // A title on the shelf planned against another version than the one new stories read is not worth a chapter: it is about to leave.
  const pooled = await db.selectFrom("story_plan_pool").select(["world_id", "world_seq", "taken_at"]).where("id", "=", planId).executeTakeFirst();
  if (pooled && pooled.taken_at === null && !(await planFitsPublication(db, pooled.world_id, pooled.world_seq))) return;
  const storyId = await templateStory(db, planId);
  if (!storyId) return;
  await prepare(db, storyId);
  await writeChapter(db, { storyId, number: 1, branch: "" }, options);
  // The choices are worded from the chapter's text, so they follow it; this also plans the chapters behind them.
  await prepare(db, storyId);
}
