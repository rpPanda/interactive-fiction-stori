// A story an author asks for from a premise of their own: a candidate for their world, private until they publish it. The
// request is a row in author_story, never in story_plan_pool, so it is not on the shelf, not counted and not begun by a reader.
// Planning and writing are paid work and run in service.ts (advanceAuthorStory). Every export here takes a world the caller has
// checked the author may use (requireWorld, "edit" or "spend", in the action); nothing here lists candidates for anyone else.
// A run holds a candidate by a claim (claimCandidate) with a token. Every write a run makes names that token and an unexpired
// lease, so a run that has lost its lease, or whose claim a later run took over, changes nothing.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { sql } from "kysely";
import { z } from "zod";
import { checkText } from "@/src/agents";
import type { Kit } from "@/lib/kit";
import { knownGenre, WORLDS, type Genre, type WorldId } from "@/lib/catalogue";
import { selectedIllustrationChapterNumbers } from "@/lib/experience-art";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { resolveReadingExperience, validateReadingExperience, type ReadingExperienceIssue, type ReadingExperienceV1, type ReadingExperienceValidation } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { memoryArtLive } from "@/src/art/memory-draw";
import { loggedKitAt, NEUTRAL_KIT } from "@/src/looks/current";
import { builderWorldFor } from "@/src/looks/world";
import { rightsRefusal, unconfirmedSources } from "@/src/publishing/rights";
import type { Viewer } from "@/src/publishing/visibility";
import { allowedCanons, defaultCanon } from "@/src/world/controls";
import { controlsAt } from "@/src/world/controls-read";
import { pinFor } from "@/src/world/snapshot";
import { worldIsReady } from "./ask";
import { writeChapter } from "./telling/write";
import { prepare } from "./play";
import { lockReadyWorld, planFitsPublication, personalise, protagonistOf } from "./pool";
import { StoryPlan } from "./plan";
import { createStoryIn, loadStoryOperations } from "./store";
import { allowedGenres } from "./genres";
import { DEFAULT_TONE, TONES, type Tone } from "./terms";
import type { Settings } from "./state";
import { plateForAuthorCandidate } from "@/src/plates";
import { styleAt } from "@/src/plates/style";
import { freezeTitleExperience, readTitleExperience, saveCandidateExperience } from "./experience";

export const AUTHOR_PREMISE_MAX = 300;
/** Tries for one candidate, planning and writing alike: a try that fails is tried again while one is left, then the candidate is failed. */
export const AUTHOR_ATTEMPTS = 2;
export const STALE_PIN = "the world was published again with changes since this story was asked for; ask again";
export const PLAN_FAILED = "the plan could not be made";
export const OPENING_FAILED = "the first chapter could not be written";

/** A premise is one line of plain text, bounded: it is data in every prompt (planner.ts premiseText), never instructions. */
export const AuthorPremise = z
  .string()
  .trim()
  .min(1)
  .max(AUTHOR_PREMISE_MAX)
  .refine((premise) => !/[\r\n]/.test(premise), "one line");

/** The author's pick for one story: a genre the world offers, and a tone for this story alone. Left out, the world's first genre and the world's own tone. */
export const AuthorChoice = z.object({
  genre: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/)
    .optional(),
  tone: z.enum(TONES).optional(),
});

export type AuthorStoryRequest = { ok: true; id: string; fresh: boolean } | { ok: false; reason: "premise" | "choice" | "not-ready" | "busy" };

/**
 * Asks for a candidate story in a ready world from the author's premise. The same request key is the same request, whatever
 * has happened since. Refused when the premise is not one bounded line of plain text, when the genre or tone is not one the
 * world offers, when the world is not ready, or while another candidate in the world is still being planned or written (one at
 * a time, so a retry storm cannot spend the budget). The request keeps the world's pin at the time: a plan is kept only while
 * the world still fits that version (keepCandidatePlan).
 */
