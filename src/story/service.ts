// What the reading page asks of the story engine: begin a story for a live title, read it, choose. Server only.
// Writing is started here and left to run after the response; every step is resumable, so a lost process only
// delays a chapter, and the next read starts it again.
//
// Work paid by the site's keys is held to global limits here: model spend per day (and per month, when STORY_MONTHLY_USD
// is set), what one reader may spend of it in a day (SITE_USER_DAILY_USD), stories begun per hour, and stories being
// written at once. Over a limit, nothing new is begun or written; what is already written stays readable, and writing
// resumes on a later read once there is room.
// Work on a reader's own key (story.key_owner, the asking reader of an ask) takes no site reservation and is not held to
// the site's spend limits (nor a reader's share of them): it keeps the slot and begins-per-hour limits, and the
// reader's own monthly limit, if they set one.
import { sql } from "kysely";
import { agentOvershootUsd } from "@/src/agents";
import { createDb, type Db } from "@/src/db";
import type { Viewer } from "@/src/publishing/visibility";
import { readerFlags } from "@/src/identity/reader";
import { asOwner, isCapHalt, NOBODY, payerFor, type Payer, type Who } from "@/src/keys/run";
import { safeMessage } from "@/src/llm/redact";
import type { Role } from "@/src/llm/catalog";
import { listPacks } from "@/src/packs";
import { raisedOutputCap } from "@/src/llm/raise";
import { requestCeilingUsd } from "@/src/llm/prices";
import { siteFallbackModelFor, siteModelFor, siteProseFallbackModelFor } from "@/src/llm/providers";
import { readerSiteSpend24h, reservedSpend, reserveSiteSpend, siteSpend, siteStorySpendLimits, siteUserDailyUsd, UNKNOWN_CALL_USD } from "@/src/llm/spend";
import { drawFrontispiece } from "@/src/art/frontispiece";
import { drawHeadpieces } from "@/src/art/headpiece";
import { drawPlatesForTitle } from "@/src/plates/draw";
import { CHRONICLER_CAPS, NEXT_CAPS, REFLECT_CAPS, tendWorld, worldWorkDue } from "./chronicler";
import { LONGEST_CHAPTER_WORDS } from "./chapter-size";
import { EMBED_MAX_USD } from "./memory/embed";
import { CHECKS, givenUp, MEMORY_CALLS, memoryCaps, NARROW_CHECKS } from "./memory/record";
import { repairCaps } from "./memory/repair";
import { keepWriting, makeChoice, MEMORY_BACKLOG, prepare, type StoryPosition } from "./play";
import { isCustomCast } from "./cast-policy";
import { CASTING_LIMITS } from "./casting-agent";
import { candidateProblem, candidateRow, claimCandidate, type CandidateRow, type Claim, failCandidate, holdsClaim, keepCandidatePlan, missedTry, OPENING_FAILED, PLAN_FAILED, releaseCandidate, startTry, thrownTry, writeCandidate } from "./author-story";
import { ASK_PREFIX, planAhead, planFromPremise, retireStaleTitles, startFromTitle, type CastTerms } from "./pool";
import { shelfSlots, type ShelfSlot } from "./genres";
import { Terms, type Canon, type Length } from "./terms";
import { eligibleTitles, findTitle } from "./titles";
import { askedTitle, askForTitle, failRequest, planRequest, waitingRequest, worldIsReady, type AskExtras } from "./ask";
import { sendAskedReadyNotice } from "./ready-notice";
import { titlesAwaitingFirstChapter, writeFirstChapter } from "./shelf";
import { PLAN_INPUT_CAP, PLAN_OUTPUT_CAP } from "./planner";
import { planCost } from "./planner-long";
import { RUN_OVERSHOOT_USD, showrunnerReserve, wantsShowrunner } from "./showrunner";
import { POLISH_INPUT_CAP, POLISH_OUTPUT_CAP } from "./telling/polish";
import { EDIT_INPUT_CAP, EDIT_OUTPUT_CAP } from "./telling/edit";
import { ATTEMPTS as WRITE_ATTEMPTS, CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP, MAX_RETRIES_PER_DAY, SCENE_INPUT_CAP, SCENE_OUTPUT_CAP } from "./telling/write";
import { DEVELOPMENTAL_INPUT_CAP, DEVELOPMENTAL_NOTES_OUTPUT_CAP, DEVELOPMENTAL_REVISION_OUTPUT_CAP } from "./telling/developmental";
import { CHAPTER_READINGS, CHAPTER_REPAIRS, checkCaps } from "./checks/output";
import { FIXED_INPUT_CAP, FIXED_OUTPUT_CAP, FIXED_TRIES } from "./checks/invariants";
import { CHOICES_CAPS_AT_MOST } from "./telling/choices";
import { CONSISTENCY_CAPS } from "./telling/gate";
import { LEAK_INPUT_CAP, LEAK_OUTPUT_CAP } from "./leaks";
import { DEFAULT_PACING, inScenes } from "./scenes";
import { loadStory } from "./store";
import { ACT_LIMITS, planAct, type ActPlanResult } from "./showrunner/acts";
import { actRow, awaitedAct, claimAct, dueAct, failAct, gaveUp, heartbeat, reconcileActs, releaseAct, retryAct, settleAct } from "./showrunner/work";
import { OFFER_MAX, StoryClosed, type StoryState } from "./state";
import { storyView, type ReaderStory } from "./view";
import { writeYou } from "./you";

const globalForDb = globalThis as unknown as { storyDb?: Db; storyWork?: Map<string, symbol> };
export const storyDb = () => (globalForDb.storyDb ??= createDb());
/** Work already running in this process, so a poll does not start the same writing twice. */
const running = () => (globalForDb.storyWork ??= new Map());

/** Free titles kept ready for each slot of a world's shelf: each genre it offers, in each shelf length (genres.ts). */
export const POOL_TARGET = 1;
export const LIMITS = {
  /** Site-key model spend in the last 24 hours and current UTC month, shared with site-paid kit drafting. */
  ...siteStorySpendLimits(),
  /** Stories begun in the last hour, across all readers. */
  beginsPerHour: Number(process.env.STORY_BEGINS_PER_HOUR ?? 12),
  /** Stories being written at once in this process. */
  writing: Number(process.env.STORY_WRITING_AT_ONCE ?? 4),
};
/**
 * What paid work reserves before it starts: the most its calls can cost at their caps, except for a kind of call measured on
 * the live site (December 2026, on the site's keys). A measured call reserves HIGH_ESTIMATE times its average cost there: the
 * top of the 3 to 4 times a reservation must stay above what a call typically costs, so a retry or a long answer still fits.
 * It never exceeds the worst case, and a kind of call not measured keeps its worst case.
 */
