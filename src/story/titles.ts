// Titles: the shelf readers choose from. A title is a free plan under the novel rules that says how it is told and has a
// blurb and stakes, in a world its author has rated and marked ready. Many readers can open one title: begin copies it
// (pool.ts). Everything here is what a page may show before the first page: nothing from the plan's secrets, clues,
// truth, acts or actions. Server only.
import { createHash } from "node:crypto";
import type { Db } from "@/src/db";
import type { Rating } from "@/src/world/operations";
import { readyWorlds } from "@/src/world/ready";
import { openable, personalise, protagonistOf, titled } from "./pool";
import { DEFAULT_CANON, DEFAULT_TONE, type Canon } from "./terms";
import { StoryPlan, tellingLine, type Telling } from "./plan";
import { firstSentence } from "./view";

/** "Tonight" is the date in London, for every reader wherever they are. */
export const NIGHT_ZONE = "Europe/London";
export const TONIGHT = 3;

export interface Title {
  /** `the-lamplighters-ledger-1a2b3c4d`: the slugified title and the first eight characters of the plan's id. */
  slug: string;
  planId: string;
  world: { id: string; name: string };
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
  genre: "mystery";
  rating: Rating;
  length: "short";
  chapters: 3;
  addedAt: Date;
}

export interface ShelfWorld {
  id: string;
  name: string;
  book: string | null;
  author: string | null;
  /** Titles ready to open. */
  titles: number;
  rating: Rating;
  /** Two lines from the world's profile, either may be null. */
  summary: string | null;
  setting: string | null;
}

const slugWords = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");

/** `the-adventures-of-sherlock-holmes`: a world's name as a path segment, for /w/[world]. */
export const worldSlug = (name: string) => slugWords(name) || "world";

export const titleSlug = (title: string, planId: string) => `${slugWords(title) || "story"}-${planId.replace(/-/g, "").slice(0, 8)}`;

export interface Row {
  id: string;
  world_id: string;
  plan: unknown;
  created_at: Date;
  /** The title's template story (shelf.ts): its first chapter and default tone live there. Never shown. */
  story_id: string | null;
}

/** What each title's template says: its default tone and the first sentence of its first chapter, if written. */
async function openings(db: Db, rows: Row[]): Promise<Map<string, { tone: string; sentence: string | null }>> {
  const ids = rows.flatMap((r) => (r.story_id ? [r.story_id] : []));
  const out = new Map<string, { tone: string; sentence: string | null }>();
  if (!ids.length) return out;
  const starts = await db.selectFrom("story_operation").select(["story_id", "payload"]).where("story_id", "in", ids).where("seq", "=", "1").execute();
  const firsts = await db.selectFrom("story_chapter").select(["story_id", "paragraphs"]).where("story_id", "in", ids).where("number", "=", 1).where("branch", "=", "").where("complete", "=", true).execute();
  for (const r of rows) {
    if (!r.story_id) continue;
    const tone = (starts.find((s) => s.story_id === r.story_id)?.payload as { settings?: { tone?: string } } | undefined)?.settings?.tone;
    const first = (firsts.find((c) => c.story_id === r.story_id)?.paragraphs as string[] | undefined)?.[0];
    out.set(r.id, { tone: tone ?? DEFAULT_TONE, sentence: first ? firstSentence(first).trim() : null });
  }
  return out;
}

type ReadyWorld = Awaited<ReturnType<typeof readyWorlds>>[number];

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