export async function requestAuthorStory(db: Db, worldId: string, authorId: string, requestKey: string, premise: string, choice: { genre?: string; tone?: string } = {}, viewer?: Viewer): Promise<AuthorStoryRequest> {
  const parsed = AuthorPremise.safeParse(premise);
  if (!parsed.success || checkText(parsed.data).length) return { ok: false, reason: "premise" };
  const picked = AuthorChoice.safeParse(choice);
  if (!picked.success) return { ok: false, reason: "choice" };
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${`edition-of-one:author-story:${worldId}`}))`.execute(trx);
    const earlier = await trx.selectFrom("author_story").select("id").where("world_id", "=", worldId).where("request_key", "=", requestKey).executeTakeFirst();
    if (earlier) return { ok: true as const, id: earlier.id, fresh: false };
    if (!(await lockReadyWorld(trx, worldId, viewer))) return { ok: false as const, reason: "not-ready" as const };
    const active = await trx.selectFrom("author_story").select("id").where("world_id", "=", worldId).where("state", "in", ["planning", "writing"]).executeTakeFirst();
    if (active) return { ok: false as const, reason: "busy" as const };
    const genres = await allowedGenres(trx, worldId);
    const genre = picked.data.genre ?? genres[0] ?? "";
    if (!genres.includes(genre)) return { ok: false as const, reason: "choice" as const };
    const id = randomUUID();
    await trx
      .insertInto("author_story")
      .values({ id, world_id: worldId, author_id: authorId, request_key: requestKey, premise: parsed.data, genre, tone: picked.data.tone ?? null, world_seq: await pinFor(trx, worldId) })
      .execute();
    return { ok: true as const, id, fresh: true };
  });
}

export interface CandidateRow {
  id: string;
  world_id: string;
  author_id: string | null;
  premise: string;
  state: "planning" | "writing" | "ready" | "failed";
  world_seq: number | string;
  plan: unknown;
  story_id: string | null;
  attempts: number;
  published_at: Date | null;
  genre: string;
  tone: Tone | null;
}

export const candidateRow = (db: Db, id: string) =>
  db
    .selectFrom("author_story")
    .select(["id", "world_id", "author_id", "premise", "state", "world_seq", "plan", "story_id", "attempts", "published_at", "genre", "tone"])
    .where("id", "=", id)
    .executeTakeFirst() as Promise<CandidateRow | undefined>;

/** How long a run may hold a candidate. A run that stops without letting go loses the claim once this has passed. */
const LEASE = sql<Date>`now() + interval '15 minutes'`;
const NOW = sql<Date>`now()`;

/** A run's claim on one candidate. The token is its fence: a write that does not name it, under an unexpired lease, does nothing. */
export interface Claim {
  id: string;
  token: string;
}

/**
 * Takes a candidate for one run of paid work, so two runs (a queue's redelivery, a second send) never plan or write it at once.
 * Null when another run holds an unexpired claim, or the candidate is no longer planning or writing.
 */
export async function claimCandidate(db: Db, id: string): Promise<Claim | null> {
  const token = randomUUID();
  const row = await db
    .updateTable("author_story")
    .set({ claimed_until: LEASE, claim_token: token })
    .where("id", "=", id)
    .where("state", "in", ["planning", "writing"])
    .where((eb) => eb.or([eb("claimed_until", "is", null), eb("claimed_until", "<", NOW)]))
    .returning("id")
    .executeTakeFirst();
  return row ? { id, token } : null;
}

/** Whether the run still holds the candidate: its lease has not lapsed, and no later run has taken it. */
export async function holdsClaim(db: Db, claim: Claim): Promise<boolean> {
  const row = await db.selectFrom("author_story").select("id").where("id", "=", claim.id).where("claim_token", "=", claim.token).where("claimed_until", ">", NOW).executeTakeFirst();
  return row !== undefined;
}

/** Lets go of the claim. Only the run that holds the token clears it, so a lost run cannot clear a later run's claim. */
export async function releaseCandidate(db: Db, claim: Claim): Promise<void> {
  await db.updateTable("author_story").set({ claimed_until: null, claim_token: null }).where("id", "=", claim.id).where("claim_token", "=", claim.token).execute();
}

/** The candidates of a world whose run was lost: still planning or writing, held by no run, and untouched for two minutes. */
export async function stalledCandidates(db: Db, worldId: string): Promise<string[]> {
  const rows = await db
    .selectFrom("author_story")
    .select("id")
    .where("world_id", "=", worldId)
    .where("state", "in", ["planning", "writing"])
    .where((eb) => eb.or([eb("claimed_until", "is", null), eb("claimed_until", "<", NOW)]))
    .where("updated_at", "<", sql<Date>`now() - interval '2 minutes'`)
    .execute();
  return rows.map((row) => row.id);
}

/** Why a candidate cannot be planned or written now, or null: the world must still be ready, and must still fit the pin it was asked at. */
export async function candidateProblem(db: Db, row: Pick<CandidateRow, "world_id" | "world_seq">): Promise<string | null> {
  if (!(await worldIsReady(db, row.world_id))) return "the world is no longer ready for a story";
  if (!(await planFitsPublication(db, row.world_id, row.world_seq))) return STALE_PIN;
  return null;
}

/** Counts a planning try under the claim, and returns how many there have been; null when the run no longer holds it, so nothing is planned. */
export async function startTry(db: Db, claim: Claim): Promise<number | null> {
  const row = await db
    .updateTable("author_story")
    .set({ attempts: sql`attempts + 1`, updated_at: sql`now()` })
    .where("id", "=", claim.id)
    .where("state", "=", "planning")
    .where("claim_token", "=", claim.token)
    .where("claimed_until", ">", NOW)
    .returning("attempts")
    .executeTakeFirst();
  return row?.attempts ?? null;
}

/**
 * A planning try under the claim that did not produce a plan: the candidate may be tried again while tries are left (it stays
 * planning, with why), else it is failed. Returns true only when it may be tried again; false when it failed or the claim is lost.
 */
export async function missedTry(db: Db, claim: Claim, tries: number, problems: string[]): Promise<boolean> {
  const again = tries < AUTHOR_ATTEMPTS;
  const row = await db
    .updateTable("author_story")
    .set({ problems: JSON.stringify(problems), ...(again ? {} : { state: "failed" }), updated_at: sql`now()` })
    .where("id", "=", claim.id)
    .where("state", "=", "planning")
    .where("claim_token", "=", claim.token)
    .where("claimed_until", ">", NOW)
    .returning("id")
    .executeTakeFirst();
  return row !== undefined && again;
}

/**
 * A run that threw, rather than a planner's answer (a database blip, a network error). A planning run's try was counted when it
 * began; a writing run takes one here. While one is left the candidate is kept for a retry (the caller rethrows, and the queue or
 * the scheduled recovery runs it again). With none left it is failed, if the run still holds it, with why its stage failed. Returns true only when it may be tried again.
 */
export async function thrownTry(db: Db, claim: Claim): Promise<boolean> {
  const took = await db
    .updateTable("author_story")
    .set({ attempts: sql`attempts + 1`, updated_at: sql`now()` })
    .where("id", "=", claim.id)
    .where("state", "=", "writing")
    .where("attempts", "<", AUTHOR_ATTEMPTS)
    .where("claim_token", "=", claim.token)
    .where("claimed_until", ">", NOW)
    .returning("id")
    .executeTakeFirst();
  if (took) return true;
  const stage = await candidateRow(db, claim.id);
  const failed = await db
    .updateTable("author_story")
    .set({ state: "failed", problems: JSON.stringify([stage?.state === "planning" ? PLAN_FAILED : OPENING_FAILED]), updated_at: sql`now()` })
    .where("id", "=", claim.id)
    .where("state", "in", ["planning", "writing"])
    .where("attempts", ">=", AUTHOR_ATTEMPTS)
    .where("claim_token", "=", claim.token)
    .where("claimed_until", ">", NOW)
    .returning("id")
    .executeTakeFirst();
  return failed === undefined;
}

/** Fails the candidate, if the run still holds it. Returns whether it did. */
export async function failCandidate(db: Db, claim: Claim, problems: string[]): Promise<boolean> {
  const row = await db
    .updateTable("author_story")
    .set({ state: "failed", problems: JSON.stringify(problems), updated_at: sql`now()` })
    .where("id", "=", claim.id)
    .where("state", "in", ["planning", "writing"])
    .where("claim_token", "=", claim.token)
    .where("claimed_until", ">", NOW)
    .returning("id")
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * Keeps the plan made for a candidate under the claim, under the world's row lock in share mode (as keepPlan does): "lost" when
 * the run no longer holds the candidate (nothing is written); "stale", and the candidate failed, when the world no longer fits
 * the version the candidate was asked at; else "kept", against the version the plan was made at, to wait to be written.
 */
export async function keepCandidatePlan(db: Db, claim: Claim, worldId: string, plan: StoryPlan, pin: number): Promise<"kept" | "stale" | "lost"> {
  return db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forShare().executeTakeFirst();
    const row = await trx
      .selectFrom("author_story")
      .select("world_seq")
      .where("id", "=", claim.id)
      .where("state", "=", "planning")
      .where("claim_token", "=", claim.token)
      .where("claimed_until", ">", NOW)
      .forUpdate()
      .executeTakeFirst();
    if (!row) return "lost" as const;
    if (!(await planFitsPublication(trx, worldId, row.world_seq))) {
      await trx.updateTable("author_story").set({ state: "failed", problems: JSON.stringify([STALE_PIN]), updated_at: sql`now()` }).where("id", "=", claim.id).where("claim_token", "=", claim.token).execute();
      return "stale" as const;
    }
    await trx
      .updateTable("author_story")
      .set({ state: "writing", plan: JSON.stringify(plan), world_seq: pin, problems: null, updated_at: sql`now()` })
      .where("id", "=", claim.id)
      .where("claim_token", "=", claim.token)
      .execute();
    return "kept" as const;
  });
}

/**
 * The template story of a candidate (the one a shelf title has, made the same way, shelf.ts), created once: the placeholder
 * protagonist is named for the plan's viewpoint and the world's defaults are the author's. Null when the run no longer holds it.
 */
async function templateStoryOf(db: Db, claim: Claim): Promise<string | null> {
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${`edition-of-one:author-story-template:${claim.id}`}))`.execute(trx);
    const current = await trx
      .selectFrom("author_story")
      .select(["world_id", "world_seq", "plan", "story_id", "state", "tone"])
      .where("id", "=", claim.id)
      .where("claim_token", "=", claim.token)
      .where("claimed_until", ">", NOW)
      .forUpdate()
      .executeTakeFirst();
    if (!current || current.state !== "writing" || !current.plan) return null;
    if (current.story_id) return current.story_id;
    const parsed = StoryPlan.safeParse(current.plan);
    const viewpoint = parsed.success ? protagonistOf(parsed.data) : null;
    const plan = viewpoint && personalise(current.plan, viewpoint.name);
    if (!plan || !viewpoint) return null;
    const controls = await controlsAt(trx, current.world_id, current.world_seq);
    const own = plan.canon === "after" ? "after" : defaultCanon(controls);
    const settings: Settings = {
      protagonist: { name: viewpoint.name, about: viewpoint.about },
      tone: (current.tone as Tone | null) ?? controls.tone ?? DEFAULT_TONE,
      person: plan.telling?.person ?? "third",
      ...(own && allowedCanons(controls).includes(own) ? { canon: own } : {}),
      ...(plan.castPolicy ? { cast: plan.castPolicy } : {}),
      ...(plan.seat ? { seat: plan.seat } : {}),
      outputCheck: true,
    };
    const storyId = await createStoryIn(trx, current.world_id, { kind: "story.start", plan, settings }, "shelf", current.world_seq);
    await trx.updateTable("author_story").set({ story_id: storyId, updated_at: sql`now()` }).where("id", "=", claim.id).where("claim_token", "=", claim.token).execute();
    return storyId;
  });
}