const HIGH_ESTIMATE = 4;
/** A story-plan call on gpt-6.1-terra: $3.222 over 64 calls (9,001 output tokens on average). */
const PLAN_CALL_TYPICAL_USD = 0.0503;
/**
 * A story-memory call on gpt-6-luna: 2,752 output tokens on average. Its input was not recorded, so it is taken as a chapter
 * call's (about 11,000 tokens, at the ceiling's cache-write rate), which makes $0.0028 a call.
 */
const MEMORY_CALL_TYPICAL_USD = 0.0028;
/** A call's worst case, or its high estimate when that is lower. */
const measuredUsd = (worstUsd: number, typicalUsd: number) => Math.min(worstUsd, HIGH_ESTIMATE * typicalUsd);
/**
 * The caps the calls that read a chapter have for the longest chapter there can be (chapter-size.ts): a chapter's own calls
 * have caps that derive from its length, and a reservation holds the most any of them can cost.
 */
const LONGEST = LONGEST_CHAPTER_WORDS;
const MEMORY_AT_LONGEST = memoryCaps(LONGEST);
const REPAIR_AT_LONGEST = repairCaps(LONGEST);
const CHECK_AT_LONGEST = checkCaps(LONGEST);
/** The most a request of a role's model can cost at its caps on the site's keys (a reservation is for the site's keys; a reader's own pays for itself). */
const primaryUsd = (role: Role, input: number, output: number) => requestCeilingUsd(siteModelFor(role), input, output) ?? UNKNOWN_CALL_USD;
/** The same on the fallback provider's model for the tier, which may cost more than the site's own; nothing when the site has no fallback. */
const fallbackUsd = (tier: "strong" | "small", input: number, output: number) => {
  const model = siteFallbackModelFor(tier);
  return model === null ? 0 : (requestCeilingUsd(model, input, output) ?? UNKNOWN_CALL_USD);
};
/** One structured request at its caps, by the route callStructured takes: two attempts on the site's model, then one on the fallback provider's. */
const requestUsd = (role: "strong" | "small", input: number, output: number) => 2 * primaryUsd(role, input, output) + fallbackUsd(role, input, output);
/** One request of a measured kind: its attempts on the site's model held to the high estimate, the fallback provider's attempt at its worst. */
const measuredRequestUsd = (role: "strong" | "small", input: number, output: number, typicalUsd: number) =>
  measuredUsd(2 * primaryUsd(role, input, output), typicalUsd) + fallbackUsd(role, input, output);
/** One memory call (a check, or the recorder) at the longest chapter's caps. */
const MEMORY_REQUEST_USD = measuredRequestUsd("small", MEMORY_AT_LONGEST.maxInputTokens, MEMORY_AT_LONGEST.maxOutputTokens, MEMORY_CALL_TYPICAL_USD);
/** One planning request (a plan's, a part's or an act's) at its caps on the strong model. */
const PLAN_REQUEST_USD = measuredRequestUsd("strong", PLAN_INPUT_CAP, PLAN_OUTPUT_CAP, PLAN_CALL_TYPICAL_USD);
/**
 * Remembering up to MEMORY_BACKLOG chapters (each a check and a recording on Luna, every request held as MEMORY_REQUEST_USD gives
 * it, and its embedding requests), and the five writers' recalls (two embedding requests each).
 */
const MEMORY_USD = MEMORY_BACKLOG * (MEMORY_CALLS.structured * MEMORY_REQUEST_USD + MEMORY_CALLS.embeds * EMBED_MAX_USD) + 5 * 2 * EMBED_MAX_USD;
/** The chapters reserved at once: the one the reader is on, and one behind each choice offered. */
const CHAPTERS_AT_ONCE = 1 + OFFER_MAX;
/**
 * One attempt on the site's model for a chapter: the prose role's, a key chapter's too (the strong role is the director's: the planners
 * and the showrunner, not the prose). An attempt after one that was cut off by its cap is given the raised cap (write.ts), so the attempts
 * after the first, and the one on the fallback provider, are priced at it.
 */
const WRITER_USD = primaryUsd("prose", CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP);
const WRITER_RETRY_USD = primaryUsd("prose", CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP));
/** One attempt on the distinct prose fallback route, the chapter writer's last resort on the site's keys. */
const proseFallbackUsd = (input: number, output: number) => {
  const model = siteProseFallbackModelFor();
  return model === null ? 0 : (requestCeilingUsd(model, input, output) ?? UNKNOWN_CALL_USD);
};
const WRITER_FALLBACK_USD = proseFallbackUsd(CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP));
/** A chapter of one piece written: each site attempt at its cap, then the fallback provider's one at its raised cap. */
const CHAPTER_WRITE_USD = WRITER_USD + (WRITE_ATTEMPTS - 1) * WRITER_RETRY_USD + WRITER_FALLBACK_USD;
/** One editor pass before a held chapter is released, at its full input and output caps. */
const EDIT_USD = primaryUsd("prose", EDIT_INPUT_CAP, EDIT_OUTPUT_CAP);
/** The most scenes a chapter has: the most of any genre's pacing, or of its sections, which a chapter has at least one scene each. */
const SCENES_AT_MOST = Math.max(DEFAULT_PACING.scenes.max, ...listPacks("genre").flatMap((g) => [g.telling.maxSections, ...Object.values(g.pacing).map((p) => p.scenes?.max ?? 0)]));
/**
 * One attempt at a scene on the site's model (the prose role's, as every chapter's), and on the fallback provider's. A scene cut off by its
 * cap is asked again at the raised cap (write.ts), so a retry, and a call on the fallback provider, is priced at that.
 */
const SCENE_WRITER_USD = primaryUsd("prose", SCENE_INPUT_CAP, SCENE_OUTPUT_CAP);
const SCENE_RETRY_USD = primaryUsd("prose", SCENE_INPUT_CAP, raisedOutputCap(SCENE_OUTPUT_CAP));
const SCENE_FALLBACK_USD = proseFallbackUsd(SCENE_INPUT_CAP, raisedOutputCap(SCENE_OUTPUT_CAP));
/**
 * A chapter in scenes written, every attempt by its route. The attempts are the chapter's, counted over all its scenes
 * (telling/write.ts): a call for each scene, each the dearer of the site's model and the fallback provider's, and one more for each
 * retry, a retry past the site's model's being the fallback provider's, at the raised cap.
 */
