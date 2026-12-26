// Titles: the shelf readers choose from. A title is a free plan under the novel rules that says how it is told and has a
// blurb and stakes, in a world its author has rated and marked ready. Many readers can open one title: begin copies it
// (pool.ts). Everything here is what a page may show before the first page: nothing from the plan's secrets, clues,
// truth, acts or actions. Server only.
import { createHash } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { worldListed, type WorldGate } from "@/src/publishing/visibility";
import { allowedCanons, defaultCanon, onShelf } from "@/src/world/controls";
import { controlsAtMany, desksOf } from "@/src/world/controls-read";
import { slugWords, WORLD_ADDRESS_LOCK } from "@/src/world/address";
import { withAdvisoryLock } from "@/src/db/lock";
import type { Rating, TitleDesk, WorldControls } from "@/src/world/operations";
import { assignAddressesInTransaction, readyWorlds } from "@/src/world/ready";
import { publishedPin, publishedPins, snapshotPart, snapshotProfile, topEntities, type WorldSnapshot } from "@/src/world/snapshot";
import { clothOf, type Cloth } from "@/lib/cloth";
import type { Genre } from "@/lib/catalogue";
import type { ShelfSlot } from "./genres";
import { titleLeadProblem } from "./casting";
import { inSlot, openable, personalise, protagonistOf, publicationCheck, resolveTitleStartPolicy, titled } from "./pool";
import { visibleTo, type TitleAccess } from "./title-access";
import { canonToBegin, DEFAULT_CANON, DEFAULT_TONE, type Canon, type Length, type Tone } from "./terms";
import { StoryPlan, tellingLine, youOf, type Telling, type You } from "./plan";
import type { StoryTags } from "./tags";
import { publicFields, publicTextProblems } from "./headless";
import { titlesAwaitingFirstChapter } from "./shelf";
import { firstSentence } from "./view";
import { displayCopy } from "./display-copy";
export { displayCopy } from "./display-copy";

/** "Tonight" is the date in London, for every reader wherever they are. */
export const NIGHT_ZONE = "Europe/London";

export interface Title {
  /** `the-lamplighters-ledger-1a2b3c4d`: the slugified title and the first eight characters of the plan's id. */
  slug: string;
  planId: string;
  /** `gate` is who may open the world (src/publishing/visibility.ts): server only, never sent to a browser (see publicTitle). */
  world: { id: string; name: string; slug: string; gate: WorldGate };
  /** The book the world was built from (its first book by publication) and its author. */
  book: string | null;
  author: string | null;
  title: string;
  hook: string;
  question: string;
  stakes: string;
  blurb: string;
  /** Everyone besides the viewpoint character, with what the reader may know of them. */
  cast: { name: string; part: string; inWorld: boolean }[];
  telling: Telling;
  /** How it is told, as readers see it ("Through Agnes Pell’s eyes"). */
  tellingLine: string;
  /** The real first sentence of its first chapter, once that is written. */
  firstSentence: string | null;
  /** What opening the book without choosing anything gives: its first chapter is ready for this. */
  defaults: { tone: string; canon: Canon };
  /** The genre pack the plan was made in (its id), which sets the cover's band and the word the shelf prints. */
  genre: Genre;
  /** The cloth its world's books are bound in. */
  cloth: Cloth;
  rating: Rating;
  /** The author's title-desk set, when present, otherwise the plan's tags. */
  tags?: StoryTags;
  /** Who the reader is in it and what has just happened to them, once written (you.ts). */
  you?: You;
  /** The length the plan was made for, and its chapters. */
  length: Length;
  chapters: number;
  addedAt: Date;
}

/** The small server-resolved terms and control projection used by the edition form. */
export type TitleStartPolicy = {
  requested: boolean;
  allowPronouns: boolean;
  /** The closenesses to the book a reader may choose, in the order offered: none for a published title or one planned to begin after the books end, else those the world's firmness allows. */
  canons: Canon[];
  /** The closeness a title begins at when it offers no choice: the one a plan made to begin after the books end begins at, where the firmness allows it; else null. */
  closeness: Canon | null;
  controls: {
    tone: boolean;
    narration: boolean;
    /** Whether the closeness is the reader's to choose: more than one of `canons`. */
    canon: boolean;
    length: boolean;
    cast: boolean;
    seat: boolean;
    protagonistPronouns: boolean;
    protagonistAbout: boolean;
    printedFor: boolean;
  };
  locked: null | {
    tone: Tone;
    narration: {
      person: "second" | "third";
      tense: "past" | "present";
      teller: { kind: "protagonist" | "chronicler" | "third-party"; name: string | null };
      voice: { id: string; version: number };
    };
    canon: Canon;
    length: Length;
    /** These terms stay on the title's own plan; their private IDs are not part of this projection. */
    cast: true;
    seat: true;
  };
};

