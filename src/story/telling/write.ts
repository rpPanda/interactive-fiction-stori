// Writes one chapter into storage, whole paragraph by whole paragraph, as the stream completes them.
//
// A writer claims the row by setting lease_until; the exact timestamp it set is its token, and every later write is
// fenced on it, so a writer that stalled and lost its lease can never overwrite the one that took over. A heartbeat
// renews the lease while the model thinks; if a renewal finds the token gone, the stream is aborted.
//
// Paragraphs once stored are never taken back: the reader may have seen them. Nothing a writer streams is stored until the
// scene, or the whole chapter, is complete and has reached its word floor (WORD_FLOOR): a refused, cut-off or short attempt
// stores nothing. A live writer carries what a cut-off attempt wrote in memory into the next attempt, so the writer continues
// from it. A normal stop, short or empty, and a refusal are the model's own ending and are never gone on from: the next attempt
// begins again from what is stored. A crash or a lost lease loses that memory: after the lease expires, the next writer takes it
// over and starts again from what is stored. That takeover counts against the same daily retry cap as a reader's retry.
//
// A scene, or a whole chapter, is polished (polish.ts) once it is complete, before it is stored. The paragraphs of a resumed
// chapter's stored prefix are never checked.
//
// A chapter after the first with nothing stored is held back whole, whoever is waiting for it, when its story was begun with the output check
// (settings.outputCheck) or, in a story the version 2 director briefs, when the reader has not reached it: nothing of it is stored
// while it streams, and it is marked held
// (story_chapter.gate) before its first word is written. It stays held until the gate releases it, in this order: the
// whole-chapter continuity edit, the developmental review and one revision (a prepared first chapter only, shelf.ts), the consistency
// check (the ledger's and gate.ts's, with at most one repair: memory/repair.ts; gate.ts for a chapter after the first), then the output
// check (checks/output.ts) with its own repair or a hold. A draft that fails part way is
// discarded, not stored; a chapter the gate held back, and one the reader has since reached, are written again through the
// gate, and none of them is ever released unchecked. A consistency check that cannot be made releases the chapter as written
// and is logged; the output check still applies to it. A chapter with paragraphs already stored is never moved
// to held, which would clear what a reader may have read: it is resumed live. Only an explicit retry (service.ts retryFailed)
// clears a chapter's error, so a writer that finds one leaves the chapter alone. An attempt cut off stores nothing of what it
// wrote. A live chapter is read for the output check once it is complete, and what is found is recorded for the author, never
// taken back. A prepared first chapter (shelf.ts) is held whole from its first word, as a chapter after the first is: no reader is waiting
// for it. A reader's first chapter streams live, as it always did, unless it was already held. A template opening (a requested title's or an
// author candidate's first chapter, shelf.ts) is withheld as a prepared one is, but takes only the output check: nothing of it is stored
// before its final text passes, and no reader sees it before then. A prefix an earlier writer stored on one is taken back under the lease,
// and the writer goes on from it in memory.
//
// A chapter of a story begun with the scene form (src/story/scenes.ts, brief.scenes) is written one scene at a time, each scene
// its own streamed call that is given the chapter's brief, the scenes before it and its own scene brief; code sets the scene break
// before each scene after the first. A live chapter stores each scene once it is complete and polished, so the reader is read to scene after
// scene. A held chapter writes all its scenes in memory, polishes the whole once, and goes through the one gate above, then the
// one fenced write: nothing of it is ever stored before. A call that fails is tried again from the scene it failed in, carrying
// what it wrote of that scene in memory when it was cut off, the chapter's attempts being counted over all its scenes; the scenes written before it stand.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { safeMessage } from "@/src/llm/redact";
import { raisedOutputCap, wasCutOff } from "@/src/llm/raise";
import { roleChoice, siteProseFallback } from "@/src/llm/providers";
import { Brief } from "@/src/story/brief";
import { wordsIn } from "@/src/story/chapter-size";
import { releaseStoryChapter, reviewStoryChapter } from "@/src/story/checks/output";
import { genreOf } from "@/src/story/plan";
import { inScenes, openingLines, sceneStartsOf, scenesByStarts, scenesWhole, wordsOf } from "@/src/story/scenes";
import { takeAction, type StoryState } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import { loadSpeechSamples, loadWorldMaterial, passageTexts } from "@/src/story/world";
import { readerWorldAtPin } from "@/src/world/reader-world";
import { evidenceLine, inChapterOrder, recall, requiredFactIds } from "@/src/story/memory/recall";
import { checksBeforeRelease, repairBeforeRelease } from "@/src/story/memory/repair";
import { developmentalSendBack } from "./developmental";
import { untakenOutcomes, type Route } from "./gate";
import { chapterContext, voicePassageAddresses } from "./context";
import { editChapter, floorOf, WORD_FLOOR } from "./edit";
import { polishChapter } from "./polish";
import { scenePrompt, writerPrompt } from "./prompt";
import { streamProse } from "./stream";
import { parseMark, plainChapter, separateMarks, typeset } from "./typeset";