/** A shelf row as a title, or null if the plan is not whole. */
function toTitle(row: Row, world: ReadyWorld, source: { book: string; author: string | null } | undefined, opening: { tone: string; sentence: string | null } | undefined): Title | null {
  const raw = StoryPlan.safeParse(row.plan);
  const viewpoint = raw.success ? protagonistOf(raw.data) : null;
  if (!raw.success || !viewpoint) return null;
  const plan = personalise(raw.data, viewpoint.name);
  if (!plan?.telling || !plan.blurb || !plan.stakes) return null;
  return {
    slug: titleSlug(plan.title, row.id),
    planId: row.id,
    world: { id: world.id, name: world.name },
    book: source?.book ?? null,
    author: source?.author ?? null,
    title: plan.title,
    hook: plan.hook,
    question: plan.question,
    stakes: plan.stakes,
    blurb: plan.blurb,
    cast: plan.cast.map((c) => ({ name: c.name, part: c.part, inWorld: c.worldName !== null })),
    telling: plan.telling,
    tellingLine: tellingLine(plan.telling),
    firstSentence: opening?.sentence ?? null,
    defaults: { tone: opening?.tone ?? DEFAULT_TONE, canon: DEFAULT_CANON },
    genre: "mystery",
    rating: world.rating,
    length: "short",
    chapters: 3,
    addedAt: row.created_at,
  };
}

/** Free titles in the given ready worlds, oldest first. */
async function shelf(db: Db, worlds: ReadyWorld[]): Promise<Title[]> {
  if (!worlds.length) return [];
  const rows = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_id", "plan", "created_at", "story_id"])
    .where("world_id", "in", worlds.map((w) => w.id))
    .where("taken_at", "is", null)
    .where(titled)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const byId = new Map(worlds.map((w) => [w.id, w]));
  const from = await sources(db, worlds.map((w) => w.id));
  const opening = await openings(db, rows);
  return rows.flatMap((r) => toTitle(r, byId.get(r.world_id)!, from.get(r.world_id), opening.get(r.id)) ?? []);
}

export async function titlesInWorld(db: Db, worldId: string): Promise<Title[]> {
  return shelf(db, (await readyWorlds(db)).filter((w) => w.id === worldId));
}

/** A title built from a pool row, or null if the row is not a whole plan or its world is not ready. */
export async function titleFromRow(db: Db, row: Row): Promise<Title | null> {
  const world = (await readyWorlds(db)).find((w) => w.id === row.world_id);
  if (!world) return null;
  return toTitle(row, world, (await sources(db, [world.id])).get(world.id), (await openings(db, [row])).get(row.id));
}

export type Found = { ok: true; title: Title } | { ok: false; reason: "no-title" | "not-ready" };

/**
 * The title a slug names, resolved by the id part. A slug whose words no longer match the title (it was renamed), a
 * title taken off the shelf and an unknown id are all "no-title"; a title in a world that is not ready is "not-ready".
 */
export async function findTitle(db: Db, slug: string): Promise<Found> {
  const id = /-([0-9a-f]{8})$/.exec(slug)?.[1];
  if (!id) return { ok: false, reason: "no-title" };
  const rows = await db
    .selectFrom("story_plan_pool")
    .select(["id", "world_id", "plan", "created_at", "story_id"])
    .where((eb) => eb(eb.cast<string>("id", "text"), "like", `${id}%`))
    .where(openable)
    .execute();
  const worlds = await readyWorlds(db);
  for (const row of rows) {
    const parsed = StoryPlan.safeParse(row.plan);
    if (!parsed.success || titleSlug(parsed.data.title, row.id) !== slug) continue;
    const world = worlds.find((w) => w.id === row.world_id);
    if (!world) return { ok: false, reason: "not-ready" };
    const title = toTitle(row, world, (await sources(db, [world.id])).get(world.id), (await openings(db, [row])).get(row.id));
    if (title) return { ok: true, title };
  }
  return { ok: false, reason: "no-title" };
}

export async function titleBySlug(db: Db, slug: string): Promise<Title | null> {
  const found = await findTitle(db, slug);
  return found.ok ? found.title : null;
}