const SCENES_WRITE_USD = SCENES_AT_MOST * Math.max(SCENE_WRITER_USD, SCENE_FALLBACK_USD) + (WRITE_ATTEMPTS - 1 + (SCENE_FALLBACK_USD > 0 ? 1 : 0)) * Math.max(SCENE_RETRY_USD, SCENE_FALLBACK_USD);
/** One reading of a chapter by the output check, at its caps, every attempt by its route. */
const READING_USD = requestUsd("small", CHECK_AT_LONGEST.input, CHECK_AT_LONGEST.reading);
/** A chapter held before release: its readings (the first, and the one after its repair) and its one repair, at their caps, every attempt. A live chapter has the first reading alone, which this covers. */
const OUTPUT_CHECK_USD = CHAPTER_READINGS * READING_USD + CHAPTER_REPAIRS * requestUsd("small", CHECK_AT_LONGEST.input, CHECK_AT_LONGEST.repair);
/** A prepared first chapter's one developmental reading and, only if it has notes, one revision, both at the prose role's caps. */
const DEVELOPMENTAL_USD =
  primaryUsd("prose", DEVELOPMENTAL_INPUT_CAP, DEVELOPMENTAL_NOTES_OUTPUT_CAP) +
  primaryUsd("prose", DEVELOPMENTAL_INPUT_CAP, DEVELOPMENTAL_REVISION_OUTPUT_CAP);
/** A new plan's check against the world's fixed facts: its requests (a verdict that misses a fact is asked for again), every attempt by its route. */
const FIXED_FACTS_USD = FIXED_TRIES * requestUsd("small", FIXED_INPUT_CAP, FIXED_OUTPUT_CAP);
/** The reader's world after a story: a reflection, a chronicle and a look for what to read next, each one structured request at its caps on the small model, every attempt by its route (two on the site's model, one on the fallback provider's, which may cost more). */
const WORLD_USD = [REFLECT_CAPS, CHRONICLER_CAPS, NEXT_CAPS].reduce((sum, c) => sum + requestUsd("small", c.maxInputTokens, c.maxOutputTokens), 0);
/** What the checks and the writer add to a reservation, as the caps, counts and routes above make them. */
export const RESERVE_PARTS = {
  chaptersAtOnce: CHAPTERS_AT_ONCE,
  scenesAtMost: SCENES_AT_MOST,
  sceneWriter: SCENE_WRITER_USD,
  sceneChapterWrite: SCENES_WRITE_USD,
  writer: WRITER_USD,
  writerAttempts: WRITE_ATTEMPTS,
  writerFallback: WRITER_FALLBACK_USD,
  chapterWrite: CHAPTER_WRITE_USD,
  editor: EDIT_USD,
  memoryRequest: MEMORY_REQUEST_USD,
  planRequest: PLAN_REQUEST_USD,
  reading: READING_USD,
  outputCheck: OUTPUT_CHECK_USD,
  developmental: DEVELOPMENTAL_USD,
  fixedFacts: FIXED_FACTS_USD,
  world: WORLD_USD,
};
/**
 * A chapter is checked before it is released (repairBeforeRelease, memory/repair.ts): the ledger's contradiction checks, the ledger check's
 * embedding requests, and the one repair, every attempt by its route.
 */
const LEDGER_USD = (CHECKS + NARROW_CHECKS) * MEMORY_REQUEST_USD + 2 * EMBED_MAX_USD + requestUsd("small", REPAIR_AT_LONGEST.maxInputTokens, REPAIR_AT_LONGEST.maxOutputTokens);
/** A chapter after the first also gets the consistency check (gate.ts): one call (noRetry) reading the chapter and the ones before it on its route, at its largest. */
const CONSISTENCY_USD = primaryUsd("small", CONSISTENCY_CAPS.maxInputTokens, CONSISTENCY_CAPS.maxOutputTokens);
const LIVE_USD = LEDGER_USD + CONSISTENCY_USD;
/** A chapter's one polish call at both caps, one attempt, on the prose role's model. */
const POLISH_USD = primaryUsd("prose", POLISH_INPUT_CAP, POLISH_OUTPUT_CAP);
/** A chapter in scenes is polished as each scene ends: at most one call a scene, on the prose role's model. */
const SCENES_POLISH_USD = SCENES_AT_MOST * POLISH_USD;
/** The choices' wording after the longest chapter (its window, choices.ts), and a title, on the small model, two attempts each. */
const PREPARE_USD = 2 * (primaryUsd("small", CHOICES_CAPS_AT_MOST.maxInputTokens, CHOICES_CAPS_AT_MOST.maxOutputTokens) + primaryUsd("small", CHOICES_CAPS_AT_MOST.maxInputTokens, 2_000));
/**
 * One chapter as a writer run writes it: its writer's attempts at their caps, a polish, the editor, the output check with its repair, and the
 * contradiction checks and repair of the live gate. The chapter the reader is on is reserved as one of these (CURRENT_USD adds the preparation
 * and the memory); a chapter behind a choice is reserved once the reader has chosen it.
 */
const AHEAD_USD = (writing: number, polishing: number) => writing + polishing + EDIT_USD + OUTPUT_CHECK_USD + LIVE_USD;
/** The current chapter of a run: a chapter of the same kind (it may be one held and written again through the gate), and the preparation and the memory of what was read. */
const CURRENT_USD = (writing: number, polishing: number) => AHEAD_USD(writing, polishing) + PREPARE_USD + MEMORY_USD;
/**
 * A first chapter written ahead of any reader (writeAhead, held whole): its writer's attempts, a polish, the editor, the developmental review and
 * one revision, the output check with its repair, the ledger check with its repair (no consistency check: there is no earlier chapter), and the
 * offer's preparation.
 */
const PREPARED_FIRST_USD = CHAPTER_WRITE_USD + POLISH_USD + EDIT_USD + DEVELOPMENTAL_USD + OUTPUT_CHECK_USD + LEDGER_USD + PREPARE_USD;
export const COST = {
  /** What a writer run reserves to write the chapter the reader is on, and to remember what they have read. */
  write: CURRENT_USD(CHAPTER_WRITE_USD, POLISH_USD),
  /** The same for a story begun with the scene form (writeReserve): a call for every scene (and the retries), and a polish for each. */
  writeScenes: CURRENT_USD(SCENES_WRITE_USD, SCENES_POLISH_USD),
  /** One chapter behind a choice, of a story whose chapters are of one piece. No run reserves it now: the chapter is written once the reader has chosen it. The cost checks still read it. */
  ahead: AHEAD_USD(CHAPTER_WRITE_USD, POLISH_USD),
  /** The same for a story in scenes. */
  aheadScenes: AHEAD_USD(SCENES_WRITE_USD, SCENES_POLISH_USD),
  /** Two planning requests, and two spoiler-check rounds, each a check and the tie-break there may be, two attempts each. */
  plan: 2 * PLAN_REQUEST_USD + 2 * 4 * primaryUsd("small", LEAK_INPUT_CAP, LEAK_OUTPUT_CAP),
  /** A reader's first whole chapter, streamed live, and the offer after it: the writer's attempts, polish, output check's reading (live, so not repaired), and preparation. */
  first: CHAPTER_WRITE_USD + POLISH_USD + READING_USD + PREPARE_USD,
  /** A requested title's or an author candidate's first chapter and offer, which nobody watches being written: held whole for the output check, so its two readings and one repair are reserved; no editor or developmental pass. */
  unwatchedFirst: CHAPTER_WRITE_USD + POLISH_USD + OUTPUT_CHECK_USD + PREPARE_USD,
  /** The same first chapter and offer for a reader's or an author's story explicitly started in scene-by-scene form. */
  firstScenes: SCENES_WRITE_USD + SCENES_POLISH_USD + READING_USD + PREPARE_USD,
  /** A first chapter and offer written ahead for the shelf (writeAhead), held whole: what it reserves to be edited, reviewed and checked. */
  preparedFirst: PREPARED_FIRST_USD,
  /** Choice wording and a title on Luna, two attempts each, at their caps. */
  prepare: PREPARE_USD,
};