const LEASE_SECONDS = 90;
const ABANDONED_ERROR = "The writer stopped before the chapter was finished.";
export const MAX_RETRIES_PER_DAY = 3;
/** Chapters the writer gets in full before this one (plan: "the last two or three chapters verbatim"). A chapter in scenes is three or four times as long, so the writer gets one. */
const VERBATIM = 2;
const VERBATIM_IN_SCENES = 1;
const RECALL_MS = 20_000;
const HEARTBEAT_MS = 20_000;
/** How long the output check of a chapter may take, its repair and second reading included: a slower one holds a chapter that is held, as one that cannot be made does, and a live chapter is left unread. */
export const OUTPUT_CHECK_MS = Number(process.env.STORY_OUTPUT_CHECK_MS ?? 120_000);
/** A stalled provider must not hold a chapter for ever: an attempt is cut off after this. */
const ATTEMPT_MS = 4 * 60_000;
/** Attempts on the writer's own model; on the site's key one more follows on the fallback provider, when one is set. */
export const ATTEMPTS = 2;
/** The chapter writer's output and reasoning budget: Terra/high uses more room than the prose alone, and a cut-off attempt is raised. */
export const CHAPTER_OUTPUT_CAP = 32_000;
/** Max-effort calls need more room for adaptive thinking before their prose; a cut-off attempt can still rise to 64k. */
export const MAX_EFFORT_OUTPUT_CAP = 48_000;
/** In bytes, the bound tokenBound measures: chapter requests have run to about 6k tokens (25 KB); a third chapter with two before it and a resumed draft stays under this. */
export const CHAPTER_INPUT_CAP = 80_000;
/** Scene prose and reasoning share this cap; a cut-off scene is retried once at the raised cap. */
export const SCENE_OUTPUT_CAP = 24_000;
/** In bytes: a scene's request holds the same sheet (25 KB), the chapter before it (up to 5,000 words, 30 KB) and the chapter so far (up to 30 KB more). */
export const SCENE_INPUT_CAP = 100_000;
const outputCapFor = (reasoningEffort: string | null, regularCap: number) =>
  reasoningEffort === "max" ? MAX_EFFORT_OUTPUT_CAP : regularCap;
/** The writer chosen on the bench (eval/prose-bench/verdict-2026-12-09.md). */
export const proseModel = () => roleChoice("prose", "high");

export interface ChapterKey {
  storyId: string;
  number: number;
  /** The action that leads to this chapter, or "" for the first. */
  branch: string;
}

/**
 * Whether the chapter being written ends the story, and so tells the truth: the current one, or the one behind an
 * offered choice. Every ending tells it; no chapter before the last does.
 */
export function endsStory(state: StoryState, k: ChapterKey): boolean {
  // The current chapter is the chosen branch's only: a sibling written ahead before the choice keeps its own ending.
  if (k.number === state.chapter) return k.branch === (state.chosen.at(-1)?.action ?? "") && state.ending !== null;
  if (k.number !== state.chapter + 1) return false;
  try {
    return takeAction(state, k.branch).ending !== null;
  } catch {
    // Not a legal next step: treat it as not the last, which only hides more.
    return false;
  }
}

/** A brief's words, for recalling the facts most relevant to it. */
const briefText = (b: Brief) => [b.setting.place, b.setting.time, ...b.present, ...b.must, ...b.should, b.hook].join("\n");

