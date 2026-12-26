// Plans made ahead: the planner takes minutes, so plans are made in the background with a placeholder for the
// protagonist. A free, complete plan is a title on the shelf (titles.ts); a reader opens one at once, and begin
// copies it, so the title stays free for the next reader (owner's decision, 9 December 2026).
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { validateReadingExperience, type ReadingExperienceV1 } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { NOBODY, type Who } from "@/src/keys/run";
import { castWithAgent } from "./casting-agent";
import { isCustomCast, type CastSettings } from "./cast-policy";
import { ageOf, atSeat, entryPointsOf, leadAgeOf, loadCastingMaterial, withLeadAbout, withShelfAdultLead } from "./casting";
import { pinEditionExperience, readTitleExperience } from "./experience";
import { getPack, listPacks } from "@/src/packs";
import { validatePlan } from "./headless";
import { PACK, planStory } from "./planner";
import { repeatNames } from "./planner-generic";
import { DEFAULT_GENRE, genreHasAdultOnlyRoles, type ShelfSlot } from "./genres";
import { genreOf, narrationToBegin, StoryPlan, StoryPlanV3, TELLING_MODES } from "./plan";
import { DEFAULT_NARRATION, isDefaultNarration } from "./plan-telling";
import { moodFor } from "./mood";
import { leastUsedMode, recentPlans, repeatProblems, wantsTellings } from "./recent";
import type { Settings, StoryOperationBody } from "./state";
import { CANONS, canonToBegin, DEFAULT_CANON, DEFAULT_TONE, PROTAGONIST, Terms, type Canon, type Length, type NarrationTerms, type Tone } from "./terms";
import { worldAccess, type Viewer } from "@/src/publishing/visibility";
import { NOT_CONTENT } from "@/src/world/operations";
import { allowedCanons, allowedPacks, defaultCanon } from "@/src/world/controls";
import { controlsAt } from "@/src/world/controls-read";
import { readIntentions } from "./intentions";
import { readyWorlds } from "@/src/world/ready";
import { visibleTo, type TitleAccess } from "./title-access";
import type { TitleStartPolicy } from "./titles";
import { currentReaderWorld, getReaderWorld, lockReaderWorld, readerOpsNow, readsCurrentEdition } from "@/src/world/reader-world";
import { pinFor, publishedPin } from "@/src/world/snapshot";
import { checkFixedFacts, FIXED_CHECK_MS, fixedFactsAt, planLines } from "./checks/invariants";
import { appendIn, createStoryIn, loadStoryOperations } from "./store";
import { loadPlannerSeeds } from "./seeds";
import { loadWorldMaterial } from "./world";

/** The ways of telling a new plan is asked for by turns. Chapters set years apart are left out: a mystery told so loses its urgency. */
const ROTATED_MODES = TELLING_MODES.filter((m) => m !== "time-jumps");

/** Stands for the protagonist's name in a plan made ahead; replaced when a reader takes the plan. */
export { PROTAGONIST } from "./terms";

const AHEAD: Settings = { protagonist: { name: PROTAGONIST, about: "" }, tone: "tense", person: "third" };

function replaceProtagonist<T>(value: T, name: string): T {
  if (typeof value === "string") return value.split(PROTAGONIST).join(name) as T;
  if (Array.isArray(value)) return value.map((item) => replaceProtagonist(item, name)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceProtagonist(item, name)])) as T;
  }
  return value;
}

/** The text cut at a word to fit a limit. */
const cutAtWord = (text: string, limit: number) => (/\s/.test(text[limit]) ? text.slice(0, limit) : text.slice(0, limit).replace(/\s+\S*$/, "")).trimEnd();

/**
 * Puts a name in place of the placeholder, everywhere in the plan: a title's own viewpoint character. A line is held to its limit when it
 * is planned, with the placeholder in it, so one the name makes too long is cut at a word. Null if the result still does not fit the schema.
 */
export function personalise(plan: unknown, name: string): StoryPlan | null {
  const parsed = StoryPlan.safeParse(replaceProtagonist(plan, name));
  if (parsed.success) return parsed.data;
  // The plan as it was planned, an older one read as today's, is what the name is put in and the lines are cut in.
  const planned = StoryPlan.safeParse(plan);
  if (!planned.success) return null;
  const named = replaceProtagonist(planned.data, name);
  const whole = StoryPlanV3.safeParse(named);
  for (const issue of whole.error?.issues ?? []) {
    if (issue.code !== "too_big" || issue.origin !== "string") return null;
    const holder = issue.path.slice(0, -1).reduce<unknown>((value, key) => (value as Record<PropertyKey, unknown>)[key], named) as Record<PropertyKey, string>;
    const key = issue.path.at(-1)!;
    holder[key] = cutAtWord(holder[key], Number(issue.maximum));
  }
  const cut = StoryPlan.safeParse(named);
  return cut.success ? cut.data : null;
}

/**
 * Plans made under the novel rules (endings are tones) that say how they are told and have a blurb and stakes: the
 * plans a reader can open. Older plans (the old game-like rules before 9 December 2026, or novel plans made before
 * telling, blurb and stakes) are retired: left in the pool table as they are, never counted or opened. A reader's
 * copy of a title is a row that holds a pointer instead of a plan, so it is not one either.
 */