/**
 * What planning an act at a break may cost at its caps, reserved from the story's payer before the run starts: the agent's own cap (its sub-agents' calls
 * included) and what a run may pass it by (one step), the part planner that stands in for it (a request and a repair, each by its route), and the spoiler check on the
 * briefs (it and the tie-break there may be, two attempts each, two rounds).
 */
export const ACT_USD = ACT_LIMITS.maxCostUsd + RUN_OVERSHOOT_USD + 2 * PLAN_REQUEST_USD + 2 * 4 * primaryUsd("small", LEAK_INPUT_CAP, LEAK_OUTPUT_CAP);

/** What planning a story of a length reserves: the most it can cost at the caps (a short plan is COST.plan; a longer one is the spine, every part and one repair round of parts, and the spoiler batches), and the check against the world's fixed facts that every new plan goes through. */
export const planReserve = (length: Length = "short") => (length === "short" ? COST.plan : planCost(length)) + FIXED_FACTS_USD;

/**
 * True when the reader has spent their share of the site's keys for the day: spent, not reserved, so a chapter whose
 * reservation alone is above the share still runs for a reader who has spent nothing. The owner is not held to it.
 */
async function readerOverShare(db: Db, readerId: string | null): Promise<boolean> {
  const share = siteUserDailyUsd();
  if (share === null || !readerId || (await readerFlags(db, readerId)).isSuperadmin) return false;
  return (await readerSiteSpend24h(db, readerId)) >= share;
}

/** True when a site-paid reservation of `usd` would fit under the site's limits now: reserve's own check, read without reserving. */
async function roomFor(db: Db, usd: number): Promise<boolean> {
  const held = await reservedSpend(db);
  if (LIMITS.dailyUsd !== null && (await siteSpend(db, "day")) + held + usd > LIMITS.dailyUsd) return false;
  return LIMITS.monthlyUsd === null || (await siteSpend(db, "month")) + held + usd <= LIMITS.monthlyUsd;
}

/**
 * Why paid work of `usd` for a story is paused by the budget, as the reader is told it (no operator figures); null when it may
 * start. Checked the way reserve and pay check it, so a reader is never told of a pause that is not there, nor shown none while
 * the work would be refused. A reader's own key is held only to its monthly limit.
 */
async function budgetBlock(storyId: string, usd: number): Promise<string | null> {
  const db = storyDb();
  return budgetBlockFor(db, await storyWho(db, storyId), usd);
}

/** budgetBlock for work that has no story yet, such as a requested title or an author's candidate. */
export async function budgetBlockFor(db: Db, who: Who, usd: number): Promise<string | null> {
  const payer = await payerOf(db, who);
  if (payer.readerPaid) return (await payer.capReached()) ? "the monthly limit you set for your own key is reached" : null;
  if (await readerOverShare(db, payer.readerId)) return "you have reached your share of the site's writing for now";
  return (await roomFor(db, usd)) ? null : "writing on the site's keys is paused for now";
}

/**
 * Why the writing a reader waits for is paused by the budget (null when it may start). The act due at a break is priced at what
 * planning it reserves (ACT_USD); otherwise the chapter the reader is on is priced at its own reservation. A plan already running
 * holds its own reservation, so it is not counted again.
 */
export async function pausedBy(storyId: string, view: ReaderStory): Promise<string | null> {
  const db = storyDb();
  if (view.actBreak?.stage === "planning") {
    const running = await db.selectFrom("story_act_plan").select("act").where("story_id", "=", storyId).where(sql<boolean>`lease_until > clock_timestamp()`).executeTakeFirst();
    return running ? null : budgetBlock(storyId, ACT_USD);
  }
  return budgetBlock(storyId, await writeReserve(db, storyId));
}

/**
 * Reserves the most a piece of paid work may cost, against the site's limits (each one set), before it starts, unless the
 * reader whose action caused it has used their daily share of the site's keys. The reservation is in the database, so
 * every server and process counts it. Returns a release to await when the work has ended (its real cost is then in
 * model_call), or null when a limit would be passed.
 */
async function reserve(usd: number, readerId: string | null = null): Promise<(() => Promise<void>) | null> {
  const db = storyDb();
  if (await readerOverShare(db, readerId)) return null;
  return reserveSiteSpend(db, usd, LIMITS, readerId);
}

const writingNow = () => [...running().keys()].filter((k) => k.startsWith("write/")).length;

/**
 * Runs paid work under a slot (taken before any await, so the count holds) and a budget reservation. With usd null the
 * work reserves for itself (see pay), as work on a reader's own key does.
 */
async function paid(key: string, usd: number | null, work: () => Promise<unknown>, slotFree = () => true) {
  if (running().has(key) || !slotFree()) return;
  const token = Symbol(key);
  running().set(key, token);
  try {
    const release = usd ? await reserve(usd) : async () => {};
    if (!release) return;
    try {
      await work();
    } finally {
      await release();
    }
  } catch (e) {
    console.error(`story work ${key} failed`, safeMessage(e));
  } finally {
    if (running().get(key) === token) running().delete(key);
  }
}

/** Who is behind a story: the reader who began it, and the reader whose key pays for it, if one does (the last to choose with one). */
const storyWho = async (db: Db, storyId: string): Promise<Who> => {
  const row = await db.selectFrom("story").select(["key_owner", "reader_id"]).where("id", "=", storyId).executeTakeFirst();
  return row ? { readerId: row.reader_id, keyOwner: row.key_owner } : NOBODY;
};

const payerOf = (db: Db, who: Who) => payerFor(db, who.keyOwner, { readerId: who.readerId });

/**
 * Runs work that costs up to `usd`: on the payer's own key when it is a reader's (nothing reserved from the site; not
 * started when their monthly limit is reached, and ended quietly when a call would pass it), else under a site reservation.
 * "refused": not started, "halted": a reader's limit stopped it part way, "ran": it ran.
 */