/** Whole paragraphs in text so far: all but the last, unless the text is finished. */
export function wholeParagraphs(text: string, finished: boolean): string[] {
  const parts = separateMarks(text, finished).split(/\n\s*\n/).map((p) => p.trim());
  return (finished ? parts : parts.slice(0, -1)).filter(Boolean).map(typeset);
}

/** A scene's own paragraphs: the scene break between scenes is code's to set, so any the writer wrote anyway is dropped. A form's own head (`@heading` in a statement or a document) is the writer's, and stays. */
const ownParagraphs = (paragraphs: string[]) => paragraphs.filter((p) => parseMark(p)?.mark !== "break");

/** Milliseconds only, so the token survives the round trip through a JavaScript Date exactly. */
const newLease = () => sql<Date>`date_trunc('milliseconds', clock_timestamp() + make_interval(secs => ${LEASE_SECONDS}))`;

const row = (db: Db, k: ChapterKey) =>
  db.updateTable("story_chapter").where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch);

/**
 * Takes the chapter if nobody holds it, it is not done and it has no error. An expired lease is a takeover, counted against the same daily retry cap
 * as a reader's retry; after the cap, it leaves an error instead. Returns the lease token, or null. A chapter with an error is left alone.
 */
export async function claim(db: Db, k: ChapterKey): Promise<Date | null> {
  const expired = sql<boolean>`lease_until is not null and lease_until < clock_timestamp()`;
  const capped = sql<boolean>`retried_at is not null and retried_at > clock_timestamp() - interval '24 hours' and retries >= ${MAX_RETRIES_PER_DAY}`;
  const takeover = sql<boolean>`${expired} and not (${capped})`;
  const taken = await row(db, k)
    .set({
      error: sql<string | null>`case when ${expired} and ${capped} then ${ABANDONED_ERROR} else error end`,
      lease_until: sql<Date | null>`case when ${expired} and ${capped} then null else ${newLease()} end`,
      retries: sql<number>`case when ${takeover} then case when retried_at > clock_timestamp() - interval '24 hours' then retries + 1 else 1 end else retries end`,
      retried_at: sql<Date | null>`case when ${takeover} then clock_timestamp() else retried_at end`,
    })
    .where("complete", "=", false)
    .where("error", "is", null)
    .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", sql<Date>`clock_timestamp()`)]))
    .returning("lease_until")
    .executeTakeFirst();
  return taken?.lease_until ?? null;
}

/** A fenced update: applies only while this writer still holds the lease. Returns the new token, or null if lost. */
export async function fenced(db: Db, k: ChapterKey, token: Date, changes: { paragraphs?: string[]; sceneStarts?: number[]; complete?: boolean; error?: string; gate?: "held" | "released" }) {
  const done = changes.complete || changes.error !== undefined;
  const updated = await row(db, k)
    .set({
      ...(changes.paragraphs ? { paragraphs: JSON.stringify(changes.paragraphs) } : {}),
      ...(changes.paragraphs?.length ? { first_visible_at: sql<Date>`coalesce(first_visible_at, clock_timestamp())` } : {}),
      ...(changes.sceneStarts ? { scene_starts: JSON.stringify(changes.sceneStarts) } : {}),
      ...(changes.complete ? { complete: true } : {}),
      ...(changes.error !== undefined ? { error: changes.error } : {}),
      ...(changes.gate ? { gate: changes.gate } : {}),
      lease_until: done ? null : newLease(),
    })
    .where("lease_until", "=", token)
    .returning("lease_until")
    .executeTakeFirst();
  if (!updated) return null;
  return updated.lease_until ?? token;
}

/**
 * The chapters before this one, in order, for the writer's story so far. Chapter n was reached by the (n-1)th choice,
 * so chosen must hold the choices up to the chapter before. Null if any of them is not yet complete.
 */