export const titled = sql<boolean>`plan->'endings'->>'hopeful' is not null
  and jsonb_typeof(plan->'telling') = 'object' and jsonb_typeof(plan->'blurb') = 'string' and jsonb_typeof(plan->'stakes') = 'string'`;

/** What a reader may open: a title on the shelf, or one planned for a reader who asked (its begin key says so, and it is not on the shelf). */
export const ASK_PREFIX = "ask/";
export const openable = sql<boolean>`(${titled}) and (taken_at is null or begin_key like ${`${ASK_PREFIX}%`})`;

/** A plan's viewpoint character, whose name stands for the placeholder once a story is begun. Null for a plan that does not say. */
export const protagonistOf = (plan: StoryPlan) => plan.telling?.viewpoints[0] ?? null;

/**
 * The rows of one stock of the shelf: a genre and a length, in the default cast policy. A plan made before genres had a
 * pack has no genre (it is a mystery) and none of the length (it is short); a reader's own cast or seat makes a plan for them
 * alone, so a plan that records either is not a shelf title.
 */
export const inSlot = (slot: ShelfSlot) =>
  sql<boolean>`coalesce(plan->'genre'->>'id', ${DEFAULT_GENRE}) = ${slot.genre} and coalesce(plan->>'length', 'short') = ${slot.length}
    and not (plan ? 'castPolicy') and coalesce(plan->>'seat', '') = ''`;

/** Titles on the shelf for a world (in one slot, when given): those that fit the version new stories read (see planFitsPublication), so a stale row that slipped through is never counted. */
export async function freePlans(db: Db, worldId: string, slot?: ShelfSlot): Promise<number> {
  const rows = await db
    .selectFrom("story_plan_pool")
    .select(["world_id", "world_seq"])
    .where("world_id", "=", worldId)
    .where("taken_at", "is", null)
    .where(titled)
    .$if(Boolean(slot), (q) => q.where(inSlot(slot!)))
    .execute();
  const fits = publicationCheck(db);
  return (await Promise.all(rows.map((r) => fits(r.world_id, r.world_seq)))).filter(Boolean).length;
}

/**
 * Whether a plan made against `seq` fits the version of its world that new stories read. A world with no published
 * version holds nothing back: a plan keeps the world it was made against. Otherwise the plan fits when it was made against
 * the published version, or against a state that differs from it by no operation a story reads (a plan made just before the
 * version was published, with nothing edited since, is still that version's); a plan with no pin was made against an
 * unknown state and does not fit.
 */
export async function planFitsPublication(db: Db, worldId: string, seq: number | string | null, known?: number | null): Promise<boolean> {
  const published = known === undefined ? await publishedPin(db, worldId) : known;
  if (published === null) return true;
  if (seq === null) return false;
  const [from, to] = [Math.min(Number(seq), published), Math.max(Number(seq), published)];
  if (from === to) return true;
  const changed = await db.selectFrom("operation").select("seq").where("world_id", "=", worldId).where("seq", ">", String(from)).where("seq", "<=", String(to)).where("kind", "not in", NOT_CONTENT).limit(1).executeTakeFirst();
  return !changed;
}

/** planFitsPublication for many rows at once: one answer per world and pin. `pins` holds the worlds' published pins when the caller has them already. */
export function publicationCheck(db: Db, pins?: Map<string, number | null>) {
  const answers = new Map<string, Promise<boolean>>();
  return (worldId: string, seq: number | string | null): Promise<boolean> => {
    const key = `${worldId}:${seq}`;
    if (!answers.has(key)) answers.set(key, planFitsPublication(db, worldId, seq, pins?.get(worldId)));
    return answers.get(key)!;
  };
}

/**
 * Takes titles planned against another version than the one new stories read off the shelf, and says how many went. A
 * retired row is marked taken at the epoch: not free (so not listed, not counted, and the shelf is refilled), not openable,
 * and not one of the last hour's begins. A story already begun from it keeps its own pin. Rolling back to an older version
 * does not bring a retired title back; the refill plans new ones against it.
 */
export async function retireStaleTitles(db: Db, worldId: string): Promise<number> {
  const rows = await db.selectFrom("story_plan_pool").select(["id", "world_seq"]).where("world_id", "=", worldId).where("taken_at", "is", null).where(titled).execute();
  const fits = publicationCheck(db);
  const stale: string[] = [];
  for (const row of rows) if (!(await fits(worldId, row.world_seq))) stale.push(row.id);
  if (stale.length) await db.updateTable("story_plan_pool").set({ taken_at: sql<Date>`to_timestamp(0)` }).where("id", "in", stale).where("taken_at", "is", null).execute();
  return stale.length;
}

/** What a reader asked of the cast and the way in that makes a plan theirs alone: planned on demand, never from the shelf (D7). */
export interface CastTerms {
  cast?: CastSettings;
  seat?: string | null;
  /** The reader's description of the protagonist, including a provable adult age for an adult-only genre. */
  protagonistAbout?: string;
  /** Plan a longer story's parts with the showrunner agent (src/story/showrunner), each falling back to the part planner. Asks only; the shelf is planned as it was. */
  showrunner?: boolean;
  /** The reader's own world the story is planned in (F4): what their earlier stories changed, read as the world. Never from the shelf. */
  readerWorldId?: string | null;
}