export interface ShelfWorld {
  id: string;
  name: string;
  slug: string;
  author: string | null;
  cloth: Cloth;
  /** Titles ready to open. */
  titles: number;
  rating: Rating;
}

export const titleSlug = (title: string, planId: string) => `${slugWords(title) || "story"}-${planId.replace(/-/g, "").slice(0, 8)}`;

export interface Row {
  id: string;
  world_id: string;
  plan: unknown;
  created_at: Date;
  /** The title's template story (shelf.ts): its first chapter and default tone live there. Never shown. */
  story_id: string | null;
}

/**
 * What each title's template says: its default tone, and, once its first chapter and the offer after it are both
 * written, the first sentence and the moment the offer was made (a title is listed from then, not before). `failed` is
 * a first chapter that stopped with an error.
 */
interface Opening {
  tone: string;
  sentence: string | null;
  listedAt: Date | null;
  failed: boolean;
}

async function openings(db: Db, rows: Row[]): Promise<Map<string, Opening>> {
  const ids = rows.flatMap((r) => (r.story_id ? [r.story_id] : []));
  const out = new Map<string, Opening>();
  if (!ids.length) return out;
  // Only the words needed: a start holds the whole plan again, and a chapter all its prose.
  const starts = await db.selectFrom("story_operation").select(["story_id", sql<string | null>`payload->'settings'->>'tone'`.as("tone")]).where("story_id", "in", ids).where("seq", "=", "1").execute();
  const firsts = await db.selectFrom("story_chapter").select(["story_id", "complete", "error", sql<string | null>`paragraphs->>0`.as("opening")]).where("story_id", "in", ids).where("number", "=", 1).where("branch", "=", "").execute();
  const offers = await db.selectFrom("story_operation").select(["story_id", "created_at"]).where("story_id", "in", ids).where("kind", "=", "choice.offer").where(sql<boolean>`payload->'after' = '1'`).orderBy("seq").execute();
  for (const r of rows) {
    if (!r.story_id) continue;
    const tone = starts.find((s) => s.story_id === r.story_id)?.tone;
    const first = firsts.find((c) => c.story_id === r.story_id);
    const offer = offers.find((o) => o.story_id === r.story_id);
    const written = first?.complete ? first.opening : undefined;
    out.set(r.id, {
      tone: tone ?? DEFAULT_TONE,
      sentence: written ? firstSentence(written).trim() : null,
      listedAt: written && offer ? offer.created_at : null,
      failed: Boolean(first?.error) && !first?.complete,
    });
  }
  return out;
}

const gateOf = (w: WorldGate): WorldGate => ({ owner_id: w.owner_id, visibility: w.visibility, share_key: w.share_key, removed_at: w.removed_at });

/** The cloth each of these worlds' books are bound in: its author's choice, else one taken from its look. */
export async function worldCloths(db: Db, worldIds: string[]): Promise<Map<string, Cloth>> {
  const rows = worldIds.length ? await db.selectFrom("world_derived").select(["world_id", "look"]).where("world_id", "in", worldIds).execute() : [];
  const looks = new Map(rows.map((r) => [r.world_id, (r.look as { look?: Parameters<typeof clothOf>[0] } | null)?.look]));
  return new Map(worldIds.map((id) => [id, clothOf(looks.get(id), id)]));
}

/** A title as a browser may hold it: the world without its gate (owner and share key). */
export type PublicTitle = Omit<Title, "world"> & { world: { id: string; name: string; slug: string } };
export const publicTitle = ({ world, ...rest }: Title): PublicTitle => ({ ...rest, world: { id: world.id, name: world.name, slug: world.slug } });

type ReadyWorld = Awaited<ReturnType<typeof readyWorlds>>[number] & {
  /** Stable address word for /w/[world], stored independently of the display name. */
  slug: string;
  cloth: Cloth;
};

/**
 * Backfills missing addresses for ready worlds in their original ready order. Existing addresses on any world remain
 * reserved, including worlds that are not currently ready.
 */
export async function assignAddresses(db: Db): Promise<void> {
  await withAdvisoryLock(db, WORLD_ADDRESS_LOCK, { wait: true }, assignAddressesInTransaction);
}

/**
 * Ready worlds with their stored address words for /w/[world]. Backfill runs only when at least one ready world has no
 * address, so normal reads do not take the assignment lock or do the extra query.
 */
export async function readySlugged(db: Db): Promise<ReadyWorld[]> {
  let worlds = await readyWorlds(db);
  if (worlds.some((world) => world.address === null)) {
    await assignAddresses(db);
    worlds = await readyWorlds(db);
  }
  const cloths = await worldCloths(db, worlds.map((world) => world.id));
  return worlds.flatMap((world) => (world.address === null ? [] : [{ ...world, slug: world.address, cloth: cloths.get(world.id)! }]));
}