async function storySoFar(db: Db, storyId: string, chosen: { after: number; action: string }[], upTo: number, verbatim: number): Promise<string | null> {
  if (upTo <= 1) return "This is the first chapter.";
  const branches = ["", ...chosen.map((c) => c.action)];
  if (branches.length < upTo - 1) return null;
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "title", "paragraphs", "complete"])
    .where("story_id", "=", storyId)
    .where("number", "<", upTo)
    .execute();
  const chapters: string[] = [];
  // The last two chapters verbatim; earlier ones reach the writer through recalled facts.
  for (let i = Math.max(0, upTo - 1 - verbatim); i < upTo - 1; i++) {
    const r = rows.find((x) => x.number === i + 1 && x.branch === branches[i]);
    if (!r?.complete) return null;
    chapters.push(`Chapter ${i + 1}: ${r.title}\n\n${plainChapter(r.paragraphs as string[]).text}`);
  }
  return chapters.join("\n\n");
}

/**
 * Writes a chapter that has been planned (its row and brief exist) once every chapter before it is written.
 * Returns quietly if it cannot start yet, another writer holds it, or it is complete. Up to two attempts, the second
 * continuing from what the first stored, unless the caller opts out with `noRetry`. On the site's key, when both fail
 * and a fallback provider is set, a third attempt on it continues the same way; a reader's own key pays for its own
 * provider only and has none. A scene-planned chapter can opt into the existing whole-chapter path with `wholeChapter: true`;
 * scene-by-scene remains the default. A prepared first chapter (`prepared: true`, shelf.ts) also gets the developmental review. An
 * unwatched template opening is withheld for its output check without taking the prepared/held chapter pipeline.
 * When attempts fail, the row keeps the error and is let go.
 */