async function pay(payer: Payer, usd: number, work: () => Promise<unknown>): Promise<"ran" | "refused" | "halted"> {
  if (payer.readerPaid) {
    if (await payer.capReached()) return "refused";
    try {
      await payer.run(work);
      return "ran";
    } catch (e) {
      if (isCapHalt(e)) return "halted";
      throw e;
    }
  }
  const release = await reserve(usd, payer.readerId);
  if (!release) return "refused";
  try {
    await payer.run(work);
    return "ran";
  } finally {
    await release();
  }
}

/** What a writer run of the story reserves for the chapter the reader is on: a story begun with the scene form writes each chapter in scenes, which costs more; one begun before it, as it always did. */
async function writeReserve(db: Db, storyId: string): Promise<number> {
  const state = await loadStory(db, storyId).catch(() => null);
  return inScenes(state?.settings) ? COST.writeScenes : COST.write;
}

export async function writeOn(storyId: string) {
  const db = storyDb();
  const payer = await payerOf(db, await storyWho(db, storyId));
  const usd = await writeReserve(db, storyId);
  const key = `write/${storyId}`;
  const token = running().get(key);
  if (token) {
    const expired = await db
      .selectFrom("story_chapter")
      .select("number")
      .where("story_id", "=", storyId)
      .where("complete", "=", false)
      .where("error", "is", null)
      .where("lease_until", "is not", null)
      .where("lease_until", "<", sql<Date>`clock_timestamp()`)
      .executeTakeFirst();
    if (expired && running().get(key) === token) running().delete(key);
  }
  return paid(
    key,
    null,
    // A reader's limit that stops a writer part way: each writer lets go of its own chapter's claim (see writeChapter).
    async () => {
      // The act at a break, when one is due, is planned beside the writing: the reader is reading while it runs, and neither waits for the other (E5).
      const done = await Promise.allSettled([pay(payer, usd, () => keepWriting(db, storyId)), planDueAct(db, storyId, payer)]);
      const failed = done.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failed) throw failed.reason;
      // What the story did to its reader's world: once its chapters are written and remembered.
      if (await worldWorkDue(db, storyId)) await pay(payer, WORLD_USD, () => tendWorld(db, storyId));
    },
    () => writingNow() < LIMITS.writing,
  );
}

/**
 * Plans the act a story waits on, if one is due and nobody is planning it: takes the act's lease (a try is counted), reserves the run's budget from the
 * story's payer, plans (acts.ts: the agent, then the part planner), and, as soon as the act is in the log, carries on with the story's writing
 * (keepWriting), which offers the choices at the break; the chapter behind each is written once the reader has chosen it. A try that fails leaves the act for the next, up to the cap (work.ts); one the budget refuses is not counted.
 */
export async function planDueAct(db: Db, storyId: string, payer: Payer): Promise<void> {
  await reconcileActs(db, storyId);
  const act = await dueAct(db, storyId, await loadStory(db, storyId));
  if (act === null) return;
  await paid(`act/${storyId}/${act}`, null, async () => {
    const claim = await claimAct(db, storyId, act);
    if (claim === null) return;
    const { token } = claim;
    // The try is the holder's alone while its lease lives: the lease is renewed while the try is inside its deadline, a try whose hold another run has taken is stopped, and a try past its deadline is stopped by the deadline itself. Every write that ends the hold is fenced by the token: a try that was taken over writes nothing.
    const stop = new AbortController();
    const beat = heartbeat(db, storyId, act, token, { onLost: () => stop.abort(new Error("the act's lease was lost")) });
    let result: ActPlanResult | null = null;
    let ran: Awaited<ReturnType<typeof pay>>;
    try {
      ran = await pay(payer, ACT_USD, async () => {
        result = await planAct(db, storyId, act, { attempt: claim.attempt, signal: stop.signal, deadlineMs: claim.deadlineMs, lease: { token } });
      });
    } catch (e) {
      beat.stop();
      await failAct(db, storyId, act, token, safeMessage(e));
      throw e;
    }
    beat.stop();
    const r = result as ActPlanResult | null;
    if (ran !== "ran" || !r) {
      await releaseAct(db, storyId, act, token);
      return;
    }
    if (r.ok === "skipped") {
      await settleAct(db, storyId, act, token);
      return;
    }
    if (!r.ok) {
      await failAct(db, storyId, act, token, `${r.outcome}: ${r.error}`);
      return;
    }
    // The act is in the log and its row is done: both were written by planAct, in one transaction. The writing goes on as every chapter's does: the chapter the reader is on, at what its form (the scene form or the single call) reserves.
    await pay(payer, await writeReserve(db, storyId), () => keepWriting(db, storyId));
  });
}

/**
 * Writes the first chapter of every title on a world's shelf that has none, one reserved chapter at a time, so a title
 * opens at once on its own terms. With `slots` (a refill that was told to fill some), only the titles of those slots: a
 * pending opening in another genre is left, with no reservation and no model call.
 */
export const writeAhead = async (worldId: string, slots?: ShelfSlot[]) => {
  const db = storyDb();
  const awaiting = slots ? [...new Set((await Promise.all(slots.map((slot) => titlesAwaitingFirstChapter(db, worldId, slot)))).flat())] : await titlesAwaitingFirstChapter(db, worldId);
  for (const planId of awaiting) {
    await paid(`ahead/${planId}`, 0, async () => {
      const release = await reserve(COST.preparedFirst);
      if (!release) return;
      try {
        await writeFirstChapter(db, planId, { prepared: true });
        await writeYou(db, planId);
      } finally {
        await release();
      }
    });
  }
};

/**
 * Tops a world's shelf up to its target in each slot (a genre the world offers, in each shelf length: titles listed or
 * about to be, not failed ones), one reserved plan at a time and at most twice the target in attempts for each, then
 * writes ahead the first chapters before moving to the next slot. `slots` narrows both planning and writing to some
 * (plan-pool's --genre); left out, a world's shelf is stocked in every genre it offers (genres.ts) and every pending
 * opening in those slots is written.
 */
export const refillPool = async (worldId: string, target = POOL_TARGET, slots?: ShelfSlot[]) => {
  // Titles planned against another version than the one new stories read leave the shelf first, so they are replaced, not counted.
  await retireStaleTitles(storyDb(), worldId);
  for (const slot of slots ?? (await shelfSlots(storyDb(), worldId))) {
    await fillShelf(worldId, slot, target);
    await writeAhead(worldId, [slot]);
  }
};

const fillShelf = (worldId: string, slot: ShelfSlot, target: number) =>
  paid(`pool/${worldId}/${slot.genre}/${slot.length}`, 0, async () => {
    const db = storyDb();
    for (let tries = 0; tries < target * 2 && (await eligibleTitles(db, worldId, slot)) < target; tries++) {
      // A longer story reserves what its spine, parts and spoiler checks may cost.
      const release = await reserve(planReserve(slot.length));
      if (!release) return;
      try {
        await planAhead(db, worldId, slot, target);
      } finally {
        await release();
      }
    }
  });