/** A ready world's address word, or null if it is not ready. */
export async function worldSlug(db: Db, worldId: string): Promise<string | null> {
  return (await readySlugged(db)).find((w) => w.id === worldId)?.slug ?? null;
}

async function sources(db: Db, worldIds: string[]): Promise<Map<string, { book: string; author: string | null }>> {
  if (!worldIds.length) return new Map();
  const rows = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["world_source.world_id", "work.title", "work.author"])
    .where("world_source.world_id", "in", worldIds)
    .orderBy("world_source.publication_order")
    .orderBy("work.title")
    .execute();
  const first = new Map<string, { book: string; author: string | null }>();
  for (const r of rows) if (!first.has(r.world_id)) first.set(r.world_id, { book: r.title, author: r.author });
  return first;
}

/** What the author decided for a world's titles, as a title is read: their defaults and limits, and each title's own desk entry. */
export interface DeskContext {
  controls: WorldControls;
  desk: Record<string, TitleDesk>;
}

const NO_DESK: DeskContext = { controls: {}, desk: {} };

/**
 * Why a pool row is not a title (no reader sees it), in the author's words, or the title's plan read whole. `waiting` is a row that
 * will be one once its first chapter and offer are written; every other reason is final until someone looks. Nothing here drops a title
 * silently: the title desk shows each reason.
 */
type Reading = { ok: true; plan: StoryPlan; opening: Opening & { listedAt: Date; sentence: string } } | { ok: false; why: string; waiting: boolean };

function reading(row: Row, opening: Opening | undefined): Reading {
  const raw = StoryPlan.safeParse(row.plan);
  const viewpoint = raw.success ? protagonistOf(raw.data) : null;
  if (!raw.success || !viewpoint) return { ok: false, why: "its plan no longer reads as a story plan", waiting: false };
  const plan = personalise(raw.data, viewpoint.name);
  if (!plan?.telling) return { ok: false, why: "its plan does not say how it is told", waiting: false };
  if (!plan.blurb || !plan.stakes) return { ok: false, why: "it has no back-cover words yet", waiting: false };
  const lead = titleLeadProblem(raw.data);
  if (lead) return { ok: false, why: lead, waiting: false };
  if (opening?.failed && !opening.listedAt) return { ok: false, why: "its first chapter failed to write", waiting: false };
  if (!opening?.listedAt || !opening.sentence) return { ok: false, why: "its first chapter and the offer after it are still being written", waiting: true };
  const problem = publicTextProblems(plan, [...publicFields(plan), opening.sentence])[0];
  if (problem) return { ok: false, why: problem.replace(/^the public text of the title /, "its public text "), waiting: false };
  return { ok: true, plan, opening: { ...opening, listedAt: opening.listedAt, sentence: opening.sentence } };
}

/**
 * A pool row as a title, or null if it may not be listed: the plan is not whole, its first chapter and offer are not
 * both written, or its public text repeats what the story keeps for later (headless.ts publicTextProblems). The slug
 * comes from the same personalised title the page shows. The author's back-cover words and default closeness to the book (`ctx`) are what readers see.
 */
function toTitle(row: Row, world: ReadyWorld, source: { book: string; author: string | null } | undefined, opening: Opening | undefined, ctx: DeskContext = NO_DESK): Title | null {
  const read = reading(row, opening);
  if (!read.ok) return null;
  const { plan } = read;
  const desk = ctx.desk[row.id];
  const own = desk?.copy;
  const tags = desk?.tags ?? plan.tags;
  const you = youOf(row.plan);
  const telling = { ...plan.telling!, viewpoints: plan.telling!.viewpoints.map((v) => ({ name: displayCopy(v.name), about: displayCopy(v.about) })) };
  const line = displayCopy(tellingLine(plan.telling!));
  return {
    slug: titleSlug(plan.title, row.id),
    planId: row.id,
    world: { id: world.id, name: world.name, slug: world.slug, gate: gateOf(world) },
    book: source?.book ?? null,
    author: source?.author ?? null,
    title: displayCopy(plan.title),
    hook: displayCopy(plan.hook),
    question: displayCopy(plan.question),
    stakes: displayCopy(own?.stakes ?? plan.stakes!),
    blurb: displayCopy(own?.blurb ?? plan.blurb!),
    cast: plan.cast.map((c) => ({ name: displayCopy(c.name), part: displayCopy(c.part), inWorld: c.worldName !== null })),
    telling,
    tellingLine: line,
    firstSentence: displayCopy(read.opening.sentence),
    defaults: { tone: read.opening.tone, canon: openingCanon(plan.canon, ctx.controls) },
    genre: plan.genre.id as Genre,
    cloth: world.cloth,
    rating: world.rating,
    ...(tags ? { tags } : {}),
    ...(you ? { you } : {}),
    length: plan.length ?? "short",
    chapters: plan.acts.length,
    // Listed from the later of: the plan, its world being ready, and its first chapter and offer being written.
    addedAt: new Date(Math.max(row.created_at.getTime(), world.readyAt.getTime(), read.opening.listedAt.getTime())),
  };
}