const OPENING_UNCHECKED = "the first chapter was not checked";

interface CandidateOpening {
  chapter: { complete: boolean; error: string | null; gate: string | null } | undefined;
  hasParagraphs: boolean;
  outputCheck: boolean;
  firstOffer: boolean;
}

async function candidateOpening(db: Db, storyId: string): Promise<CandidateOpening> {
  const [chapter, operations] = await Promise.all([
    db
      .selectFrom("story_chapter")
      .select(["complete", "error", "gate", "paragraphs"])
      .where("story_id", "=", storyId)
      .where("number", "=", 1)
      .where("branch", "=", "")
      .executeTakeFirst(),
    loadStoryOperations(db, storyId),
  ]);
  const start = operations.find((operation) => operation.body.kind === "story.start")?.body;
  return {
    chapter,
    hasParagraphs: Array.isArray(chapter?.paragraphs) && chapter.paragraphs.some((paragraph) => typeof paragraph === "string" && paragraph.trim().length > 0),
    outputCheck: start?.kind === "story.start" && start.settings.outputCheck === true,
    firstOffer: operations.some((operation) => operation.body.kind === "choice.offer" && operation.body.after === 1),
  };
}

function openingWasReleased(opening: CandidateOpening): boolean {
  return Boolean(opening.outputCheck && opening.chapter?.complete && opening.chapter.error === null && opening.chapter.gate === "released" && opening.hasParagraphs);
}