/**
 * Runs choice wording and titles with models when the budget allows, and with code's own wording when not: on the
 * payer's own key when it is a reader's (their monthly limit reached, or reached part way, gives code's own wording).
 * `work` may be run a second time after a limit stopped it, so it must be safe to repeat.
 */
async function preparing<T>(payer: Payer, work: (models: boolean) => Promise<T>): Promise<T> {
  if (payer.readerPaid) {
    if (await payer.capReached()) return work(false);
    try {
      return await payer.run(() => work(true));
    } catch (e) {
      if (isCapHalt(e)) return work(false);
      throw e;
    }
  }
  const release = await reserve(COST.prepare, payer.readerId);
  try {
    return await payer.run(() => work(Boolean(release)));
  } finally {
    await release?.();
  }
}

/**
 * Starts a request for a title for this reader alone. Planning is separate (planAsked): it is paid work the caller schedules.
 * `who` is the asking reader, and the same reader as keyOwner when they have a key of their own, which then pays for the plan
 * and the first chapter. `viewer` is checked against the world's visibility under its lock. `terms` are what the reader
 * wants that changes what is planned ("begins after they end", a medium or novel length).
 */
export const askForAnother = (
  worldId: string,
  askKey: string,
  who: Who = NOBODY,
  viewer?: Viewer,
  terms: { canon?: Canon; length?: Length } & CastTerms & AskExtras = {},
  emailWhenReady = false,
) => askForTitle(storyDb(), worldId, askKey, LIMITS.beginsPerHour, who, viewer, terms, emailWhenReady);

/**
 * Plans a waiting request, then writes its first chapter and offer, each under a budget reservation; it is shown as
 * ready only once both are written. Paid by the asking reader's own key when the request names one that still opens (their
 * monthly limit then ends it as the day's budget ends a site-paid one). Safe to call again (after a restart, from a poll): a request that is not waiting, or
 * is already being worked on here, is left alone. A request the day's budget cannot cover for planning fails, so the
 * reader is told instead of waiting; its writing waits for the budget. A world taken back since the ask spends nothing.
 */
export async function planAsked(askKey: string) {
  const db = storyDb();
  const payer = await payerOf(db, await askWho(db, askKey));
  const result = await paid(`ask/${askKey}`, payer.readerPaid ? null : 0, async () => {
    const waiting = await waitingRequest(db, askKey);
    if (!waiting) return;
    if (!(await worldIsReady(db, waiting.worldId))) return failRequest(db, waiting.id, ["the world is no longer ready for a story"]);
    let planned: string | null = waiting.stage === "write" ? waiting.id : null;
    if (waiting.stage === "plan") {
      const showrunner = wantsShowrunner(waiting, waiting.length);
      const planning = await pay(payer, askPlanUsd(waiting), async () => {
        // Checked again with the reservation held, just before the paid call.
        if (!(await worldIsReady(db, waiting.worldId))) return failRequest(db, waiting.id, ["the world is no longer ready for a story"]);
        planned = await planRequest(db, waiting.id, waiting.worldId, waiting.canon, waiting.length, { cast: waiting.cast, seat: waiting.seat, showrunner, readerWorldId: waiting.readerWorldId, protagonistAbout: waiting.protagonistAbout }, { genre: waiting.genre, narration: waiting.narration });
      });
      if (planning !== "ran") {
        const why = payer.readerPaid ? "the monthly limit you set for your own key is reached" : (await readerOverShare(db, payer.readerId)) ? "you have used what the site's keys allow each reader in a day" : "the day's budget for new stories is spent";
        return failRequest(db, waiting.id, [why]);
      }
    }
    if (!planned) return;
    const first = planned;
    // A world taken back while the plan was being made spends nothing more: the request is left unlisted.
    await pay(payer, COST.unwatchedFirst, async () => {
      if (await worldIsReady(db, waiting.worldId)) await writeFirstChapter(db, first);
    });
  });
  await sendAskedReadyNotice(db, askKey);
  return result;
}

/** What planning a requested title reserves. A cast or seat of the reader's own, or a world of their own, adds the casting agent's most (its cap and the one step a run may pass it by), and a longer story the showrunner's, for every part it may plan. */
const askPlanUsd = (waiting: NonNullable<Awaited<ReturnType<typeof waitingRequest>>>) =>
  planReserve(waiting.length) + (isCustomCast(waiting) || waiting.readerWorldId ? CASTING_LIMITS.maxCostUsd + agentOvershootUsd("small") : 0) + (wantsShowrunner(waiting, waiting.length) ? showrunnerReserve(waiting.length) : 0);

/** Why the work a requested title is still owed is paused by the budget (null when it may start, or nothing is owed). */
export async function askBudgetBlock(askKey: string): Promise<string | null> {
  const db = storyDb();
  const waiting = await waitingRequest(db, askKey);
  if (!waiting) return null;
  return budgetBlockFor(db, { readerId: waiting.readerId, keyOwner: waiting.keyOwner }, waiting.stage === "plan" ? askPlanUsd(waiting) : COST.unwatchedFirst);
}

/** Why paid work for a payer was refused, as the reader is told it (planAsked). */
async function refusedWhy(db: Db, payer: Payer): Promise<string> {
  return payer.readerPaid ? "the monthly limit you set for your own key is reached" : (await readerOverShare(db, payer.readerId)) ? "you have used what the site's keys allow each reader in a day" : "the day's budget for new stories is spent";
}

/**
 * Plans, then writes, a candidate story an author asked for (author-story.ts), paid by the author: on their own key, or the
 * site's for an author the superadmin allowed them. Returns "retry" when a planning try failed and another is left, so the
 * caller runs it again. A run that throws for a reason that may pass is rethrown, so the queue runs the candidate again, while
 * tries are left (thrownTry); a candidate is on no shelf and read by no one until published.
 */
export async function advanceAuthorStory(id: string): Promise<"done" | "retry"> {
  const db = storyDb();
  const seen = await candidateRow(db, id);
  if (!seen?.author_id || (seen.state !== "planning" && seen.state !== "writing")) return "done";
  // One run at a time for a candidate: a run that finds it held does nothing, and the run holding it does the work.
  const claim = await claimCandidate(db, id);
  if (!claim) return "done";
  try {
    // Read again under the claim: the row read before it may have changed while the claim was being taken.
    const row = await candidateRow(db, id);
    if (!row?.author_id || (row.state !== "planning" && row.state !== "writing")) return "done";
    return await runAuthorStory(db, claim, { ...row, author_id: row.author_id });
  } catch (e: unknown) {
    // A run that throws is a try: thrownTry keeps the candidate for a retry while one is left, else fails it. Logged by its redacted message only; the queue gets no story text.
    console.error(`author story ${id} stopped`, safeMessage(e));
    if (await thrownTry(db, claim)) throw new Error(`author story ${id} stopped; it will be tried again`);
    return "done";
  } finally {
    await releaseCandidate(db, claim);
  }
}