/**
 * The closeness a title opens at when the reader chooses none: the author's default where the start takes it for this plan under the
 * firmness, else the first closeness it takes, else the engine's. A plan made to begin after the books end takes only "after".
 */
function openingCanon(planned: Canon | undefined, controls: WorldControls): Canon {
  const allowed = allowedCanons(controls);
  const takes = (canon: Canon) => allowed.includes(canon) && canonToBegin(planned, canon) === canon;
  const author = defaultCanon(controls);
  return author && takes(author) ? author : (allowed.find(takes) ?? DEFAULT_CANON);
}

/**
 * The controls and the desk of each of these worlds, read from a fixed number of queries: the controls each has at its pin
 * (controlsFor; a world never published is read whole, which holds the same operations as its latest seq) and its desk.
 */
async function deskContexts(db: Db, worldIds: string[], pins?: Map<string, number | null>): Promise<Map<string, DeskContext>> {
  const published = pins ?? (await publishedPins(db, worldIds));
  const controls = await controlsAtMany(db, new Map(worldIds.map((id) => [id, published.get(id) ?? null] as const)));
  const desks = await desksOf(db, worldIds);
  return new Map(worldIds.map((id) => [id, { controls: controls.get(id)!, desk: desks.get(id)! }] as const));
}

const REVISION = sql<string>`md5(plan::text)`;
/** Plans held per isolate, by plan id, with the revision each was read at: a plan is read again only once it has changed. */
const PLAN_CACHE_MAX = 1000;
const planCache = new Map<string, { revision: string; plan: unknown }>();

/**
 * The plan of each row: from the cache where it holds the row's revision, else read in one query. A row that has gone by
 * the time its plan is read is left out.
 */
async function withPlans<T extends { id: string; revision: string }>(db: Db, rows: T[]): Promise<(T & { plan: unknown })[]> {
  const found = new Map<string, unknown>();
  const missing: string[] = [];
  for (const r of rows) {
    const held = planCache.get(r.id);
    if (held?.revision === r.revision) found.set(r.id, held.plan);
    else missing.push(r.id);
  }
  if (missing.length) {
    const read = await db.selectFrom("story_plan_pool").select(["id", "plan", REVISION.as("revision")]).where("id", "in", missing).execute();
    for (const r of read) {
      found.set(r.id, r.plan);
      planCache.delete(r.id);
      planCache.set(r.id, { revision: r.revision, plan: r.plan });
      while (planCache.size > PLAN_CACHE_MAX) planCache.delete(planCache.keys().next().value!);
    }
  }
  return rows.flatMap((r) => (found.has(r.id) ? [{ ...r, plan: found.get(r.id) }] : []));
}

/**
 * Free, listed titles in the given ready worlds (in one slot, when given), oldest first. Readers see only those the author
 * has not taken off the list, and, where the world asks for it, approved (`asReaders`); the count that keeps the shelf stocked sees them all.
 */
async function shelf(db: Db, worlds: ReadyWorld[], slot?: ShelfSlot, asReaders = true): Promise<Title[]> {
  if (!worlds.length) return [];
  const pins = await publishedPins(db, worlds.map((w) => w.id));
  const all = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_id", "world_seq", REVISION.as("revision"), "created_at", "story_id"])
    .where("world_id", "in", worlds.map((w) => w.id))
    .where("taken_at", "is", null)
    .where("reader_world_id", "is", null)
    .where(titled)
    .$if(Boolean(slot), (q) => q.where(inSlot(slot!)))
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  // A title planned against another version than the one new stories read is not on the shelf, even before it is retired.
  const fits = publicationCheck(db, pins);
  const fitting = (await Promise.all(all.map(async (r) => ((await fits(r.world_id, r.world_seq)) ? [r] : [])))).flat();
  const rows = await withPlans(db, fitting);
  const byId = new Map(worlds.map((w) => [w.id, w]));
  const from = await sources(db, worlds.map((w) => w.id));
  const opening = await openings(db, rows);
  const ctx = await deskContexts(db, worlds.map((w) => w.id), pins);
  return rows.flatMap((r) => {
    const here = ctx.get(r.world_id)!;
    if (asReaders && !onShelf(here.controls, here.desk[r.id])) return [];
    return toTitle(r, byId.get(r.world_id)!, from.get(r.world_id), opening.get(r.id), here) ?? [];
  });
}