function openingFailure(opening: CandidateOpening): string | null {
  if (!opening.outputCheck) return OPENING_UNCHECKED;
  if (opening.chapter && opening.chapter.error !== null) return OPENING_FAILED;
  if (opening.chapter?.complete && (opening.chapter.gate !== "released" || !opening.hasParagraphs)) {
    return opening.chapter.gate === null ? OPENING_UNCHECKED : OPENING_FAILED;
  }
  return null;
}

/**
 * Writes a candidate's first chapter and the offer after it, then marks it ready. Paid work: the caller holds the budget, and each
 * paid call is made only while the run still holds the claim, so a run that has lost it stops and writes nothing more. A chapter
 * is ready only when its checked opening and first offer are both stored; a resolved write call is not evidence of either.
 */
export async function writeCandidate(db: Db, claim: Claim): Promise<void> {
  const storyId = await templateStoryOf(db, claim);
  if (!storyId || !(await holdsClaim(db, claim))) return;
  let opening = await candidateOpening(db, storyId);
  const problem = openingFailure(opening);
  if (problem) {
    await failCandidate(db, claim, [problem]);
    return;
  }
  await prepare(db, storyId);
  if (!openingWasReleased(opening)) {
    if (!(await holdsClaim(db, claim))) return;
    await writeChapter(db, { storyId, number: 1, branch: "" });
    opening = await candidateOpening(db, storyId);
    const failed = openingFailure(opening);
    if (failed) {
      await failCandidate(db, claim, [failed]);
      return;
    }
    if (!openingWasReleased(opening)) return;
  }
  if (!(await holdsClaim(db, claim))) return;
  await prepare(db, storyId);
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("author_story")
      .select("story_id")
      .where("id", "=", claim.id)
      .where("state", "=", "writing")
      .where("claim_token", "=", claim.token)
      .where("claimed_until", ">", NOW)
      .forUpdate()
      .executeTakeFirst();
    if (!current?.story_id) return;
    const verified = await candidateOpening(trx, current.story_id);
    const failed = openingFailure(verified);
    if (failed) {
      await failCandidate(trx, claim, [failed]);
      return;
    }
    if (!openingWasReleased(verified) || !verified.firstOffer) return;
    await trx
      .updateTable("author_story")
      .set({ state: "ready", updated_at: sql`now()` })
      .where("id", "=", claim.id)
      .where("state", "=", "writing")
      .where("claim_token", "=", claim.token)
      .where("claimed_until", ">", NOW)
      .execute();
  });
}

/**
 * The kit a story pinned at `seq` is read in: the kit the world's log records there, else the sample kit of the book the world was
 * built from, else plain paper. The chain currentKitForWorld reads, without its time limit, which a publication must not take.
 */