export async function writeChapter(db: Db, k: ChapterKey, options: { noRetry?: boolean; wholeChapter?: true; prepared?: true } = {}): Promise<void> {
  const state = await loadStory(db, k.storyId);
  const soFar = await storySoFar(db, k.storyId, state.chosen, k.number, inScenes(state.settings) ? VERBATIM_IN_SCENES : VERBATIM);
  if (soFar === null) return;
  let token = await claim(db, k);
  if (!token) return;

  const current = await db
    .selectFrom("story_chapter")
    .select(["brief", "paragraphs", "gate", "scene_starts"])
    .where("story_id", "=", k.storyId)
    .where("number", "=", k.number)
    .where("branch", "=", k.branch)
    .executeTakeFirstOrThrow();
  const brief = Brief.parse(current.brief);
  const story = await db.selectFrom("story").select(["world_id", "world_seq", "read_world_id", "read_world_ops"]).where("id", "=", k.storyId).executeTakeFirstOrThrow();
  // A story that begins at an entry seat reads the book only up to the seat's part: its voice passages and anchor too.
  // A story begun in a reader's world reads it at the story's pin, as its plan and casting did, and as it stood when the story began (an update of the reader's world later does not change it).
  const readerWorldId = await readerWorldAtPin(db, story.read_world_id, story.world_id, story.world_seq);
  const world = await loadWorldMaterial(db, story.world_id, story.world_seq, { asOf: state.plan?.asOf, ...(readerWorldId ? { readerWorldId, readerWorldOps: story.read_world_ops, forStory: k.storyId } : {}) });
  const passages = await passageTexts(db, voicePassageAddresses(world));
  const anchor = await passageTexts(db, world.anchor?.passages ?? []);
  let written = current.paragraphs as string[];

  let abort = new AbortController();
  let held = true;
  // Fenced writes go one at a time: two at once would race on the token, and the loser would think the lease lost.
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
  const write = (changes: Parameters<typeof fenced>[3]) =>
    exclusive(async () => {
      if (!held || !token) return false;
      const renewed = await fenced(db, k, token, changes);
      if (renewed) token = renewed;
      else {
        held = false;
        abort.abort();
      }
      return Boolean(renewed);
    });
  /**
   * Marks the chapter held, under the lease, against the row as it is now: the decision to hold is not the one this writer made when it looked.
   * Text a reader may have read (a live writer's prefix, left when its run stopped) is never moved to held, nor cleared: "stored" says so and the
   * chapter is resumed live. A template opening is the exception (`takeBack`): no reader has seen one, so its stored prefix is cleared here, and
   * the writer goes on from that prefix in memory.
   */
  const markHeld = (takeBack: boolean) =>
    exclusive(async (): Promise<"held" | "stored" | "lost"> => {
      if (!held || !token) return "lost";
      const marked = await row(db, k)
        .set({ gate: "held", lease_until: newLease(), ...(takeBack ? { paragraphs: JSON.stringify([]), first_visible_at: null, scene_starts: null } : {}) })
        .where("lease_until", "=", token)
        .$if(!takeBack, (q) => q.where(sql<boolean>`jsonb_array_length(paragraphs) = 0`))
        .returning("lease_until")
        .executeTakeFirst();
      if (marked) {
        token = marked.lease_until ?? token;
        return "held";
      }
      const now = await db.selectFrom("story_chapter").select("lease_until").where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).executeTakeFirst();
      if (now?.lease_until?.getTime() === token.getTime()) return "stored";
      held = false;
      abort.abort();
      return "lost";
    });
  const heartbeat = setInterval(() => void write({}).catch(() => undefined), HEARTBEAT_MS);

  try {
    const speechSamples = await loadSpeechSamples(db, story.world_id, story.world_seq, {
      asOf: state.plan?.asOf,
      ...(readerWorldId ? { readerWorldId, readerWorldOps: story.read_world_ops } : {}),
    }).catch((error: unknown) => {
      console.error(`checked speech samples unavailable for world ${story.world_id}: ${safeMessage(error)}`);
      return new Map<string, string[]>();
    });
    // Recalled under the lease, and bounded: a slow recall writes the chapter without it rather than late.
    // Cancelled, not abandoned, at the deadline: no embedding request outlives this writer's reservation.
    const recalled = await recall(db, k.storyId, state, briefText(brief), {
      required: requiredFactIds(state, { place: brief.setting.place, present: brief.present }),
      unit: `story/${k.storyId}/recall/${k.number}`,
      signal: AbortSignal.timeout(RECALL_MS),
    }).catch(() => []);
    if (!held) return;
    const ctx = { ...chapterContext(state, brief, world, passages, soFar, endsStory(state, k), anchor, speechSamples, k.branch), memory: inChapterOrder(recalled).map(evidenceLine) };
    let error = "not attempted";
    // Every chapter is the prose role's, a key chapter too: the strong role is the director's (the planners and the showrunner), and the prose is not its job.
    const primary = proseModel();
    // A chapter that was ever held stays held: its retries, even one the reader waits on, go through the gate again (the column `gate`, not `error`, says so).
    const wasHeld = current.gate === "held";
    const stored = (current.paragraphs as string[]).length > 0;
    const prepared = Boolean(options.prepared);
    const checking = checksBeforeRelease(wasHeld ? { ...state, chapter: Math.min(state.chapter, k.number - 1) } : state, k.number);
    const start = await db
      .selectFrom("story_operation")
      .select("actor")
      .where("story_id", "=", k.storyId)
      .where("kind", "=", "story.start")
      .executeTakeFirstOrThrow();
    const templateOpening = k.number === 1 && k.branch === "" && state.settings?.outputCheck === true && start.actor === "shelf";
    // A retried prepared shelf title still follows its existing held path. Requested titles and author candidates have no
    // reader-free shelf row, so their held retries remain output-check-only too.
    const preparedTemplate =
      prepared ||
      (wasHeld &&
        templateOpening &&
        Boolean(
          await db
            .selectFrom("story_plan_pool")
            .select("id")
            .where("story_id", "=", k.storyId)
            .where("reader_id", "is", null)
            .executeTakeFirst(),
        ));
    // A chapter after the first with nothing stored is held whoever is waiting for it: the reader has not seen any of it, so it can still be checked or kept back.
    // A prepared first chapter is held the same way, though no reader waits for it. A reader's first chapter streams live unless it was already held.
    // A chapter with paragraphs stored and no hold on it is a live chapter, whatever this writer saw of the story: its prefix may have been read, and is resumed.
    const outputOnlyOpening = templateOpening && !preparedTemplate;
    let holding = (wasHeld && !outputOnlyOpening) || (!stored && (prepared || (k.number > 1 && (checking || Boolean(state.settings?.outputCheck)))));
    let withheld = holding || outputOnlyOpening;
    if (withheld) {
      if (wasHeld) {
        // Held chapters store nothing; a draft that somehow remains is discarded.
        written = [];
        if (stored) await write({ paragraphs: [] });
      } else {
        // The decision is made again under the lease, against what the row holds now. A template opening's prefix, if any, is kept in memory.
        const marked = await markHeld(outputOnlyOpening);
        if (marked === "lost") return;
        withheld = marked === "held";
        holding = holding && withheld;
      }
      if (!held) return;
    }
    // Every template opening's final text is checked, even one that resumes a stored prefix: nothing is complete without it.
    const releaseCheck = holding || templateOpening;
    const fallback = primary.keyOwner == null ? siteProseFallback() : null;
    const attempts = options.noRetry ? 1 : fallback ? ATTEMPTS + 1 : ATTEMPTS;
    const unit = `story/${k.storyId}/${k.number}/${k.branch || "start"}`;
    // The paragraph each scene begins at, for a chapter in scenes: code's own, kept beside the text and never read back from it.
    let starts: number[] | undefined;
    /** What follows a chapter's text, however it was written: the gate for a held chapter, the one fenced write, the output check of a live one. */
    const release = async () => {
      // The one release gate. Nothing of a held chapter has been stored, so it may still be changed, in this order: the
      // whole-chapter continuity edit, the developmental review and one revision (a prepared first chapter only), the consistency check (the ledger's and gate.ts's) with at most one repair, then the output
      // check against the world's rating, the minors rule and what the story keeps for its end, with one repair of the flagged
      // paragraphs and a second reading (checks/output.ts), else the chapter is held with its reason. Then the one fenced write releases it.
      if (holding) {
        const edited = await editChapter(db, ctx, `${unit}/edit`, written, genreOf(state.plan!).editorNotes, abort.signal, starts);
        if (!held) return;
        written = edited.paragraphs;
        if (edited.sceneStarts) starts = edited.sceneStarts;
        if (edited.status === "rejected") {
          console.error(`editor reply rejected for chapter ${k.number} of ${k.storyId}: ${edited.reason ?? "no valid edit response"}`);
        }
        if (prepared) {
          const developmental = await developmentalSendBack(db, ctx, `${unit}/developmental`, written, {
            signal: abort.signal,
            ...(starts ? { sceneStarts: starts } : {}),
          });
          written = developmental.paragraphs;
          if (developmental.sceneStarts) starts = developmental.sceneStarts;
          if (!held) return;
        }
        // The ledger's check and the consistency check read the chapter together, each under its own limit (repair.ts, gate.ts). The first
        // chapter has no consistency check: it has no route.
        if (checking) {
          const route: Route | null = k.number > 1 ? { number: k.number, brief, plan: state.plan!, protagonist: state.settings!.protagonist, earlier: (await storySoFar(db, k.storyId, state.chosen, k.number, k.number)) ?? "", untaken: untakenOutcomes(state, k) } : null;
          const checked = await repairBeforeRelease(db, k.storyId, state, written, route, `${unit}/live`, abort.signal);
          if (!held) return;
          written = checked.paragraphs;
        }
      }
      if (!written.length) {
        await write({ paragraphs: [], error: "This chapter had no paragraphs and could not be released." });
        return;
      }
      if (releaseCheck) {
        const released = await releaseStoryChapter(db, state.settings ?? null, { plan: state.plan!, rating: world.rating, last: endsStory(state, k), brief, paragraphs: written, unit, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(OUTPUT_CHECK_MS)]) });
        if (!held) return;
        if (!released.ok) {
          await write({ paragraphs: [], error: released.message });
          return;
        }
        written = released.paragraphs;
      }
      const done = await write({ paragraphs: written, ...(starts ? { sceneStarts: starts } : {}), complete: true, ...(releaseCheck ? { gate: "released" as const } : {}) });
      // A chapter streamed live (to a reader who is waiting, or resumed after an attempt that stored text) is read once it is complete:
      // text the reader may have read is never taken back, so a finding is recorded for the author's review (checks/flags.ts) and the chapter stands.
      if (done && !releaseCheck) {
        const issues = await reviewStoryChapter(db, k.storyId, state.settings ?? null, { plan: state.plan!, rating: world.rating, last: endsStory(state, k), brief, paragraphs: written, unit, signal: AbortSignal.timeout(OUTPUT_CHECK_MS) }, k.number).catch((e: unknown) => {
          if (e instanceof BuildHalt) return null;
          console.error(`output review of chapter ${k.number} of ${k.storyId} failed`, e);
          return null;
        });
        // A first chapter the review reads clean is released: the evidence shelf.ts needs to shelve it. reviewStoryChapter returns no findings
        // for a story without the check, which is not a clean reading, so that setting is checked here too.
        if (issues?.length === 0 && k.number === 1 && state.settings?.outputCheck) await row(db, k).set({ gate: "released" }).where("complete", "=", true).where("error", "is", null).where("gate", "is", null).execute();
      }
    };

    // A chapter in scenes: each scene is a call of its own, from the first scene not yet written. Every paragraph stored is kept: a resumed
    // writer adds after them and changes none, and where a scene begins is read from `starts`, never from the text, whose marks and headings are the model's.
    if (brief.scenes && !options.wholeChapter) {
      const scenes = brief.scenes;
      const sceneOutputCap = outputCapFor(primary.reasoningEffort, SCENE_OUTPUT_CAP);
      let failures = 0;
      // The cap of the scene being written: the scene cap, and once raised the one retry a cut-off scene is given (a scene after it starts again at the scene cap).
      let sceneCap = sceneOutputCap;
      // The words the last attempt at this scene ran to, when it stopped short of its floor: the next attempt is told them, and begins again.
      let shortWords: number | undefined;
      // The scenes with text in `written`, and of those the whole ones: for a live chapter what its stored paragraphs hold, for a held one what this run has written.
      let ledger = sceneStartsOf(written, current.scene_starts);
      let whole = scenesWhole(brief, written, ledger);
      // What the chapter holds when the last scene was kept: stored for a live chapter, written and gated for a held one. An attempt that is not
      // a cut-off begins again from here, so no text of its own ending (a refusal, a stop too early) is gone on from.
      let kept = { written, ledger };
      while (whole < scenes.length && held) {
        const stored = scenesByStarts(written, ledger);
        const before = stored.slice(0, whole);
        // A scene begun and cut off goes on from its own text: stored text, or what a live writer carries in memory from a cut-off attempt.
        const partial = stored[whole] ?? [];
        const base = written.slice(0, ledger[whole] ?? written.length);
        const lead = partial.length ? [] : openingLines(brief, whole + 1);
        const startsNow = partial.length ? ledger : [...ledger, base.length];
        const attempt = failures + 1;
        const onFallback = attempt > ATTEMPTS;
        const last = whole + 1 === scenes.length;
        abort = new AbortController();
        const deadline = setTimeout(() => abort.abort(), ATTEMPT_MS);
        const owed = Math.max(0, Math.ceil(scenes[whole].wordRange.min * WORD_FLOOR) - wordsOf(partial));
        const result = await streamProse(db, onFallback ? fallback! : primary, scenePrompt(ctx, whole + 1, before, partial, shortWords), {
          stage: "story-chapter",
          unit: `${unit}/scene-${whole + 1}`,
          maxOutputTokens: sceneCap,
          maxInputTokens: SCENE_INPUT_CAP,
          minWords: owed,
          noRetry: true,
          attempt,
          fallbackUsed: onFallback,
          signal: abort.signal,
        }).finally(() => clearTimeout(deadline));
        if (!held) return;
        if (result.error) {
          error = result.error;
          failures++;
          if (wasCutOff(result.error)) sceneCap = raisedOutputCap(sceneOutputCap);
          // A scene that stopped short of its floor is written again from its start, told the words it ran to.
          const ran = wordsIn(result.text);
          shortWords = !result.cutOff && ran > 0 && ran < owed ? wordsOf(partial) + ran : undefined;
          // A cut-off scene carries what it wrote, in memory, into the next attempt, which goes on from it. Any other ending is no text
          // to go on from: the next attempt begins again from what was kept. A held chapter always begins again from what was kept.
          if (!withheld && result.cutOff) {
            const carried = ownParagraphs(wholeParagraphs(result.text, false));
            const scene = [...partial, ...(partial.length || !carried.length ? [] : lead), ...carried];
            written = [...base, ...scene];
            if (scene.length) ledger = startsNow;
          } else {
            written = kept.written;
            ledger = kept.ledger;
          }
          if (!withheld && !(await write({}))) return;
          if (failures >= attempts) break;
          continue;
        }
        const drafted = ownParagraphs(wholeParagraphs(result.text, true));
        written = [...base, ...partial, ...lead, ...drafted];
        ledger = startsNow;
        // A live chapter's scene is polished as it ends and stored at once; a held chapter is polished whole, below, with the gate.
        if (!holding) {
          // From what was kept: the stored paragraphs of a resumed scene are never checked again.
          written = await polishChapter(db, ctx, `${unit}/polish/${whole + 1}`, written, kept.written.length, abort.signal, last);
          if (!held) return;
          if (!withheld && !last && !(await write({ paragraphs: written, sceneStarts: ledger }))) return;
        }
        kept = { written, ledger };
        whole++;
        sceneCap = sceneOutputCap;
        shortWords = undefined;
      }
      if (!held) return;
      if (whole < scenes.length) {
        await write({ error });
        return;
      }
      if (holding) {
        written = await polishChapter(db, ctx, `${unit}/polish`, written, 0, abort.signal);
        if (!held) return;
      }
      starts = ledger;
      await release();
      return;
    }
    // The cap of the next attempt: the chapter cap, and after one cut off by it the raised cap, for the attempts that follow.
    const chapterOutputCap = outputCapFor(primary.reasoningEffort, CHAPTER_OUTPUT_CAP);
    let cap = chapterOutputCap;
    for (let attempt = 1; attempt <= attempts && held; attempt++) {
      const onFallback = attempt > ATTEMPTS;
      const prefix = written;
      abort = new AbortController();
      const deadline = setTimeout(() => abort.abort(), ATTEMPT_MS);
      const owed = Math.max(0, floorOf(brief) - wordsOf(prefix));
      const result = await streamProse(db, onFallback ? fallback! : primary, writerPrompt(ctx, undefined, prefix), {
        stage: "story-chapter",
        unit: `story/${k.storyId}/${k.number}/${k.branch || "start"}`,
        maxOutputTokens: cap,
        maxInputTokens: CHAPTER_INPUT_CAP,
        minWords: owed,
        noRetry: true,
        attempt,
        fallbackUsed: onFallback,
        signal: abort.signal,
      }).finally(() => clearTimeout(deadline));
      if (!held) return;
      if (result.error) {
        error = result.error;
        if (wasCutOff(result.error)) cap = raisedOutputCap(chapterOutputCap);
        // A held chapter's draft is discarded and written again from its start. A cut-off chapter carries what it wrote, in memory, into the
        // next attempt, which goes on from it; any other ending begins again from what is stored.
        if (withheld) {
          written = [];
          continue;
        }
        written = result.cutOff ? [...prefix, ...wholeParagraphs(result.text, false)] : (current.paragraphs as string[]);
        if (!withheld && !(await write({}))) return;
        continue;
      }
      const finished = wholeParagraphs(result.text, true);
      const drafted = [...prefix, ...finished];
      // A held chapter is polished whole from what it wrote this run: a prefix it took back was polished when it was stored, and is not checked
      // again, as a live chapter's stored paragraphs never are.
      written = await polishChapter(db, ctx, `story/${k.storyId}/${k.number}/${k.branch || "start"}/polish`, drafted, withheld ? prefix.length : (current.paragraphs as string[]).length, abort.signal);
      if (!held) return;
      await release();
      return;
    }
    if (held) await write({ error });
  } catch (e) {
    // A reader's monthly limit stopped this writer: let go of this chapter's claim, and only this one (by its own token), so
    // writing resumes at once when the limit is raised. Nothing is marked failed; other writers' chapters are theirs.
    // Any other failure is the chapter's error, kept until a reader retries it (retryFailed), so no claim retakes it.
    if (held && token) {
      clearInterval(heartbeat);
      await queue;
      const release = e instanceof BuildHalt ? { lease_until: null } : { error: safeMessage(e), lease_until: null };
      await row(db, k).set(release).where("lease_until", "=", token).execute().catch(() => undefined);
    }
    throw e;
  } finally {
    clearInterval(heartbeat);
  }
}