/**
 * How many titles a world has or is about to have, in one slot (a genre and a length, in the default cast policy) when
 * given, else of every kind: those listed, and those planned whose first chapter and offer are still to be written and
 * have not failed. A title that failed, or may not be shown, does not count, so it cannot hold the shelf below its target.
 * Also for a world not yet marked ready, which a seed run fills before its author does.
 */
export async function eligibleTitles(db: Db, worldId: string, slot?: ShelfSlot): Promise<number> {
  const world = (await readySlugged(db)).find((w) => w.id === worldId);
  const named = world ? null : await db.selectFrom("world").select(["name", "address"]).where("id", "=", worldId).executeTakeFirst();
  if (!world && !named) return 0;
  const listed = await shelf(db, [world ?? { id: worldId, name: named!.name, address: named!.address, slug: named!.address ?? "", cloth: clothOf(null, worldId), rating: "teens", readyAt: new Date(0), owner_id: null, visibility: "private", share_key: null, removed_at: null }], slot, false);
  return listed.length + (await titlesAwaitingFirstChapter(db, worldId, slot)).length;
}

export async function titlesInWorld(db: Db, worldId: string): Promise<Title[]> {
  return shelf(db, (await readySlugged(db)).filter((w) => w.id === worldId));
}

/**
 * Whether a pool row can be listed as a title: the title, or why not yet ("writing": its first chapter and offer are
 * still being written) or never ("failed": its world is not ready, its first chapter failed, or its public text may not
 * be shown).
 */
export async function listing(db: Db, row: Row): Promise<{ title: Title } | { not: "writing" | "failed"; why: string }> {
  const world = (await readySlugged(db)).find((w) => w.id === row.world_id);
  if (!world) return { not: "failed", why: "its world is not ready" };
  const opening = (await openings(db, [row])).get(row.id);
  const title = toTitle(row, world, (await sources(db, [world.id])).get(world.id), opening);
  if (title) return { title };
  const read = reading(row, opening);
  return { not: !opening?.listedAt && !opening?.failed && StoryPlan.safeParse(row.plan).success ? "writing" : "failed", why: read.ok ? "it may not be listed" : read.why };
}

/** Where a title stands on its author's desk: on the shelf, taken off it by the author, waiting for the author's approval, still being written, or stopped (with why). */
export type DeskState = "listed" | "unlisted" | "approval" | "writing" | "failed";

export interface DeskRow {
  planId: string;
  state: DeskState;
  /** The title's own name, or a line for a plan that cannot be read. */
  name: string;
  /** Why it is not shown to readers, in the author's words; null on the shelf. */
  why: string | null;
  /** The title as a reader sees it (with the author's back-cover words), once it can be one. */
  title: Title | null;
  /** The back-cover words the plan was written with, which the author's own replace. */
  written: { blurb: string; stakes: string } | null;
  entry: TitleDesk | undefined;
}

/**
 * Every title a world has, as its author's desk shows it: those on the shelf as readers see them, those the author took off it or
 * has yet to approve, and those that are not shown, each with its reason (it was never recorded anywhere: a row that cannot be
 * a title stays a row, and this reads why from the row itself).
 */
export async function deskTitles(db: Db, worldId: string): Promise<DeskRow[]> {
  const world = (await readySlugged(db)).find((w) => w.id === worldId);
  const named = world ? null : await db.selectFrom("world").select(["name", "address"]).where("id", "=", worldId).executeTakeFirst();
  if (!world && !named) return [];
  const here = world ?? { id: worldId, name: named!.name, address: named!.address, slug: named!.address ?? "", cloth: clothOf(null, worldId), rating: "teens" as Rating, readyAt: new Date(0), owner_id: null, visibility: "private" as const, share_key: null, removed_at: null };
  const all = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_id", "world_seq", "plan", "created_at", "story_id"])
    .where("world_id", "=", worldId)
    .where("taken_at", "is", null)
    .where("reader_world_id", "is", null)
    .where(titled)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const fits = publicationCheck(db);
  const rows = (await Promise.all(all.map(async (r) => ((await fits(r.world_id, r.world_seq)) ? [r] : [])))).flat();
  const opening = await openings(db, rows);
  const ctx = (await deskContexts(db, [worldId])).get(worldId)!;
  const source = (await sources(db, [worldId])).get(worldId);
  return rows.map((row): DeskRow => {
    const entry = ctx.desk[row.id];
    const read = reading(row, opening.get(row.id));
    const parsed = StoryPlan.safeParse(row.plan);
    const name = parsed.success ? parsed.data.title : "A title that cannot be read";
    if (!read.ok) return { planId: row.id, state: read.waiting ? "writing" : "failed", name, why: read.why, title: null, written: null, entry };
    const title = toTitle(row, here, source, opening.get(row.id), ctx)!;
    const state: DeskState = entry?.status === "unlisted" ? "unlisted" : onShelf(ctx.controls, entry) ? "listed" : "approval";
    return { planId: row.id, state, name: title.title, why: state === "unlisted" ? "you took it off the shelf" : state === "approval" ? "it waits for your approval" : null, title, written: { blurb: read.plan.blurb!, stakes: read.plan.stakes! }, entry };
  });
}