/**
 * The reader's world a plan may read: theirs, in this world, on content the edition new stories read holds. One built on an
 * older edition is not read (the plan would be made against a world the shelf no longer has); updating it is the reader's choice.
 */
async function readableWorld(db: Db, worldId: string, readerWorldId: string | null | undefined): Promise<string | null> {
  const asked = readerWorldId ? await getReaderWorld(db, readerWorldId) : null;
  // A world updated or started fresh since the ask was made is the reader's world still: the plan reads the one they have now, as the story they begin from it will.
  const rw = asked?.endedAt ? await currentReaderWorld(db, asked.readerId, asked.worldId) : asked;
  return rw && !rw.endedAt && rw.worldId === worldId && (await readsCurrentEdition(db, rw)) ? rw.id : null;
}

/**
 * Plans a story with the placeholder protagonist and checks it against the world's recent plans. The plan is made from
 * the world at its pin (its material and its casting both), which is returned with it and kept with the plan, so the
 * story that is begun from it writes and is graded against the same world.
 *
 * With default cast settings and no seat this is the shelf's plan, cast by code. With the reader's own cast or seat (a plan
 * made on demand) the world is read as it stood at the seat, a casting agent researches the shortlist (casting-agent.ts),
 * and the story is cast from the shortlist alone when the agent does not finish. A genre other than the mystery is planned
 * in its own pack (planner-generic.ts); the casting agent, the roles and the cast rules are then the pack's.
 */
/** The reader's world a plan was made from, and how many of its operations every read of the planning held. */
export interface ReaderPin {
  id: string;
  ops: number;
}

async function makePlan(db: Db, worldId: string, canon?: Canon, length?: Length, terms: CastTerms = {}, unit?: string, genre?: string, premise?: string, tone?: Tone): Promise<Awaited<ReturnType<typeof planStory>> & { pin: number; readerWorld?: ReaderPin | null }> {
  // A new story is planned in the latest version of its genre's pack, which its plan records (the chapters and acts of version 2).
  const pack = getPack("genre", genre ?? PACK.id);
  if (!pack) return { ok: false, problems: [`the genre ${genre} is not one this build has`], callIds: [], pin: await pinFor(db, worldId) };
  const pin = await pinFor(db, worldId);
  // What the author set for the world (Engine H4), as the version new stories read has it.
  const controls = await controlsAt(db, worldId, pin);
  const closeness = canon ?? defaultCanon(controls);
  if (closeness && !allowedCanons(controls).includes(closeness)) return { ok: false, problems: ["the world's author has not opened stories at that closeness to the book"], callIds: [], pin };
  const planUnit = unit ?? `pool/${worldId}/${Date.now()}`;
  const readerWorldId = await readableWorld(db, worldId, terms.readerWorldId);
  // One pin for the whole of planning: the world's material, the casting, the casting agent's tools and the showrunner's all read the reader's world as it stands now, though their stories add to it while the plan is made.
  const readerWorldOps = readerWorldId ? await readerOpsNow(db, readerWorldId) : undefined;
  const readerWorld = readerWorldId && readerWorldOps !== undefined ? { id: readerWorldId, ops: readerWorldOps } : null;
  // The reader whose world this is sees their own private plans among the recent ones, and no other reader's.
  const owner = terms.readerWorldId ? ((await getReaderWorld(db, terms.readerWorldId))?.readerId ?? null) : null;
  // A plan made in a reader's world is theirs alone, like one with their own cast: made on demand, never put on the shelf.
  const custom = isCustomCast(terms) || Boolean(readerWorldId);
  const entry = terms.seat ? ((await entryPointsOf(db, worldId, pin)).find((e) => e.id === terms.seat) ?? null) : null;
  if (terms.seat && !entry) return { ok: false, problems: ["the entry point chosen is not in this world"], callIds: [], pin };
  // A story that begins at a seat reads the world, its people and its places as the book had them there.
  const world = await loadWorldMaterial(db, worldId, pin, { asOf: entry?.at, readerWorldId, readerWorldOps });
  const casting = await loadCastingMaterial(db, worldId, pin, { asOf: entry?.at, readerWorldId, readerWorldOps });
  const recent = await recentPlans(db, worldId, undefined, owner);
  // The seeds the author approved are optional premises, offered where the story begins at the book's own opening: a seat reads the book cut, which a seed that rests on the whole of it would not respect.
  const seeds = entry ? [] : await loadPlannerSeeds(db, worldId, pin, casting, recent.length);
  const settings: Settings = {
    protagonist: { name: PROTAGONIST, about: terms.protagonistAbout ?? entry?.role ?? "" },
    tone: tone ?? controls.tone ?? AHEAD.tone,
    person: AHEAD.person,
    ...(closeness ? { canon: closeness } : {}),
    // A reader's own cast wins; otherwise the world's own default presence (not stamped on the plan: it stays a shelf title).
    ...(terms.cast ? { cast: terms.cast } : controls.cast ? { cast: controls.cast } : {}),
    ...(entry ? { seat: entry.id } : {}),
  };
  const agent = custom
    ? await castWithAgent({ db, worldId, seq: pin, material: casting, pack, policy: terms.cast ?? { default: "leads-present", presence: {} }, entry, readerWorldId, readerWorldOps, unit: `${planUnit}/casting`, reuse: Boolean(unit) })
    : null;
  // Each plan is asked to try the way of telling the world's plans have used least, so the shelf does not read alike; a short one, where the genre favours sections and none of the latest plans has them, may tell a chapter in sections.
  const result = await planStory(
    db,
    { world, casting, settings, recent, mode: leastUsedMode(ROTATED_MODES, recent), ...(!length || length === "short" ? { tellings: wantsTellings(pack, recent), intentions: readIntentions(controls.intentions) } : {}), ...(length && length !== "short" ? { length } : {}), ...(genre && genre !== PACK.id ? { genre } : {}), ...(entry ? { entry } : {}), ...(agent?.chosen ? { chosen: agent.chosen } : {}), ...(seeds.length ? { seeds } : {}), ...(premise ? { premise } : {}) },
    planUnit,
    // The unit of an ask is the same each time it is planned, so a restart replays the showrunner's finished steps.
    // A longer story asked for with its own settings (wantsShowrunner) is planned act by act: the spine and the first act now, each next act at its break (E5). The shelf's are planned whole, as they were.
    terms.showrunner && length && length !== "short" ? { acts: true, showrunner: { seq: pin, reuse: Boolean(unit), ...(readerWorldId ? { readerWorldId, readerWorldOps } : {}) } } : undefined,
  );
  // A new plan that contradicts what the author fixed (a confirmed invariant, a hard rule) is refused (Engine H2).
  const fixed = result.ok ? await checkFixedFacts(db, { facts: await fixedFactsAt(db, worldId, pin), lines: planLines(result.plan), unit: `${planUnit}/fixed`, signal: AbortSignal.timeout(FIXED_CHECK_MS) }) : null;
  const planned: typeof result = !fixed || (!fixed.problems.length && !fixed.callIds.length) ? result : { ...(fixed.problems.length ? { ok: false as const, problems: fixed.problems } : result), callIds: [...result.callIds, ...fixed.callIds] };
  if (!custom) return { ...planned, pin };
  const callIds = [...(agent?.callIds ?? []), ...planned.callIds];
  // What was asked is kept on the plan, so the story that begins from it is under the same cast policy and seat.
  if (planned.ok) {
    const stamped = { ...planned.plan, ...(terms.cast ? { castPolicy: terms.cast } : {}), ...(entry ? { seat: entry.id, asOf: entry.at } : {}) };
    return { ...planned, callIds, plan: entry ? atSeat(stamped, entry) : stamped, pin, readerWorld };
  }
  return { ...planned, callIds, pin, readerWorld };
}