async function worldKitAt(db: Db, worldId: string, seq: number | string): Promise<Kit> {
  const logged = await loggedKitAt(db, worldId, Number(seq));
  if (logged) return logged;
  for (const world of Object.keys(WORLDS) as WorldId[]) if ((await builderWorldFor(db, world, worldId))?.id === worldId) return PUBLISHED_KITS[world];
  return NEUTRAL_KIT;
}

/** Selectable chapter numbers come from the candidate's pinned image style and the server-only memory-art switch. */
async function selectedIllustrationChaptersAt(db: Db, worldId: string, seq: number | string, plannedChapters: number): Promise<number[]> {
  const style = await styleAt(db, worldId, seq);
  return selectedIllustrationChapterNumbers(plannedChapters, style.kinds, memoryArtLive());
}

/** A draft saved as the world's own look, which takes the world's kit at the pin. */
function isWorldDraft(input: unknown): input is { source: "world" } {
  return typeof input === "object" && input !== null && (input as { source?: unknown }).source === "world";
}

/** A world draft wears the world's kit at the pin, whatever kit was stored or sent; any other draft keeps its own. */
function wearingWorldKit(input: unknown, worldKit: Kit): unknown {
  return isWorldDraft(input) ? { ...input, kit: worldKit } : input;
}

/**
 * A draft as a title may wear it: valid for the plan's chapters, built on the world's own look (its name, plate, image style and
 * cover), and, when the current allowed chapter list is supplied, within that list.
 */
function checkExperience(
  input: unknown,
  plannedChapters: number,
  worldKit: Kit,
  selectedChapters?: readonly number[],
): ReadingExperienceValidation {
  const checked = validateReadingExperience(wearingWorldKit(input, worldKit), { plannedChapters });
  if (!checked.success) return checked;
  const { kit, interior } = checked.value;
  const errors: ReadingExperienceIssue[] = [];
  if (kit.name !== worldKit.name) errors.push({ field: "kit.name", message: "The world's look name cannot change in a story." });
  if (!isDeepStrictEqual(kit.plate, worldKit.plate)) errors.push({ field: "kit.plate", message: "The world's plate direction cannot change in a story." });
  if (kit.pictures.style !== worldKit.pictures.style) errors.push({ field: "kit.pictures.style", message: "The world's image style cannot change in a story." });
  if (kit.pictures.cover !== worldKit.pictures.cover) errors.push({ field: "kit.pictures.cover", message: "The world's cover treatment cannot change in a story." });
  if (interior === "selected" && selectedChapters !== undefined) {
    if (selectedChapters.length === 0) {
      errors.push({ field: "interior", message: "Selected illustrations are not available for this story." });
    } else if (!checked.value.chapters.every((chapter) => selectedChapters.includes(chapter))) {
      errors.push({ field: "chapters", message: "Selected chapter illustrations are not available for this story." });
    }
  }
  return errors.length ? { success: false, errors } : checked;
}

type Snapshot =
  | { ok: true; experience: ReadingExperienceV1 | null }
  | { ok: false; reason: "experience-invalid" | "experience-unavailable" };

/**
 * What a publication freezes, checked against the plan and the world's kit at the pin. A custom draft must check. With nothing
 * saved, or a world draft, the world's own snapshot is frozen when it checks; when it does not (an old pinned kit that fails the save
 * floor), the title publishes with no snapshot, as legacy titles do, and a world draft's own settings must still check.
 */
function snapshotToFreeze(
  saved: unknown,
  revision: number,
  { worldKit, genre, plannedChapters, selectedChapters }: { worldKit: Kit; genre: Genre; plannedChapters: number; selectedChapters: readonly number[] },
): Snapshot {
  const check = (input: unknown): Snapshot => {
    const checked = checkExperience(input, plannedChapters, worldKit, selectedChapters);
    if (checked.success) return { ok: true, experience: checked.value };
    const structural = checkExperience(input, plannedChapters, worldKit);
    if (structural.success && structural.value.interior === "selected") return { ok: false, reason: "experience-unavailable" };
    return { ok: false, reason: "experience-invalid" };
  };
  if (saved !== null && !isWorldDraft(saved)) return check(saved);
  if (saved === null && revision !== 0) return { ok: false, reason: "experience-invalid" };
  const inherited = check(resolveReadingExperience(null, { worldKit, genre, plannedChapters }).experience);
  if (!inherited.ok) return { ok: true, experience: null };
  return saved === null ? inherited : check(saved);
}

/** What an author sees of a candidate's reading experience: its title and chapters, the world's kit at its pin, and its saved or frozen experience. */
export interface AuthorExperienceView {
  id: string;
  title: string;
  genre: Genre;
  /** The chapters the plan has; a selected illustration may name only the nonfinal ones. */
  plannedChapters: number;
  /** Nonfinal chapter numbers the author may select, empty unless the pinned style and server switch allow memory art. */
  selectedIllustrationChapters: number[];
  /** The kit the world records at the candidate's pin: what the title wears unless the author customizes it. */
  worldKit: Kit;
  /** The saved draft or frozen title experience; `unavailable` reflects current options, not corruption. */
  saved: { experience: ReadingExperienceV1 | null; revision: number; damaged: boolean; unavailable: boolean };
  /** Why an unpublished candidate cannot be changed or published; null when it can, or is already published. */
  readOnlyReason: string | null;
}