export type Found = { ok: true; title: Title } | { ok: false; reason: "no-title" | "not-ready" };

/**
 * The title a slug names, resolved by the id part. A slug whose words no longer match the title (it was renamed), a
 * title taken off the shelf and an unknown id are all "no-title"; a title in a world that is not ready is "not-ready".
 */
export async function findTitle(db: Db, slug: string, access: TitleAccess = { readerId: null }): Promise<Found> {
  const id = /-([0-9a-f]{8})$/.exec(slug)?.[1];
  if (!id) return { ok: false, reason: "no-title" };
  // A title planned from a reader's own world is found by that reader alone: for anyone else it is as good as missing.
  const found = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_id", "world_seq", "plan", "created_at", "story_id", "taken_at"])
    .where((eb) => eb(eb.cast<string>("id", "text"), "like", `${id}%`))
    .where(openable)
    .$if(access !== "engine", (q) => q.where(visibleTo((access as { readerId: string | null }).readerId)))
    .execute();
  const fits = publicationCheck(db);
  // A title on the shelf that is stale is not found, even before it is retired; one asked for by a reader is looked at as before.
  const rows = (await Promise.all(found.map(async (r) => (r.taken_at === null && !(await fits(r.world_id, r.world_seq)) ? [] : [r])))).flat();
  const worlds = await readySlugged(db);
  let notReady = false;
  for (const row of rows) {
    const world = worlds.find((w) => w.id === row.world_id);
    // The slug is compared with the title as listed (personalised), so a title with the placeholder in it still matches. A title the author took off the shelf is not found; one a reader asked for is not on the shelf to begin with.
    const here = world && row.taken_at === null ? (await deskContexts(db, [world.id])).get(world.id)! : NO_DESK;
    const hidden = row.taken_at === null && !onShelf(here.controls, here.desk[row.id]);
    const title = world && !hidden ? toTitle(row, world, (await sources(db, [world.id])).get(world.id), (await openings(db, [row])).get(row.id), here) : null;
    if (title?.slug === slug) return { ok: true, title };
    if (!world && StoryPlan.safeParse(row.plan).success) notReady = true;
  }
  return { ok: false, reason: notReady ? "not-ready" : "no-title" };
}

/** Resolves the edition form's terms policy only for the same visible, current title lookup as the back cover. */
export async function titleStartPolicy(db: Db, slug: string, access: TitleAccess = { readerId: null }): Promise<TitleStartPolicy | null> {
  const found = await findTitle(db, slug, access);
  return found.ok ? resolveTitleStartPolicy(db, found.title.planId, access) : null;
}

export async function titleBySlug(db: Db, slug: string, access?: TitleAccess): Promise<Title | null> {
  const found = await findTitle(db, slug, access);
  return found.ok ? found.title : null;
}

/** A saved title is looked up by its stable plan ID, then checked by the same current-slug rules as an opened title. */
export async function titleByPlanId(db: Db, planId: string, access?: TitleAccess): Promise<Title | null> {
  const row = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", planId).executeTakeFirst();
  const parsed = StoryPlan.safeParse(row?.plan);
  if (!parsed.success) return null;
  const viewpoint = protagonistOf(parsed.data);
  if (!viewpoint) return null;
  const plan = personalise(parsed.data, viewpoint.name);
  return plan ? titleBySlug(db, titleSlug(plan.title, planId), access) : null;
}

/** A world's line for readers, as the front page prints it: its published setting, else its summary; null where it has neither. */
export async function worldLine(db: Db, worldId: string): Promise<string | null> {
  const profile = await profileOf(db, worldId);
  return profile?.setting?.text?.trim() || profile?.summary?.text?.trim() || null;
}

type Lines = Record<string, { text?: string } | undefined>;

/**
 * What a world's card and page say of it, as its readers see the world: the version its author published (the snapshot at
 * its pin). A world never published has no version to hold back, and the live projection is that same world, so it is
 * read without making a snapshot of every state the author passes through.
 */