/**
 * Plans a short story from an author's premise (author-story.ts), against the version the world reads now. Not kept here:
 * the caller keeps the plan as a candidate, off the shelf, and checks its pin before it is used.
 */
export const planFromPremise = (db: Db, worldId: string, premise: string, { genre, tone }: { genre?: string; tone?: Tone } = {}) => makePlan(db, worldId, undefined, "short", {}, undefined, genre, premise, tone);

/**
 * Keeps a planned story with `save`, after a last look at what the world's plans have become. Plans made at the same
 * moment (the service and plan-pool) were each compared with history that lacked the other, so the look is under a lock.
 * The plan took minutes to make, against the world at `pin`: the look also asks whether that still fits the version new
 * stories read, under the world's row lock in share mode (as lockReadyWorld does), so a publish or rollback either lands
 * before this and the plan is dropped, or waits for this to commit and then takes the saved plan off the shelf.
 */
async function keepPlan(db: Db, worldId: string, plan: StoryPlan, pin: number, save: (trx: Db) => Promise<void>, owner?: string | null): Promise<"kept" | "alike" | "stale"> {
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${`edition-of-one:plan-pool:${worldId}`}))`.execute(trx);
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forShare().executeTakeFirst();
    if (!(await planFitsPublication(trx, worldId, pin))) return "stale";
    // The mystery is compared on its kind of wrong; a genre with no signature, on its invented surnames.
    const recent = await recentPlans(trx, worldId, undefined, owner);
    if ((genreOf(plan).id === DEFAULT_GENRE ? repeatProblems(plan, recent) : repeatNames(plan, recent)).length) return "alike";
    await save(trx);
    return "kept";
  });
}

const STALE = "the world was published again while the plan was being made";

/** Plans one story ahead, in a genre and a length (the mystery, short, when none is given), and keeps it on the shelf if it passes every check. False if the planner could not produce one. */
export async function planAhead(db: Db, worldId: string, slot: ShelfSlot = { genre: DEFAULT_GENRE, length: "short" }, target?: number): Promise<boolean> {
  const result = await makePlan(db, worldId, undefined, slot.length, {}, undefined, slot.genre);
  if (!result.ok) return false;
  const plan = withShelfAdultLead(result.plan);
  let saved = false;
  const kept = await keepPlan(db, worldId, plan, result.pin, async (trx) => {
    if (target !== undefined) {
      const { eligibleTitles } = await import("./titles");
      if ((await eligibleTitles(trx, worldId, slot)) >= target) return;
    }
    await trx.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(plan), world_seq: result.pin }).execute();
    saved = true;
  });
  // Dropped, not shelved: it was made against a version that is no longer the one new stories read, and the refill plans another.
  if (kept === "stale") console.warn(`plan for world ${worldId} dropped: ${STALE}`);
  return kept === "kept" && saved;
}

/**
 * Plans the story a reader asked for (ask.ts), into the row that holds their request. Never put on the shelf.
 * Returns why not when it could not be planned.
 */
export async function planAsked(db: Db, rowId: string, worldId: string, canon?: Canon, length?: Length, terms: CastTerms = {}, genre?: string, narration?: NarrationTerms): Promise<{ ok: true } | { ok: false; problems: string[] }> {
  const result = await makePlan(db, worldId, canon, length, terms, isCustomCast(terms) || terms.showrunner || terms.readerWorldId ? `ask/${rowId}` : undefined, genre);
  if (!result.ok) return { ok: false, problems: result.problems };
  // How the reader asked to have it told stays with the plan, as far as this plan's own cast allows: a teller who is not in it is dropped.
  const described = terms.protagonistAbout ? withLeadAbout(result.plan, terms.protagonistAbout) : result.plan;
  const fitting = narrationFor(described, narration, authorsAllowed((await controlsAt(db, worldId, result.pin)).authors));
  const plan = fitting ? { ...described, narrationAsked: fitting } : described;
  // Refused with why, not kept: a kept request the engine cannot read as a story fails later with no reason.
  const shape = StoryPlanV3.safeParse(plan);
  if (!shape.success) return { ok: false, problems: shape.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const owner = terms.readerWorldId ? ((await getReaderWorld(db, terms.readerWorldId))?.readerId ?? null) : null;
  const kept = await keepPlan(db, worldId, plan, result.pin, async (trx) => {
    // The world the plan was made from, and how much of it, is kept with the plan: the story begun from it reads exactly that.
    await trx.updateTable("story_plan_pool").set({ plan: JSON.stringify(plan), world_seq: result.pin, plan_world_id: result.readerWorld?.id ?? null, plan_world_ops: result.readerWorld?.ops ?? null }).where("id", "=", rowId).execute();
  }, owner);
  if (kept === "stale") console.warn(`plan for world ${worldId} dropped: ${STALE}`);
  return kept === "kept" ? { ok: true } : { ok: false, problems: [kept === "stale" ? STALE : "the plan was too like a recent plan for this world"] };
}

/**
 * What of the narration a reader asked for this plan can be told as, or undefined when they asked for none. A teller the plan
 * does not allow (it was planned again, with another cast, since the reader chose one) is dropped to the title's own, and an
 * author no pack has is dropped after it: what still fits is kept, and nothing is refused.
 */
export function narrationFor(plan: Parameters<typeof narrationToBegin>[0], asked: NarrationTerms | undefined, authors?: readonly string[]): NarrationTerms | undefined {
  if (!asked) return undefined;
  const without = (from: NarrationTerms, ...keys: (keyof NarrationTerms)[]) => Object.fromEntries(Object.entries(from).filter(([k]) => !keys.includes(k as keyof NarrationTerms))) as NarrationTerms;
  // An author pack the world's author has not allowed is dropped, as one no pack has.
  const allowed = asked.author && authors && !authors.includes(asked.author) ? without(asked, "author") : asked;
  return [allowed, without(allowed, "teller"), without(allowed, "teller", "author")].find((n) => narrationToBegin(plan, n)) ?? {};
}

/** The author packs a world's author allows its readers, or undefined when they set none: every pack. */
export const authorsAllowed = (chosen: readonly string[] | undefined): string[] | undefined => (chosen?.length ? allowedPacks(chosen, listPacks("author").map((p) => p.id)) : undefined);

/**
 * Whether a world is ready for a story and not archived, read inside the caller's transaction after taking the world's
 * row lock in share mode: the lock every operation on the world's log takes exclusively (src/world/log.ts), so a
 * "take it off the shelf" either lands before this read and is seen, or waits until the caller's transaction ends.
 * With a viewer, the world must also be open to them (worldAccess) as the same read finds it; without one (the engine's
 * own callers) only readiness is asked.
 */
export async function lockReadyWorld(trx: Db, worldId: string, viewer?: Viewer): Promise<boolean> {
  await trx.selectFrom("world").select("id").where("id", "=", worldId).forShare().executeTakeFirst();
  const world = (await readyWorlds(trx)).find((w) => w.id === worldId);
  return Boolean(world) && (viewer === undefined || worldAccess(viewer, world!) !== null);
}

/**
 * The length a story begins at, or null when the plan cannot be begun that way. Pool plans are short; a medium or
 * novel plan is made for one reader who asked, so it always begins at its own length, whatever the page sent.
 */
export function lengthToBegin(planned: Length | undefined, asked: Length | undefined): Length | null {
  const own = planned ?? "short";
  if (own !== "short") return own;
  return asked && asked !== "short" ? null : "short";
}

export type Started = { storyId: string; fresh: boolean } | { none: "gone" | "busy" | "not-ready" | "terms" | "age" };

/**
 * What a title keeps for opening at once: a template story, made by "shelf" (shelf.ts), whose settings hold the
 * title's default tone and whose first chapter and the offer after it are written. Never a reader's story.
 */
export async function templateOf(db: Db, templateId: string | null, tone: string = DEFAULT_TONE): Promise<{ tone: string; canon?: Canon; pronouns?: Settings["protagonist"]["pronouns"]; settings?: Settings; first: { title: string; brief: unknown; paragraphs: string[]; gate: string | null } | null; offer: StoryOperationBody | null }> {
  if (!templateId) return { tone, first: null, offer: null };
  const ops = await loadStoryOperations(db, templateId);
  const start = ops.find((op) => op.body.kind === "story.start")?.body;
  const offer = ops.find((op) => op.body.kind === "choice.offer" && op.body.after === 1)?.body ?? null;
  // Offered only when whole and unfailed, and released by the output check or written before it (no gate): a held or failed opening is never copied.
  const row = await db.selectFrom("story_chapter").select(["title", "brief", "paragraphs", "gate"]).where("story_id", "=", templateId).where("number", "=", 1).where("branch", "=", "").where("complete", "=", true).where("error", "is", null).where(sql<boolean>`jsonb_array_length(paragraphs) > 0`).where((eb) => eb.or([eb("gate", "is", null), eb("gate", "=", "released")])).executeTakeFirst();
  return {
    tone: start?.kind === "story.start" ? start.settings.tone : tone,
    ...(start?.kind === "story.start" && start.settings.canon ? { canon: start.settings.canon } : {}),
    ...(start?.kind === "story.start" && start.settings.protagonist.pronouns ? { pronouns: start.settings.protagonist.pronouns } : {}),
    ...(start?.kind === "story.start" ? { settings: start.settings } : {}),
    first: row ? { title: row.title, brief: row.brief, paragraphs: row.paragraphs as string[], gate: row.gate } : null,
    offer,
  };
}

/** The closenesses a reader may choose: "Begins after they end" waits for S3, until the engine plans it for a reader who asks. */
const READER_CANONS = CANONS.filter((canon) => canon !== "after");

function startPolicyForTitle(
  titleRowBeginKey: string | null,
  plan: StoryPlan,
  template: Awaited<ReturnType<typeof templateOf>>,
  controls: Awaited<ReturnType<typeof controlsAt>>,
  storedExperience: unknown | null,
): { policy: TitleStartPolicy; experience: ReadingExperienceV1 | null } {
  const requested = titleRowBeginKey?.startsWith(ASK_PREFIX) ?? false;
  const validation =
    storedExperience === null ? null : validateReadingExperience(storedExperience, { plannedChapters: plan.acts.length });
  const experience = validation?.success ? validation.value : null;
  const allowPronouns = requested || storedExperience === null || experience?.allowPronouns === true;

  const openingCanon = template.canon ?? DEFAULT_CANON;
  const allowed = allowedCanons(controls);
  let lockedCanon: Canon;
  if (plan.canon === "after") lockedCanon = "after";
  else if (openingCanon !== "after" && allowed.includes(openingCanon)) lockedCanon = openingCanon;
  else {
    const worldDefault = defaultCanon(controls);
    lockedCanon =
      worldDefault && worldDefault !== "after" && allowed.includes(worldDefault)
        ? worldDefault
        : allowed.find((canon) => canon !== "after") ?? DEFAULT_CANON;
  }

  // A reader may choose a closeness only if the start takes it for this title (canonToBegin, then the firmness). A plan made to begin after the books end begins there whatever is chosen, so it offers none: its one closeness is the title's own (`closeness`).
  const canons = requested && plan.canon !== "after" ? READER_CANONS.filter((asked) => {
    const begun = canonToBegin(plan.canon, asked);
    return begun !== null && allowed.includes(begun);
  }) : [];
  const closeness: Canon | null = requested && plan.canon === "after" && allowed.includes("after") ? "after" : null;

  const fallbackTelling = narrationToBegin(plan, narrationFor(plan, plan.narrationAsked, authorsAllowed(controls.authors)));
  const narration = template.settings
    ? (template.settings.narration ?? DEFAULT_NARRATION)
    : (fallbackTelling?.narration ?? DEFAULT_NARRATION);
  const locked = requested
    ? null
    : {
        tone: template.tone as Tone,
        narration: {
          person: template.settings?.person ?? fallbackTelling?.person ?? plan.telling?.person ?? "third",
          tense: narration.tense,
          teller: narration.teller,
          voice: narration.author,
        },
        canon: lockedCanon,
        length: lengthToBegin(plan.length, undefined) ?? "short",
        cast: true as const,
        seat: true as const,
      };

  return {
    policy: {
      requested,
      allowPronouns,
      canons,
      closeness,
      locked,
      controls: {
        tone: requested,
        narration: requested,
        canon: canons.length > 1,
        // Length, cast and seat do not reach beginLiveStory's Terms input.
        length: false,
        cast: false,
        seat: false,
        protagonistPronouns: allowPronouns,
        protagonistAbout: genreHasAdultOnlyRoles(plan.genre.id, plan.genre.version),
        printedFor: true,
      },
    },
    experience,
  };
}

function termsMatchTitlePolicy(terms: Terms, policy: TitleStartPolicy): boolean {
  const locked = policy.locked;
  if (!locked) return true;
  const asked = terms.narration;
  return (
    (terms.tone === undefined || terms.tone === locked.tone) &&
    (terms.canon === undefined || terms.canon === locked.canon) &&
    (terms.length === undefined || terms.length === locked.length) &&
    (!asked ||
      ((asked.person === undefined || asked.person === locked.narration.person) &&
        (asked.tense === undefined || asked.tense === locked.narration.tense) &&
        (asked.teller === undefined ||
          (asked.teller.kind === locked.narration.teller.kind && (asked.teller.name ?? null) === locked.narration.teller.name)) &&
        (asked.author === undefined || asked.author === locked.narration.voice.id))) &&
    (policy.allowPronouns || terms.protagonistPronouns === undefined)
  );
}

/** The policy projection for a title that has already passed the shelf and visibility lookup. */
export async function resolveTitleStartPolicy(db: Db, planId: string, access: TitleAccess): Promise<TitleStartPolicy | null> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom("story_plan_pool")
      .select(["world_id", "world_seq", "plan", "story_id", "begin_key"])
      .where("id", "=", planId)
      .where(openable)
      .$if(access !== "engine", (q) => q.where(visibleTo((access as { readerId: string | null }).readerId)))
      .executeTakeFirst();
    const parsed = StoryPlan.safeParse(row?.plan);
    const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
    if (!row || !parsed.success || !viewpoint) return null;
    const controls = await controlsAt(trx, row.world_id, row.world_seq);
    const template = replaceProtagonist(await templateOf(trx, row.story_id, controls.tone), viewpoint.name);
    const storedExperience = await readTitleExperience(trx, planId);
    return startPolicyForTitle(row.begin_key, parsed.data, template, controls, storedExperience).policy;
  });
}

/**
 * Starts a story from a copy of a title, all in one transaction: the plan is copied for the reader (the title's own row
 * stays free), the story is created and linked to a row that records it and the begin key, or nothing happens. The
 * same begin key always gives the same story. Otherwise says why not: the title is gone (taken off, or not a plan a
 * reader can open) or the hourly limit on begins is reached.
 */
export async function startFromTitle(db: Db, planId: string, terms: Terms, beginKey: string, beginsPerHour = Infinity, who: Who = NOBODY, viewer?: Viewer): Promise<Started> {
  return db.transaction().execute(async (trx) => {
    // Begins go one at a time, so the hourly limit below holds under concurrent requests.
    await sql`select pg_advisory_xact_lock(hashtext('edition-of-one:story-begin'))`.execute(trx);
    const before = await trx.selectFrom("story_plan_pool").select("story_id").where("begin_key", "=", beginKey).executeTakeFirst();
    if (before?.story_id) return { storyId: before.story_id, fresh: false };
    const lastHour = await trx
      .selectFrom("story_plan_pool")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("taken_at", ">", sql<Date>`now() - interval '1 hour'`)
      .executeTakeFirstOrThrow();
    if (Number(lastHour.n) >= beginsPerHour) return { none: "busy" as const };
    // A title planned from another reader's own world is not there for this one: begun from it, nothing is found.
    const row = await trx.selectFrom("story_plan_pool").select(["world_id", "world_seq", "plan", "story_id", "begin_key", "reader_world_id", "plan_world_id", "plan_world_ops"]).where("id", "=", planId).where(openable).where(visibleTo(who.readerId)).executeTakeFirst();
    const parsed = StoryPlan.safeParse(row?.plan);
    const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
    if (!row || !parsed.success || !viewpoint) return { none: "gone" as const };
    const suppliedAbout = terms.protagonistAbout?.trim();
    const adultOnly = genreHasAdultOnlyRoles(parsed.data.genre.id, parsed.data.genre.version);
    if (adultOnly) {
      const age = suppliedAbout ? leadAgeOf(suppliedAbout, viewpoint.about) : ageOf(viewpoint.about);
      if (age !== "adult") return { none: "age" as const };
    }
    // The world may have been taken off the shelf since the caller looked: no story is made for it.
    if (!(await lockReadyWorld(trx, row.world_id, viewer))) return { none: "not-ready" as const };
    // Read under the world's lock, so a publish or rollback either lands before this and is seen, or waits for this to end.
    // A title planned against another version than the one new stories read opens no new edition, nor does its written
    // first chapter: it leaves the shelf (a title asked for by one reader is left as it is, and only refused).
    if (!(await planFitsPublication(trx, row.world_id, row.world_seq))) {
      if (!row.begin_key?.startsWith(ASK_PREFIX)) await retireStaleTitles(trx, row.world_id);
      return { none: "gone" as const };
    }
    const personalised = personalise(parsed.data, viewpoint.name);
    // The lead's own description is read from the named plan, where the placeholder is gone and its length holds.
    const ownAbout = (personalised && protagonistOf(personalised)?.about) ?? viewpoint.about;
    const protagonistAbout = adultOnly ? suppliedAbout || ownAbout : ownAbout;
    const plan = personalised ? withLeadAbout(personalised, protagonistAbout) : null;
    const controls = await controlsAt(trx, row.world_id, row.world_seq);
    const template = replaceProtagonist(await templateOf(trx, row.story_id, controls.tone), viewpoint.name);
    const storedExperience = await readTitleExperience(trx, planId);
    const { policy, experience } = startPolicyForTitle(row.begin_key, parsed.data, template, controls, storedExperience);
    if (!termsMatchTitlePolicy(terms, policy)) return { none: "terms" as const };

    // Requests keep their existing supported controls; ordinary and author titles use the verified template and plan.
    const canon = policy.requested ? canonToBegin(parsed.data.canon, terms.canon ?? defaultCanon(controls)) : policy.locked!.canon;
    const length = policy.requested ? lengthToBegin(parsed.data.length, terms.length) : policy.locked!.length;
    if (!canon || !length || !allowedCanons(controls).includes(canon)) return { none: "terms" as const };
    const tone = policy.requested ? (terms.tone ?? template.tone) : policy.locked!.tone;
    const openingCanon = template.canon ?? DEFAULT_CANON;
    // A request keeps the choices its current planner allows. A title begins with the exact telling stored on its template.
    const told = policy.requested
      ? narrationToBegin(parsed.data, narrationFor(parsed.data, terms.narration ?? parsed.data.narrationAsked, authorsAllowed(controls.authors)))
      : {
          person: policy.locked!.narration.person,
          ...(!isDefaultNarration({
            tense: policy.locked!.narration.tense,
            teller: policy.locked!.narration.teller,
            author: policy.locked!.narration.voice,
          })
            ? {
                narration: {
                  tense: policy.locked!.narration.tense,
                  teller: policy.locked!.narration.teller,
                  author: policy.locked!.narration.voice,
                },
              }
            : {}),
        };
    if (!told) return { none: "terms" as const };
    const protagonistPronouns = policy.requested ? terms.protagonistPronouns : (terms.protagonistPronouns ?? template.pronouns);
    const pin = (await publishedPin(trx, row.world_id)) ?? row.world_seq;
    const mood = await moodFor(trx, row.world_id, pin, { tone, genre: parsed.data.genre.id }, experience?.kit);
    const settings: Settings = {
      protagonist: {
        name: viewpoint.name,
        about: protagonistAbout,
        ...(protagonistPronouns ? { pronouns: protagonistPronouns } : {}),
      },
      tone,
      ...(mood ? { mood } : {}),
      person: told.person,
      ...(told.narration ? { narration: told.narration } : {}),
      canon,
      length,
      ...(parsed.data.castPolicy ? { cast: parsed.data.castPolicy } : {}),
      ...(parsed.data.seat ? { seat: parsed.data.seat } : {}),
      ...(terms.printedFor ? { printedFor: terms.printedFor } : {}),
      outputCheck: true,
    };
    if (!plan || validatePlan(plan, settings).length) return { none: "gone" as const };
    // The new edition pins the version new stories read; a plan that fits it, and its first chapter, were made against the same content.
    const storyId = await createStoryIn(trx, row.world_id, { kind: "story.start", plan, settings }, "reader", pin);
    if (experience) await pinEditionExperience(trx, storyId, experience, plan.acts.length);
    // The reader who began it, and whose own key pays for it if they have one.
    if (who.readerId) {
      // What it establishes is written to the reader's world in this world (begun now if this is their first story here), which is locked, as an update of it also locks it: the story attaches to the world that is the reader's when this commits.
      const own = await lockReaderWorld(trx, who.readerId, row.world_id);
      // A title planned from a reader's world is read from exactly that world and cutoff, though the world was updated or started fresh since (nothing, for a plan that was made from the book alone); any other from the reader's world as it stands now, however it is later updated.
      const read = row.reader_world_id !== null ? { id: row.plan_world_id, ops: row.plan_world_ops } : { id: own.id, ops: await readerOpsNow(trx, own.id) };
      await trx.updateTable("story").set({ key_owner: who.keyOwner, reader_id: who.readerId, reader_world_id: own.id, read_world_id: read.id, read_world_ops: read.ops }).where("id", "=", storyId).execute();
    }
    // On the title's own terms the first chapter is already written: the reader's story gets a copy of it, and of the
    // offer after it, in rows of its own. On any other terms it is written fresh. The protagonist is one of the terms: the
    // chapter is written in the pronouns the title's settings chose, else the plan's, and with the title's own description.
    const pronounsFor = (chosen: Terms["protagonistPronouns"]) => (chosen ? (chosen === "he" ? "he/him" : "she/her") : parsed.data.hero?.pronouns);
    const sameProtagonist =
      protagonistAbout === (policy.requested ? viewpoint.about : (template.settings?.protagonist.about ?? viewpoint.about)) &&
      pronounsFor(protagonistPronouns) === pronounsFor(template.pronouns);
    const sameTelling = !policy.requested || (!told.narration && told.person === (plan?.telling?.person ?? "third"));
    if (template.first && template.offer && tone === template.tone && canon === openingCanon && sameTelling && sameProtagonist) {
      await trx.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(template.first.brief), title: template.first.title, paragraphs: JSON.stringify(template.first.paragraphs), complete: true, gate: template.first.gate }).execute();
      await appendIn(trx, storyId, [template.offer], "director");
    }
    await trx
      .insertInto("story_plan_pool")
      .values({ id: randomUUID(), world_id: row.world_id, plan: JSON.stringify({ copyOf: planId }), taken_at: sql`now()`, story_id: storyId, begin_key: beginKey })
      .execute();
    return { storyId, fresh: true };
  });
}