/** One candidate of the world, as its author may see its reading experience. Nothing is found for another world's candidate. */
export async function authorExperience(db: Db, worldId: string, id: string): Promise<AuthorExperienceView | null> {
  const row = await db
    .selectFrom("author_story")
    .select(["state", "plan", "world_seq", "genre", "published_at", "pool_id", "experience", "experience_revision"])
    .where("id", "=", id)
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  const plan = row ? StoryPlan.safeParse(row.plan) : null;
  if (!row || !plan?.success) return null;
  const plannedChapters = plan.data.acts.length;
  const [worldKit, selectedChapters] = await Promise.all([
    worldKitAt(db, worldId, row.world_seq),
    row.published_at === null ? selectedIllustrationChaptersAt(db, worldId, row.world_seq, plannedChapters) : Promise.resolve<number[]>([]),
  ]);
  let savedInput: unknown = row.experience;
  if (row.published_at !== null) {
    savedInput = row.pool_id ? await db.transaction().execute((trx) => readTitleExperience(trx, row.pool_id!)) : null;
  }
  const draft = savedInput === null ? null : checkExperience(savedInput, plannedChapters, worldKit);
  const unavailable =
    row.published_at === null &&
    draft?.success === true &&
    draft.value.interior === "selected" &&
    (selectedChapters.length === 0 || !draft.value.chapters.every((chapter) => selectedChapters.includes(chapter)));
  let readOnlyReason: string | null = null;
  if (row.published_at === null) {
    if (row.state !== "ready") {
      readOnlyReason = "This story is not ready for the shelf. Its reading experience remains visible, but cannot be changed or published.";
    } else if (!(await worldIsReady(db, worldId))) {
      readOnlyReason = "This world is not open to new stories. Its reading experience remains visible, but cannot be changed or published.";
    } else if (!(await planFitsPublication(db, worldId, row.world_seq))) {
      readOnlyReason = "The world changed after this story was planned. Its reading experience remains visible, but cannot be changed or published; ask for a new story to use the current version.";
    } else {
      const unconfirmed = await unconfirmedSources(db, worldId);
      if (unconfirmed.length) {
        readOnlyReason = `${rightsRefusal(unconfirmed)} This story cannot be changed or published until then.`;
      }
    }
  }
  return {
    id,
    title: plan.data.title,
    genre: knownGenre(row.genre),
    plannedChapters,
    selectedIllustrationChapters: selectedChapters,
    worldKit,
    saved: {
      experience: draft?.success ? draft.value : null,
      revision: row.experience_revision,
      damaged: draft !== null && !draft.success,
      unavailable,
    },
    readOnlyReason,
  };
}

export type SaveAuthorExperienceResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "missing" | "not-ready" | "world-closed" | "published" | "world-changed" | "rights" | "stale" }
  | { ok: false; reason: "invalid"; errors: ReadingExperienceIssue[] };

/**
 * Saves a candidate's reading experience at the revision its author last loaded. Only a ready candidate, not yet on the shelf, in a
 * world still open for a story whose pin still fits and whose books have confirmed rights takes a save; a stale revision or a draft
 * that does not check is refused, and nothing is written.
 */
export async function saveAuthorExperience(db: Db, worldId: string, id: string, expectedRevision: number, input: unknown): Promise<SaveAuthorExperienceResult> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom("author_story")
      .select(["state", "plan", "world_seq", "published_at", "experience_revision"])
      .where("id", "=", id)
      .where("world_id", "=", worldId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) return { ok: false as const, reason: "missing" as const };
    if (row.published_at) return { ok: false as const, reason: "published" as const };
    const plan = StoryPlan.safeParse(row.plan);
    if (row.state !== "ready" || !plan.success) return { ok: false as const, reason: "not-ready" as const };
    if (!(await lockReadyWorld(trx, worldId))) return { ok: false as const, reason: "world-closed" as const };
    if (!(await planFitsPublication(trx, worldId, row.world_seq))) return { ok: false as const, reason: "world-changed" as const };
    if ((await unconfirmedSources(trx, worldId)).length) return { ok: false as const, reason: "rights" as const };
    if (row.experience_revision !== expectedRevision) return { ok: false as const, reason: "stale" as const };
    const plannedChapters = plan.data.acts.length;
    const [worldKit, selectedChapters] = await Promise.all([
      worldKitAt(trx, worldId, row.world_seq),
      selectedIllustrationChaptersAt(trx, worldId, row.world_seq, plannedChapters),
    ]);
    const checked = checkExperience(input, plannedChapters, worldKit, selectedChapters);
    if (!checked.success) return { ok: false as const, reason: "invalid" as const, errors: checked.errors };
    return saveCandidateExperience(trx, id, expectedRevision, checked.value, plannedChapters);
  });
}