interface Described {
  profile: Lines | undefined;
  /** Each character's or place's sheet lines, by entity id. */
  sheets: () => Promise<Record<string, Lines | undefined>>;
  top: (kind: string, limit: number) => Promise<{ id: string; name: string; description: string }[]>;
}

/** What a world's page reads of its people and places: who they are, how often the book names them and each sheet's summary, without the rest of the world. */
const CAST_PART = sql<{ state: Pick<WorldSnapshot["state"], "entities"> & { sheets: Record<string, Lines | undefined> }; mentions: Record<string, number> }>`(
  select jsonb_build_object(
    'state', jsonb_build_object(
      'entities', coalesce(jsonb_object_agg(e.key, e.value - 'aliases' - 'sourceDivisions'), '{}'),
      'sheets', coalesce(jsonb_object_agg(e.key, jsonb_build_object('summary', state->'state'->'sheets'->e.key->'summary')) filter (where state->'state'->'sheets'->e.key->'summary' is not null), '{}')
    ),
    'mentions', coalesce(jsonb_object_agg(e.key, state->'mentions'->e.key) filter (where state->'mentions'->e.key is not null), '{}')
  )
  from jsonb_each(state->'state'->'entities') e
  where e.value->>'status' = 'active' and e.value->>'kind' in ('character', 'place'))`;

/** The profile alone, read without the rest of the world. */
async function profileOf(db: Db, worldId: string): Promise<Lines | undefined> {
  const pin = await publishedPin(db, worldId);
  if (pin !== null) return snapshotProfile(db, worldId, pin);
  return (await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst())?.profile as Lines | undefined;
}

async function described(db: Db, worldId: string): Promise<Described> {
  const pin = await publishedPin(db, worldId);
  if (pin !== null) {
    const cast = await snapshotPart(db, worldId, pin, "cast", CAST_PART);
    return { profile: await snapshotProfile(db, worldId, pin), sheets: async () => cast.state.sheets, top: async (kind, limit) => topEntities(cast, kind, limit) };
  }
  const profile = (await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst())?.profile as Lines | undefined;
  const sheets = async () => ((await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst())?.sheets ?? {}) as Record<string, Lines | undefined>;
  const top = (kind: string, limit: number) =>
    db
      .selectFrom("entity")
      .select(["id", "name", "description"])
      .where("world_id", "=", worldId)
      .where("status", "=", "active")
      .where("kind", "=", kind)
      .orderBy("mention_count", "desc")
      .orderBy("name")
      .limit(limit)
      .execute();
  return { profile, sheets, top };
}

/** Every title on the shelves of the listed (public) ready worlds. A page that shows tonight's titles and the worlds reads it once and hands it to both. */
export async function listedTitles(db: Db): Promise<Title[]> {
  return shelf(db, (await readySlugged(db)).filter(worldListed));
}

/** The listed (public) ready worlds, oldest ready first, the same for every viewer, each with how many titles wait on its shelf (possibly none) and its author. */
export async function readyWorldsWithTitles(db: Db, listed?: Title[]): Promise<ShelfWorld[]> {
  const worlds = (await readySlugged(db)).filter(worldListed);
  if (!worlds.length) return [];
  const counts = new Map<string, number>();
  for (const t of listed ?? (await shelf(db, worlds))) counts.set(t.world.id, (counts.get(t.world.id) ?? 0) + 1);
  const from = await sources(db, worlds.map((w) => w.id));
  return worlds.map((w) => ({
    id: w.id,
    name: w.name,
    slug: w.slug,
    author: from.get(w.id)?.author ?? null,
    cloth: w.cloth,
    titles: counts.get(w.id) ?? 0,
    rating: w.rating,
  }));
}

const hash = (...parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex");

/** The date in London as 2026-12-09, and the instant that date began there. */
export function nightOf(now: Date): { date: string; startsAt: Date } {
  const parts = (at: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: NIGHT_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at).map((p) => [p.type, p.value]));
  const p = parts(now);
  const date = `${p.year}-${p.month}-${p.day}`;
  // Midnight in London: midnight UTC of that date, less London's offset from UTC then.
  const utcMidnight = Date.parse(`${date}T00:00:00Z`);
  const q = parts(new Date(utcMidnight));
  const offset = Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour, +q.minute, +q.second) - utcMidnight;
  return { date, startsAt: new Date(utcMidnight - offset) };
}

/**
 * Titles for tonight, the same for every reader, and never reshuffled within the night. First come the titles
 * listed before the night began: worlds take turns (in an order the date fixes), each offering its best-ranked title by
 * the date's hash. Titles listed during the night follow in the order they were listed, oldest first.
 * Earlier picks never change; the set only grows.
 */