async function runAuthorStory(db: Db, claim: Claim, row: CandidateRow & { author_id: string }): Promise<"done" | "retry"> {
  const payer = await payerFor(db, row.author_id, { readerId: row.author_id });
  if (!payer.readerPaid && !(await readerFlags(db, row.author_id)).canBuildOnSiteKeys) {
    await failCandidate(db, claim, ["the site's keys are not open to this author; add a key of your own to plan a story"]);
    return "done";
  }
  let outcome: "done" | "retry" = "done";
  if (row.state === "planning") {
    const planned = await pay(payer, planReserve("short"), async () => {
      // Checked again with the reservation held, just before the paid call: a run that has lost its claim makes no call.
      if (!(await holdsClaim(db, claim))) return;
      const problem = await candidateProblem(db, row);
      if (problem) return failCandidate(db, claim, [problem]);
      const tries = await startTry(db, claim);
      if (tries === null) return;
      const made = await planFromPremise(db, row.world_id, row.premise, { genre: row.genre, tone: row.tone ?? undefined }).catch((e: unknown) => {
        // A spend cap stops the plan as a failed try, as it always has; any other error is a try that threw (thrownTry).
        if (!isCapHalt(e)) throw e;
        console.error(`author story ${claim.id} could not be planned`, safeMessage(e));
        return { ok: false as const, problems: [PLAN_FAILED] };
      });
      if (!made.ok) {
        outcome = (await missedTry(db, claim, tries, made.problems)) ? "retry" : "done";
        return;
      }
      await keepCandidatePlan(db, claim, row.world_id, made.plan, made.pin);
    });
    // A budget refusal ends a first run, as it always has. A later run is left as it is, for recovery to send again when the budget allows.
    if (planned !== "ran") {
      if (row.attempts === 0) await failCandidate(db, claim, [await refusedWhy(db, payer)]);
      return "done";
    }
  }
  const next = await candidateRow(db, claim.id);
  if (next?.state !== "writing") return outcome;
  const written = await pay(payer, COST.unwatchedFirst, async () => {
    if (!(await holdsClaim(db, claim))) return;
    const problem = await candidateProblem(db, next);
    if (problem) return failCandidate(db, claim, [problem]);
    await writeCandidate(db, claim).catch(async (e: unknown) => {
      // As with planning: a spend cap fails the first chapter, as it always has; any other error is a try that threw (thrownTry).
      if (!isCapHalt(e)) throw e;
      console.error(`author story ${claim.id} failed`, safeMessage(e));
      await failCandidate(db, claim, [OPENING_FAILED]);
    });
  });
  // As for planning, a first run's refused writing ends it; a later run is left as it is, for recovery to send again.
  if (written !== "ran" && row.attempts === 0) await failCandidate(db, claim, [await refusedWhy(db, payer)]);
  return "done";
}

/**
 * Draws the cover of an asked title once it is ready, as the asking reader: on their own OpenAI key when they have one,
 * else on the site's, held to the site's limits for that reader. Failures are logged; a title without a cover is still a title.
 */
export async function drawAskedCover(askKey: string) {
  const db = storyDb();
  const asked = await askedTitle(db, askKey);
  if (asked?.status !== "ready" || !asked.title) return;
  const { slug } = asked.title;
  const row = await db.selectFrom("story_plan_pool").select(["key_owner", "reader_id"]).where("begin_key", "=", `${ASK_PREFIX}${askKey}`).executeTakeFirst();
  await asOwner(db, row?.key_owner ?? null, () => drawPlatesForTitle(db, slug), row?.reader_id ?? null).catch((e: unknown) => console.error(`cover picture for ${slug} failed`, safeMessage(e)));
}

/**
 * Draws the frontispiece of a finished story, as the story's reader: on their own OpenAI key when they have one, else on the
 * site's, under the site's frontispiece cap and limits for that reader, as a cover is. A no-op for a story still being read, one whose
 * world's style draws none, or one already drawn. Failures are logged; a bound edition without a frontispiece is still bound.
 */
export async function drawEditionFrontispiece(storyId: string) {
  const db = storyDb();
  const who = await storyWho(db, storyId);
  await asOwner(db, who.keyOwner, () => drawFrontispiece(db, storyId), who.readerId).catch((e: unknown) => console.error(`frontispiece for story ${storyId} failed`, safeMessage(e)));
}

/**
 * Draws the headpiece pictures of the parts a story has come to, as the story's reader pays (their own key, else the site's under
 * the headpiece cap). A no-op for a story whose kit does not ask for a picture, whose style draws none, or whose pictures are drawn;
 * one picture serves every reader of the place. Failures are logged; a part page with no picture keeps the kit's rule.
 */
export async function drawPartHeadpieces(storyId: string) {
  const db = storyDb();
  const who = await storyWho(db, storyId);
  await asOwner(db, who.keyOwner, () => drawHeadpieces(db, storyId), who.readerId).catch((e: unknown) => console.error(`headpieces for story ${storyId} failed`, safeMessage(e)));
}

const askWho = async (db: Db, askKey: string): Promise<Who> => {
  const waiting = await waitingRequest(db, askKey);
  return waiting ? { readerId: waiting.readerId, keyOwner: waiting.keyOwner } : NOBODY;
};

export type Begun =
  | { ok: true; storyId: string; worldId: string }
  | { ok: false; reason: "no-title" | "not-ready" | "busy" | "bad-terms" | "age"; worldId?: string };

/**
 * Starts a story on a copy of a live title, which stays on the shelf for other readers; the same begin key always
 * gives the same story (and keeps the reader and owner it began with). `who` is the beginning reader, and the key owner when
 * they have a key. Refuses, with the reason, a title that is gone or in a world that is not ready for a story.
 */