/** The ready worlds, oldest ready first, each with how many titles wait on its shelf (possibly none) and two lines of its profile. */
export async function readyWorldsWithTitles(db: Db): Promise<ShelfWorld[]> {
  const worlds = await readyWorlds(db);
  if (!worlds.length) return [];
  const ids = worlds.map((w) => w.id);
  const counts = new Map<string, number>();
  for (const t of await shelf(db, worlds)) counts.set(t.world.id, (counts.get(t.world.id) ?? 0) + 1);
  const from = await sources(db, ids);
  const profiles = await db.selectFrom("world_profile").select(["world_id", "profile"]).where("world_id", "in", ids).execute();
  const line = (profile: unknown, field: string) => (profile as Record<string, { text?: string } | undefined> | null)?.[field]?.text?.trim() || null;
  return worlds.map((w) => {
    const profile = profiles.find((p) => p.world_id === w.id)?.profile;
    return {
      id: w.id,
      name: w.name,
      book: from.get(w.id)?.book ?? null,
      author: from.get(w.id)?.author ?? null,
      titles: counts.get(w.id) ?? 0,
      rating: w.rating,
      summary: line(profile, "summary"),
      setting: line(profile, "setting"),
    };
  });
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
 * Three titles for tonight, the same for every reader: a function of the London date and what is on the shelf. Worlds
 * take turns (in an order the date fixes), each offering its best-ranked title by the date's hash. To keep the three
 * from changing as the shelf grows during the night, titles added before the night began are used alone whenever
 * there are enough of them; a title added later joins only when there are not.
 */
export async function tonightsTitles(db: Db, now: Date): Promise<Title[]> {
  const { date, startsAt } = nightOf(now);
  const all = await shelf(db, await readyWorlds(db));
  const before = all.filter((t) => t.addedAt < startsAt);
  const pool = before.length >= TONIGHT ? before : all;
  const ranked = (ts: Title[]) => [...ts].sort((a, b) => (hash(date, a.planId) < hash(date, b.planId) ? -1 : 1));
  const byWorld = new Map<string, Title[]>();
  for (const t of ranked(pool)) byWorld.set(t.world.id, [...(byWorld.get(t.world.id) ?? []), t]);
  const order = [...byWorld.keys()].sort((a, b) => (hash(date, a) < hash(date, b) ? -1 : 1));
  const picked: Title[] = [];
  for (let round = 0; picked.length < TONIGHT; round++) {
    const turn = order.flatMap((w) => byWorld.get(w)?.[round] ?? []);
    if (!turn.length) break;
    picked.push(...turn.slice(0, TONIGHT - picked.length));
  }
  return picked;
}

/** Another title in the same world: the one after this on the shelf, round again to the first. Null if it is the only one. */
export async function nextTitle(db: Db, worldId: string, exceptSlug: string): Promise<Title | null> {
  const all = await titlesInWorld(db, worldId);
  const at = all.findIndex((t) => t.slug === exceptSlug);
  const others = at < 0 ? all : [...all.slice(at + 1), ...all.slice(0, at)];
  return others[0] ?? null;
}

/** The ready world a slug names (the first to be ready, if two worlds slug alike), or null. */
export async function worldBySlug(db: Db, slug: string): Promise<{ id: string; name: string } | null> {
  const world = (await readyWorlds(db)).find((w) => worldSlug(w.name) === slug);
  return world ? { id: world.id, name: world.name } : null;
}

export interface WorldPage {
  id: string;
  slug: string;
  name: string;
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
  const world = (await readyWorlds(db)).find((w) => w.id === worldId);
  if (!world) return null;
  const profile = (await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst())?.profile as Record<string, { text?: string } | undefined> | undefined;
  const sheets = ((await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst())?.sheets ?? {}) as Record<string, Record<string, { text?: string } | undefined> | undefined>;
  const top = async (kind: string, limit: number) => {
    const rows = await db
      .selectFrom("entity")
      .select(["id", "name", "description"])
      .where("world_id", "=", worldId)
      .where("status", "=", "active")
      .where("kind", "=", kind)
      .orderBy("mention_count", "desc")
      .orderBy("name")
      .limit(limit)
      .execute();
    return rows.flatMap((r) => {
      const line = oneLine(sheets[r.id]?.summary?.text) ?? oneLine(r.description);
      return line ? [{ name: r.name, line }] : [];
    });
  };
  const source = (await sources(db, [worldId])).get(worldId);
  return {
    id: worldId,
    slug: worldSlug(world.name),
    name: world.name,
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