export async function tonightsTitles(db: Db, now: Date, listed?: Title[]): Promise<Title[]> {
  const { date, startsAt } = nightOf(now);
  const all = (listed ?? (await listedTitles(db))).filter((t) => t.addedAt <= now);
  const ranked = (ts: Title[]) => [...ts].sort((a, b) => (hash(date, a.planId) < hash(date, b.planId) ? -1 : 1));
  const byWorld = new Map<string, Title[]>();
  for (const t of ranked(all.filter((t) => t.addedAt < startsAt))) byWorld.set(t.world.id, [...(byWorld.get(t.world.id) ?? []), t]);
  const order = [...byWorld.keys()].sort((a, b) => (hash(date, a) < hash(date, b) ? -1 : 1));
  const picked: Title[] = [];
  for (let round = 0; ; round++) {
    const turn = order.flatMap((w) => byWorld.get(w)?.[round] ?? []);
    if (!turn.length) break;
    picked.push(...turn);
  }
  const newcomers = all.filter((t) => t.addedAt >= startsAt).sort((a, b) => a.addedAt.getTime() - b.addedAt.getTime() || (a.planId < b.planId ? -1 : 1));
  return [...picked, ...newcomers];
}

/** Another title in the same world: the one after this on the shelf, round again to the first. Null if it is the only one. */
export async function nextTitle(db: Db, worldId: string, exceptSlug: string): Promise<Title | null> {
  const all = await titlesInWorld(db, worldId);
  const at = all.findIndex((t) => t.slug === exceptSlug);
  const others = at < 0 ? all : [...all.slice(at + 1), ...all.slice(0, at)];
  return others[0] ?? null;
}

/** Prefer the next title in the same world; otherwise offer another title from tonight's shelf. */
export async function nextEndingTitle(db: Db, worldId: string, exceptSlug: string, now: Date): Promise<Title | null> {
  const sameWorld = await nextTitle(db, worldId, exceptSlug);
  if (sameWorld) return sameWorld;
  return (await tonightsTitles(db, now)).find((title) => title.slug !== exceptSlug) ?? null;
}

/** The ready world a slug names (the first to be ready, if two worlds slug alike), or null. */
export async function worldBySlug(db: Db, slug: string): Promise<{ id: string; name: string; gate: WorldGate } | null> {
  const world = (await readySlugged(db)).find((w) => w.slug === slug);
  return world ? { id: world.id, name: world.name, gate: gateOf(world) } : null;
}

export interface WorldPage {
  id: string;
  slug: string;
  name: string;
  /** Who may open the world: server only, for the page's own check. */
  gate: WorldGate;
  cloth: Cloth;
  rating: Rating;
  book: string | null;
  author: string | null;
  /** From the world's profile; null where it has none. */
  summary: string | null;
  setting: string | null;
  period: string | null;
  /** The people the book has most of: a name and one public line, never a secret or a part in a plot. */
  people: { name: string; line: string }[];
  places: { name: string; line: string }[];
  titles: Title[];
}

const PEOPLE = 8;
const PLACES = 6;
const LINE_MAX = 220;

/** One line of a sheet: its first sentence, kept short. */
const oneLine = (text: string | undefined) => {
  const line = text ? firstSentence(text.trim()).trim() : "";
  if (!line) return null;
  return line.length <= LINE_MAX ? line : `${line.slice(0, LINE_MAX - 1).replace(/\s+\S*$/, "")}…`;
};

/**
 * What a world's page shows, for a ready world (else null). People and places are the most-mentioned in the book, each
 * with the first sentence of the sheet's summary (its description if it has no sheet), and from sheets only the
 * summary: never secrets, wants or fears.
 */
export async function worldPage(db: Db, worldId: string): Promise<WorldPage | null> {
  const world = (await readySlugged(db)).find((w) => w.id === worldId);
  if (!world) return null;
  const { profile, sheets: sheetsOf, top: topRows } = await described(db, worldId);
  const sheets = await sheetsOf();
  const top = async (kind: string, limit: number) => {
    const rows = await topRows(kind, limit);
    return rows.flatMap((r) => {
      const line = oneLine(sheets[r.id]?.summary?.text) ?? oneLine(r.description);
      return line ? [{ name: r.name, line }] : [];
    });
  };
  const source = (await sources(db, [worldId])).get(worldId);
  return {
    id: worldId,
    slug: world.slug,
    name: world.name,
    gate: gateOf(world),
    cloth: world.cloth,
    rating: world.rating,
    book: source?.book ?? null,
    author: source?.author ?? null,
    summary: profile?.summary?.text?.trim() || null,
    setting: profile?.setting?.text?.trim() || null,
    period: profile?.period?.text?.trim() || null,
    people: await top("character", PEOPLE),
    places: await top("place", PLACES),
    titles: await titlesInWorld(db, worldId),
  };
}