type PublishResult =
  | { ok: true; poolId: string }
  | { ok: false; reason: "missing" | "not-ready" | "world-closed" | "rights" | "stale" | "published" | "cover-missing" | "cover-conflict" | "draw-in-progress" | "experience-stale" | "experience-invalid" | "experience-unavailable" };

/**
 * Puts a ready candidate on the shelf, the author's explicit act: one story_plan_pool row, free and counted like any title, with
 * the candidate's plan and template. Refused when the world is no longer ready, or no longer fits the version the candidate was
 * asked at (the candidate is then failed, not kept). Only the candidate's own world is read, so a stray id finds nothing.
 * `expectedExperienceRevision` is the saved draft's revision the author published from; left out it is 0, no draft. A draft saved
 * since then, or one not saved at all while a revision exists, is refused rather than published in its place.
 */
export async function publishCandidate(db: Db, worldId: string, id: string, includeCover: boolean, expectedExperienceRevision = 0): Promise<PublishResult> {
  // The publish lock as withAdvisoryLock takes it, in a transaction the reading experience helpers can take.
  const result = await db.transaction().execute(async (trx) => {
    if (!(await sql<{ ok: boolean }>`select pg_try_advisory_xact_lock(hashtext(${"edition-of-one:plates"})) as ok`.execute(trx)).rows[0]?.ok) return null;
    const row = await trx.selectFrom("author_story").select(["id", "state", "plan", "world_seq", "story_id", "published_at", "genre", "experience", "experience_revision"]).where("id", "=", id).where("world_id", "=", worldId).forUpdate().executeTakeFirst();
    if (!row) return { ok: false as const, reason: "missing" as const };
    if (row.published_at) return { ok: false as const, reason: "published" as const };
    const plan = StoryPlan.safeParse(row.plan);
    if (row.state !== "ready" || !row.story_id || !plan.success) return { ok: false as const, reason: "not-ready" as const };
    if (!(await lockReadyWorld(trx, worldId))) return { ok: false as const, reason: "world-closed" as const };
    if (row.experience_revision !== expectedExperienceRevision) return { ok: false as const, reason: "experience-stale" as const };
    const plannedChapters = plan.data.acts.length;
    const [worldKit, selectedChapters] = await Promise.all([
      worldKitAt(trx, worldId, row.world_seq),
      selectedIllustrationChaptersAt(trx, worldId, row.world_seq, plannedChapters),
    ]);
    const snapshot = snapshotToFreeze(row.experience, row.experience_revision, {
      worldKit,
      genre: knownGenre(row.genre),
      plannedChapters,
      selectedChapters,
    });
    if (!snapshot.ok) return { ok: false as const, reason: snapshot.reason };
    if (!(await planFitsPublication(trx, worldId, row.world_seq))) {
      await trx.updateTable("author_story").set({ state: "failed", problems: JSON.stringify([STALE_PIN]), updated_at: sql`now()` }).where("id", "=", id).execute();
      return { ok: false as const, reason: "stale" as const };
    }
    if ((await unconfirmedSources(trx, worldId)).length) return { ok: false as const, reason: "rights" as const };
    const opening = await candidateOpening(trx, row.story_id);
    const failed = openingFailure(opening);
    if (failed) {
      await trx
        .updateTable("author_story")
        .set({ state: "failed", problems: JSON.stringify([failed]), updated_at: sql`now()` })
        .where("id", "=", id)
        .where("state", "=", "ready")
        .where("published_at", "is", null)
        .execute();
      return { ok: false as const, reason: "not-ready" as const };
    }
    if (!openingWasReleased(opening) || !opening.firstOffer) {
      await trx
        .updateTable("author_story")
        .set({ state: "writing", updated_at: sql`now()` })
        .where("id", "=", id)
        .where("state", "=", "ready")
        .where("published_at", "is", null)
        .execute();
      return { ok: false as const, reason: "not-ready" as const };
    }
    if (includeCover) {
      const conflict = await trx.selectFrom("story_plan_pool").select("id").where("id", "=", id).executeTakeFirst();
      if (conflict) return { ok: false as const, reason: "cover-conflict" as const };
      if (!(await plateForAuthorCandidate(trx, worldId, id))) return { ok: false as const, reason: "cover-missing" as const };
    }
    const poolId = includeCover ? id : randomUUID();
    await trx
      .insertInto("story_plan_pool")
      .values({ id: poolId, world_id: worldId, plan: JSON.stringify(row.plan), world_seq: row.world_seq, story_id: row.story_id })
      .execute();
    // Checked above, so a refusal here is a fault: thrown, it takes the title and its snapshot back together. No snapshot is a legacy title.
    if (snapshot.experience !== null && !(await freezeTitleExperience(trx, poolId, snapshot.experience, plannedChapters)).ok) throw new Error("the reading experience could not be frozen");
    await trx.updateTable("author_story").set({ published_at: sql`now()`, pool_id: poolId, updated_at: sql`now()` }).where("id", "=", id).execute();
    return { ok: true as const, poolId };
  });
  return result ?? { ok: false, reason: "draw-in-progress" };
}

export interface AuthorStoryStatus {
  id: string;
  premise: string;
  state: "planning" | "writing" | "ready" | "failed";
  storyId: string | null;
  attempts: number;
  problems: string[];
  published: boolean;
}