export async function begin(slug: string, terms: Terms, beginKey: string, who: Who = NOBODY, viewer?: Viewer): Promise<Begun> {
  const db = storyDb();
  const key = () => db.selectFrom("story_plan_pool").select(["story_id", "world_id"]).where("begin_key", "=", beginKey).executeTakeFirst();
  // A begin key already used gives its story, whatever has happened to the title or its world since.
  const earlier = await key();
  if (earlier?.story_id) return { ok: true, storyId: earlier.story_id, worldId: earlier.world_id };

  const parsedTerms = Terms.safeParse(terms);
  if (!parsedTerms.success) return { ok: false, reason: "bad-terms" };
  // Who is beginning is who may find a title planned from a reader's own world.
  const found = await findTitle(db, slug, { readerId: who.readerId });
  if (!found.ok) return { ok: false, reason: found.reason };
  const { title } = found;
  const worldId = title.world.id;

  let started;
  try {
    started = await startFromTitle(db, title.planId, parsedTerms.data, beginKey, LIMITS.beginsPerHour, who, viewer);
  } catch (e) {
    // Two requests with the same key at once: the other one's story stands.
    const raced = await key();
    if (raced?.story_id) return { ok: true, storyId: raced.story_id, worldId };
    throw e;
  }
  if ("none" in started) {
    const reason = started.none === "busy" ? "busy" : started.none === "not-ready" ? "not-ready" : started.none === "terms" ? "bad-terms" : started.none === "age" ? "age" : "no-title";
    return { ok: false, reason, worldId };
  }
  // Only the request that made the story prepares it: a replay of the key gives the story as it stands.
  if (!started.fresh) return { ok: true, storyId: started.storyId, worldId };
  // A begin key from before the novel rules may give back a story begun under the old ones: closed, but still the reader's to read.
  const payer = await payerOf(db, await storyWho(db, started.storyId));
  await preparing(payer, (models) => prepare(db, started.storyId, { models })).catch((e: unknown) => {
    if (!(e instanceof StoryClosed)) throw e;
  });
  return { ok: true, storyId: started.storyId, worldId };
}

/** True when something the reader needs next is unwritten and nobody is writing it. */
export async function needsWriting(storyId: string): Promise<boolean> {
  const db = storyDb();
  const state = await loadStory(db, storyId);
  const branch = state.chosen.at(-1)?.action ?? "";
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "complete", "error", sql<boolean>`lease_until is not null and lease_until > clock_timestamp()`.as("held")])
    .where("story_id", "=", storyId)
    .where("number", ">=", state.chapter)
    .execute();
  const have = new Map(rows.map((r) => [`${r.number}/${r.branch}`, r]));
  // A chapter that is not the last needs its offer once it is written (choices are worded from its text): a failed
  // preparation after a choice leaves it to be made again. An unwritten chapter is judged by the checks below, so a
  // failed one waits for its bounded retry instead of being written again by every poll.
  // A story at an act break whose next act is not planned has nothing to offer until it is: it needs its act planned (a due run), not more writing.
  if (await dueAct(db, storyId, state)) return true;
  const waiting = awaitedAct(state) !== null;
  if (!waiting && !state.ending && !state.offered[state.chapter] && have.get(`${state.chapter}/${branch}`)?.complete) return true;
  // Only the chapter the reader is on: the chapters behind its choices are written once the reader has chosen them.
  const current = have.get(`${state.chapter}/${branch}`);
  const unwritten = !current || (!current.complete && !current.error && !current.held);
  return unwritten || (await needsRemembering(db, state, have.get(`${state.chapter}/${branch}`)?.complete ?? false, storyId)) || (await worldWorkDue(db, storyId, state));
}

/**
 * True when a chapter the reader has read, or the current one once written, is not yet checked and recorded and has
 * calls left under its cap. Polling then retries it, at the polling interval.
 */
async function needsRemembering(db: Db, state: StoryState, currentWritten: boolean, storyId: string): Promise<boolean> {
  const last = currentWritten ? state.chapter : state.chapter - 1;
  for (let n = 1; n <= last; n++) {
    if (state.recorded.includes(n) && state.findings[n]) continue;
    if (!(await givenUp(db, storyId, n))) return true;
  }
  return false;
}

/**
 * Clears a failed or held chapter the reader is waiting on so it is written again (a held one goes through the release gate again,
 * and a failed one continues after what was written). The one way an error is cleared: a writer that finds one leaves the chapter alone.
 * Bounded: a chapter may be retried a few times a day, counted in the one statement that admits the retry (so concurrent requests
 * cannot pass the cap together, and a chapter the gate holds every time, which fails no prose call, is stopped too); and a story's
 * failed prose calls are capped as before. False when it may not: the chapter then keeps the message it has.
 */
export async function retryFailed(storyId: string): Promise<boolean> {
  const db = storyDb();
  const state = await loadStory(db, storyId).catch((e: unknown) => {
    if (e instanceof StoryClosed) return null;
    throw e;
  });
  if (!state) return false;
  // An act's plan given up on begins again, with its tries; chapters are then judged as they were. A planned act is never given up on: its row is mended first, which leaves a retry
  // of a page that was showing it nothing to do but read the story again.
  await reconcileActs(db, storyId);
  const waitingOn = awaitedAct(state);
  if (waitingOn !== null && gaveUp(await actRow(db, storyId, waitingOn))) return retryAct(db, storyId, waitingOn);
  const branch = state.chosen.at(-1)?.action ?? "";
  const retries = await db
    .selectFrom("model_call")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("stage", "=", "story-chapter")
    .where("unit", "like", `story/${storyId}/%`)
    .where("error", "is not", null)
    .where("created_at", ">", sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  if (Number(retries.n) >= MAX_RETRIES_PER_DAY * 2) return false;
  // A retry clears the chapter's error, so it is held to the chapter's own reservation; an act due is for the act's own reservation.
  if (await budgetBlock(storyId, await writeReserve(db, storyId))) return false;
  const cleared = await db
    .updateTable("story_chapter")
    .set({ error: null, retries: sql<number>`case when retried_at > now() - interval '24 hours' then retries + 1 else 1 end`, retried_at: sql<Date>`now()` })
    .where("story_id", "=", storyId)
    .where("number", "=", state.chapter)
    .where("branch", "=", branch)
    .where("error", "is not", null)
    .where(sql<boolean>`(retried_at is null or retried_at <= now() - interval '24 hours' or retries < ${MAX_RETRIES_PER_DAY})`)
    .returning("number")
    .executeTakeFirst();
  return Boolean(cleared);
}

export async function read(storyId: string): Promise<ReaderStory | null> {
  return storyView(storyDb(), storyId);
}

/**
 * keyOwner is the choosing reader when they have a key of their own, else null. An accepted choice makes it the story's
 * key owner, so the story's later chapters are paid by the chooser's key, or by the site (under the chooser's own limits)
 * when they have none, and never by the key of whoever paid for the earlier ones. A rejected choice changes nothing.
 */
export async function choose(
  storyId: string,
  action: string,
  keyOwner: string | null = null,
  expectedPosition?: StoryPosition,
): Promise<ReaderStory | null> {
  const db = storyDb();
  const story = await storyWho(db, storyId);
  const payer = await payerOf(db, { readerId: story.readerId, keyOwner });
  // A limit that stops the preparation part way finds the choice made: preparing again is all that is left to do.
  let chosen = false;
  await preparing(payer, (models) => {
    if (chosen) return prepare(db, storyId, { models });
    chosen = true;
    return makeChoice(db, storyId, action, { models, keyOwner, expectedPosition });
  });
  return storyView(db, storyId);
}