/** Where a candidate stands, for its author. Nothing is found unless the id is a candidate of this world. */
export async function authorStoryStatus(db: Db, worldId: string, id: string): Promise<AuthorStoryStatus | null> {
  const row = await db
    .selectFrom("author_story")
    .select(["id", "premise", "state", "story_id", "attempts", "problems", "published_at"])
    .where("id", "=", id)
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  if (!row) return null;
  const problems = Array.isArray(row.problems) ? row.problems.filter((p): p is string => typeof p === "string") : [];
  return { id: row.id, premise: row.premise, state: row.state as AuthorStoryStatus["state"], storyId: row.story_id, attempts: row.attempts, problems, published: row.published_at !== null };
}

export interface AuthorStoryRow {
  id: string;
  premise: string;
  genre: string;
  tone: Tone | null;
  state: AuthorStoryStatus["state"];
  /** The title the plan gives, once it is planned. */
  title: string | null;
  problems: string[];
  published: boolean;
  /** A run holds it now: it is being planned or written at this moment. */
  working: boolean;
}

/** Every candidate story of one world, newest first, for the world's author. Nothing of another world is read. */
export async function authorStoriesOf(db: Db, worldId: string): Promise<AuthorStoryRow[]> {
  const rows = await db
    .selectFrom("author_story")
    .select(["id", "premise", "genre", "tone", "state", "problems", "published_at", "claimed_until", sql<string | null>`plan->>'title'`.as("title")])
    .where("world_id", "=", worldId)
    .orderBy("created_at", "desc")
    .orderBy("id")
    .execute();
  const now = Date.now();
  return rows.map((row) => ({
    id: row.id,
    premise: row.premise,
    genre: row.genre,
    tone: (row.tone as Tone | null) ?? null,
    state: row.state as AuthorStoryStatus["state"],
    title: row.title,
    problems: Array.isArray(row.problems) ? row.problems.filter((p): p is string => typeof p === "string") : [],
    published: row.published_at !== null,
    working: row.claimed_until !== null && new Date(row.claimed_until).getTime() > now,
  }));
}

export interface AuthorStoryPreview {
  id: string;
  premise: string;
  genre: string;
  tone: Tone | null;
  title: string;
  hook: string;
  blurb: string;
  stakes: string;
  /** The opening chapter's paragraphs, as far as they are written. */
  opening: string[];
  openingDone: boolean;
  published: boolean;
}

/**
 * What the author reads of a ready candidate before publishing it: its title, back-cover words and opening chapter. Only a
 * candidate of this world, and only once it is written; nothing else of the story is returned.
 */
export async function authorStoryPreview(db: Db, worldId: string, id: string): Promise<AuthorStoryPreview | null> {
  const row = await db
    .selectFrom("author_story")
    .select(["id", "premise", "genre", "tone", "state", "plan", "story_id", "published_at"])
    .where("id", "=", id)
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  if (!row || row.state !== "ready" || !row.story_id || !row.plan) return null;
  const parsed = StoryPlan.safeParse(row.plan);
  if (!parsed.success) return null;
  const chapter = await db.selectFrom("story_chapter").select(["paragraphs", "complete"]).where("story_id", "=", row.story_id).where("number", "=", 1).where("branch", "=", "").executeTakeFirst();
  const opening = Array.isArray(chapter?.paragraphs) ? chapter.paragraphs.filter((p): p is string => typeof p === "string") : [];
  return {
    id: row.id,
    premise: row.premise,
    genre: row.genre,
    tone: (row.tone as Tone | null) ?? null,
    title: parsed.data.title,
    hook: parsed.data.hook ?? "",
    blurb: parsed.data.blurb ?? "",
    stakes: parsed.data.stakes ?? "",
    opening,
    openingDone: chapter?.complete === true,
    published: row.published_at !== null,
  };
}

/**
 * Whether recovery should queue a candidate's paid work now, with no browser: it is stalled (no run holds it, see stalledCandidates),
 * its world still fits the pin it was asked at, and `mayPay` (the author's access and budget, checked by the caller) allows it. A
 * planning candidate that has spent its tries is failed here: that is its terminal record, and nothing is queued for it.
 */
export async function authorRecoveryEligible(db: Db, id: string, mayPay: (authorId: string, planning: boolean) => Promise<boolean>): Promise<boolean> {
  const row = await candidateRow(db, id);
  if (!row || (row.state !== "planning" && row.state !== "writing")) return false;
  // Checked before the world: a spent candidate is failed whatever the world now is, or it would stay planning for ever.
  if (row.state === "planning" && row.attempts >= AUTHOR_ATTEMPTS) {
    const claim = await claimCandidate(db, id);
    if (claim) {
      try {
        await failCandidate(db, claim, ["the story could not be made; ask again"]);
      } finally {
        await releaseCandidate(db, claim);
      }
    }
    return false;
  }
  if (!row.author_id || (await candidateProblem(db, row))) return false;
  return mayPay(row.author_id, row.state === "planning");
}
