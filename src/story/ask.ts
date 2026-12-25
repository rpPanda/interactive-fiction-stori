// "Ask for another": a title planned for one reader who asked. The request is a row in story_plan_pool (no schema
// change) that is never on the shelf: it is taken from the start (taken_at), so it is not free, not counted, not in
// tonight's three, and it counts against the hourly limit like a begin. Its begin key is `ask/<the reader's key>`, so
// the same key is the same request. The row's plan says where it stands: {"ask":"planning"}, {"ask":"failed",
// "problems":[…]}, or, once planned, the plan itself. Like any title it opens by its slug (titles.ts findTitle).
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { withAdvisoryLock } from "@/src/db/lock";
import type { Viewer } from "@/src/publishing/visibility";
import { currentReaderWorld } from "@/src/world/reader-world";
import { visibilityOf, worldOpenToOthers, type WorldGate } from "@/src/publishing/visibility";
import { askedWorldGate } from "@/src/publishing/gates";
import { visibleTo } from "./title-access";
import { readyWorlds } from "@/src/world/ready";
import { NOBODY, type Who } from "@/src/keys/run";
import { ASK_PREFIX, lockReadyWorld, planAsked, titled, type CastTerms } from "./pool";
import { CastSettings, isCustomCast, SeatId } from "./cast-policy";
import { DEFAULT_GENRE, genreHasAdultOnlyRoles, offersGenre } from "./genres";
import { ageOf } from "./age";
import { NarrationTerms, ProtagonistAbout, type Canon, type Length } from "./terms";
import { listing, type Row, type Title } from "./titles";

export type AskStatus = "planning" | "ready" | "failed";
export type ReadyNotice = "none" | "pending" | "attempting" | "sent" | "failed" | "cancelled";
const READY_NOTICES: readonly ReadyNotice[] = ["none", "pending", "attempting", "sent", "failed", "cancelled"];
export const readyNoticeOf = (value: string): ReadyNotice => (READY_NOTICES.includes(value as ReadyNotice) ? (value as ReadyNotice) : "none");

const keyOf = (askKey: string) => `${ASK_PREFIX}${askKey}`;
/** The most runs of planning or of the first chapter a request gets; mirrors AUTHOR_ATTEMPTS (author-story.ts). */
export const ASK_ATTEMPTS = 2;
/** Why paid work for a request is held by its payer's budget, or null when it may run. The caller supplies it. */
export type AskBudgetProbe = (askKey: string) => Promise<string | null>;
/** What an ask wants besides its canon and length and the cast: a genre other than the default, and how it is told. */
export interface AskExtras {
  genre?: string;
  narration?: NarrationTerms;
}

const planning = (canon?: Canon, length?: Length, cast: CastTerms = {}, extras: AskExtras = {}) => ({
  ask: "planning",
  ...(cast.readerWorldId ? { readerWorld: cast.readerWorldId } : {}),
  ...(cast.protagonistAbout ? { protagonistAbout: cast.protagonistAbout } : {}),
  ...(canon ? { canon } : {}),
  ...(length ? { length } : {}),
  ...(cast.cast ? { cast: cast.cast } : {}),
  ...(cast.seat ? { seat: cast.seat } : {}),
  ...(extras.genre && extras.genre !== DEFAULT_GENRE ? { genre: extras.genre } : {}),
  ...(extras.narration && Object.keys(extras.narration).length ? { narration: extras.narration } : {}),
});

/** What a stored request holds of the reader's cast and seat, read as the settings read them: anything that does not fit is dropped, so a damaged request plans as the plain one. */
const castTermsOf = (plan: unknown): CastTerms => {
  const raw = (plan && typeof plan === "object" ? plan : {}) as { cast?: unknown; seat?: unknown; readerWorld?: unknown; protagonistAbout?: unknown };
  const cast = CastSettings.safeParse(raw.cast);
  const seat = SeatId.safeParse(raw.seat);
  const readerWorld = z.uuid().safeParse(raw.readerWorld);
  const protagonistAbout = ProtagonistAbout.safeParse(raw.protagonistAbout);
  return {
    ...(cast.success ? { cast: cast.data } : {}),
    ...(seat.success ? { seat: seat.data } : {}),
    ...(readerWorld.success ? { readerWorldId: readerWorld.data } : {}),
    ...(protagonistAbout.success && protagonistAbout.data ? { protagonistAbout: protagonistAbout.data } : {}),
  };
};

/** What a stored request holds of the genre and the narration asked for, read as the terms read them: a damaged request plans as the plain one. */
const extrasOf = (plan: unknown): AskExtras => {
  const raw = (plan && typeof plan === "object" ? plan : {}) as { genre?: unknown; narration?: unknown };
  const narration = NarrationTerms.safeParse(raw.narration);
  return { ...(typeof raw.genre === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(raw.genre) ? { genre: raw.genre } : {}), ...(narration.success ? { narration: narration.data } : {}) };
};

/** Whether a world is ready for a story and not archived: asked of every paid step, since a world may be taken back after the ask. */
export const worldIsReady = async (db: Db, worldId: string) => (await readyWorlds(db)).some((w) => w.id === worldId);

/**
 * Starts a request for a title in a ready world, for this reader alone. The same key is the same request. Refused when
 * the world is not ready, or when the hourly limit on begins and asks is reached. `who`, the asking reader (and whose key
 * pays, when they have one), is kept on the request: that key pays for its plan and first chapter.
 */
export async function askForTitle(
  db: Db,
  worldId: string,
  askKey: string,
  perHour = Infinity,
  who: Who = NOBODY,
  viewer?: Viewer,
  /**
   * What the reader wants that changes what is planned: "begins after they end", a medium or novel length, a genre the world
   * offers, who is in the cast and where the story begins; and how it is told, which goes with the plan to the begin. The
   * others are applied when the story begins.
  */
  terms: { canon?: Canon; length?: Length } & CastTerms & AskExtras = {},
  emailWhenReady = false,
): Promise<{ ok: true; fresh: boolean } | { ok: false; reason: "not-ready" | "busy" | "genre" | "age" | "verification-required" }> {
  return db.transaction().execute(async (trx) => {
    // The same lock as begins, so the hourly limit holds across both.
    await sql`select pg_advisory_xact_lock(hashtext('edition-of-one:story-begin'))`.execute(trx);
    if (await trx.selectFrom("story_plan_pool").select("id").where("begin_key", "=", keyOf(askKey)).executeTakeFirst()) return { ok: true as const, fresh: false };
    if (!(await lockReadyWorld(trx, worldId, viewer))) return { ok: false as const, reason: "not-ready" as const };
    if (terms.genre && !(await offersGenre(trx, worldId, terms.genre))) return { ok: false as const, reason: "genre" as const };
    const adultOnly = genreHasAdultOnlyRoles(terms.genre ?? DEFAULT_GENRE);
    if (adultOnly && ageOf(terms.protagonistAbout) !== "adult") return { ok: false as const, reason: "age" as const };
    let readyNoticeEmail: string | null = null;
    if (emailWhenReady) {
      const verified = who.readerId
        ? await sql<{ email: string }>`
            select email from auth_user
            where id = ${who.readerId} and email_verified = true
            for share
          `.execute(trx)
        : undefined;
      if (!verified?.rows[0]) return { ok: false as const, reason: "verification-required" as const };
      readyNoticeEmail = verified.rows[0].email;
    }
    const lastHour = await trx
      .selectFrom("story_plan_pool")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("taken_at", ">", sql<Date>`now() - interval '1 hour'`)
      .executeTakeFirstOrThrow();
    if (Number(lastHour.n) >= perHour) return { ok: false as const, reason: "busy" as const };
    // A reader who has a world of their own here is asked for in it: the title is planned from what their earlier stories changed (F4).
    const own = who.readerId ? await currentReaderWorld(trx, who.readerId, worldId) : null;
    const { protagonistAbout, ...otherTerms } = terms;
    const cast: CastTerms = {
      ...(isCustomCast(terms) ? otherTerms : {}),
      ...(adultOnly && protagonistAbout ? { protagonistAbout } : {}),
      ...(own ? { readerWorldId: own.id } : {}),
    };
    await trx
      .insertInto("story_plan_pool")
      .values({
        id: randomUUID(),
        world_id: worldId,
        reader_world_id: own?.id ?? null,
        plan: JSON.stringify(planning(terms.canon === "after" ? "after" : undefined, terms.length === "medium" || terms.length === "novel" ? terms.length : undefined, cast, terms)),
        taken_at: sql`now()`,
        begin_key: keyOf(askKey),
        key_owner: who.keyOwner,
        reader_id: who.readerId,
        ready_notice: emailWhenReady ? "pending" : "none",
        ready_notice_email: readyNoticeEmail,
      })
      .execute();
    return { ok: true as const, fresh: true };
  });
}

type AskRow = Row & {
  key_owner: string | null;
  reader_id: string | null;
  ready_notice: string;
  ready_notice_email: string | null;
  ask_failed_at: Date | null;
};

/**
 * An ask as the reader it is for may see it: its row and its world's gate, in one lookup scoped to that reader. An ask made from a reader's
 * own world (reader_world_id) is theirs alone, however the key came to be held: for anyone else, as for a key no ask has, there is
 * nothing here (null), and everything told or queued of an ask comes from this row, never from a second look at the key.
 */
export async function askStanding(db: Db, askKey: string, readerId: string | null): Promise<{ row: AskRow; world: WorldGate } | null> {
  const found = await db
    .selectFrom("story_plan_pool")
    .innerJoin("world", "world.id", "story_plan_pool.world_id")
    .select([
      "story_plan_pool.id as id",
      "story_plan_pool.world_id as world_id",
      "story_plan_pool.plan as plan",
      "story_plan_pool.created_at as created_at",
      "story_plan_pool.story_id as story_id",
      "story_plan_pool.key_owner as key_owner",
      "story_plan_pool.reader_id as reader_id",
      "story_plan_pool.ready_notice as ready_notice",
      "story_plan_pool.ready_notice_email as ready_notice_email",
      "story_plan_pool.ask_failed_at as ask_failed_at",
      "world.owner_id as owner_id",
      "world.visibility as visibility",
      "world.share_key as share_key",
      "world.removed_at as removed_at",
    ])
    .where("story_plan_pool.begin_key", "=", keyOf(askKey))
    .where(visibleTo(readerId))
    .executeTakeFirst();
  if (!found) return null;
  const { owner_id, visibility, share_key, removed_at, ...row } = found;
  return { row, world: { owner_id, visibility: visibilityOf(visibility), share_key, removed_at } };
}

async function requestRow(db: Db, askKey: string): Promise<(AskRow & { ask_attempts: number }) | null> {
  return (
    (await db
      .selectFrom("story_plan_pool")
      .select(["id", "world_id", "plan", "created_at", "story_id", "key_owner", "reader_id", "ready_notice", "ready_notice_email", "ask_failed_at", "ask_attempts"])
      .where("begin_key", "=", keyOf(askKey))
      .executeTakeFirst()) ?? null
  );
}

const stateOf = (plan: unknown): { ask?: string; problems?: string[]; canon?: Canon; length?: Length } => (plan && typeof plan === "object" ? (plan as { ask?: string; problems?: string[]; canon?: Canon; length?: Length }) : {});

/** Where a request stands, with its title once planned, or null if there is no such request. For the engine: a reader is told through askStanding. */
export async function askedTitle(db: Db, askKey: string): Promise<{ status: AskStatus; title?: Title; why?: string; startedAt: Date } | null> {
  const row = await requestRow(db, askKey);
  return row ? askedOf(db, row) : null;
}

/** A failed request and why, cut short: the reason may quote the plan (titles.ts listing). */
const failure = (row: AskRow, why: string | undefined) => ({ status: "failed" as const, ...(why ? { why: [...why].slice(0, 200).join("") } : {}), startedAt: row.created_at });

/**
 * Where the request this row holds stands. A failed one says why, for the engine and the operator; a reader is never told
 * why (app/w/actions.ts keeps to the status and the title).
 */
export async function askedOf(db: Db, row: AskRow): Promise<{ status: AskStatus; title?: Title; why?: string; startedAt: Date }> {
  const { ask, problems } = stateOf(row.plan);
  if (ask === "planning") return { status: "planning", startedAt: row.created_at };
  if (ask === "failed") return failure(row, problems?.join("; "));
  if (row.ask_failed_at) return failure(row, "its first chapter failed to write");
  // Ready only once the first chapter and the offer after it are written, so opening it is at once.
  const listed = await listing(db, row);
  if ("title" in listed) return { status: "ready", title: listed.title, startedAt: row.created_at };
  return listed.not === "writing" ? { status: "planning", startedAt: row.created_at } : failure(row, listed.why);
}

/**
 * What a request is waiting for, or null when nothing is: "plan" (not yet planned) or "write" (planned, its first
 * chapter and offer not yet written and not failed).
 */
export async function waitingRequest(db: Db, askKey: string): Promise<({ id: string; worldId: string; stage: "plan" | "write"; canon?: Canon; length?: Length; keyOwner: string | null; readerId: string | null } & CastTerms & AskExtras) | null> {
  const row = await requestRow(db, askKey);
  if (!row || row.ask_failed_at) return null;
  if (stateOf(row.plan).ask === "planning") return { id: row.id, worldId: row.world_id, stage: "plan", canon: stateOf(row.plan).canon, length: stateOf(row.plan).length, ...castTermsOf(row.plan), ...extrasOf(row.plan), keyOwner: row.key_owner, readerId: row.reader_id };
  if (stateOf(row.plan).ask === "failed") return null;
  const listed = await listing(db, row);
  return "not" in listed && listed.not === "writing" ? { id: row.id, worldId: row.world_id, stage: "write", keyOwner: row.key_owner, readerId: row.reader_id } : null;
}

/** Records that a request could not be planned, and why. */
export async function failRequest(db: Db, rowId: string, problems: string[]): Promise<void> {
  await db.updateTable("story_plan_pool").set({ plan: JSON.stringify({ ask: "failed", problems }) }).where("id", "=", rowId).where(sql<boolean>`plan->>'ask' = 'planning'`).execute();
}

/** Plans a waiting request (paid: the caller holds the budget). Returns the row's id when it is now a title. */
export async function planRequest(db: Db, rowId: string, worldId: string, canon?: Canon, length?: Length, terms: CastTerms = {}, extras: AskExtras = {}): Promise<string | null> {
  const planned = await planAsked(db, rowId, worldId, canon, length, terms, extras.genre, extras.narration);
  if (!planned.ok) {
    await failRequest(db, rowId, planned.problems);
    return null;
  }
  const kept = await db.selectFrom("story_plan_pool").select("id").where("id", "=", rowId).where(titled).executeTakeFirst();
  return kept?.id ?? null;
}

/**
 * Whether recovery should queue this request's work now. Paid work it is owed (planning, or its first chapter) is queued only
 * while its world is open to others. A retry, with some tries spent and some left, also waits for the payer's budget. A first
 * run is queued whatever the budget says, so planAsked refuses it with the reason as on the request path; a spent request is
 * queued too, so that runAskWork fails it. A pending ready email is queued once the request is ready.
 */
export async function askRecoveryEligible(db: Db, askKey: string, budgetBlock: AskBudgetProbe): Promise<boolean> {
  const row = await requestRow(db, askKey);
  if (!row || row.ask_failed_at) return false;
  const world = await askedWorldGate(db, askKey);
  if (!world || !worldOpenToOthers(world)) return false;
  if (await waitingRequest(db, askKey)) {
    const retry = row.ask_attempts > 0 && row.ask_attempts < ASK_ATTEMPTS;
    return !retry || !(await budgetBlock(askKey));
  }
  return row.ready_notice === "pending" && (await askedOf(db, row)).status === "ready";
}

/**
 * Runs the queued work for a request. A run that plans it or writes its first chapter is counted in ask_attempts before it
 * pays; only the run holding the claim counts, and a run that finds the claim taken does nothing. A retry is not made while
 * the payer's budget holds the request: that counts nothing and fails nothing. A first run is made whatever the budget says,
 * so planAsked fails a spent budget with its reason, as it always has. Resolves when nothing is owed; throws while the
 * request is still owed and has attempts left, so the queue tries again. Once its attempts are spent it is failed for good.
 */
export async function runAskWork(db: Db, askKey: string, plan: (askKey: string) => Promise<unknown>, budgetBlock: AskBudgetProbe): Promise<void> {
  await withAdvisoryLock(db, `ask-work:${askKey}`, { wait: false }, async () => {
    const row = await db.selectFrom("story_plan_pool").select(["id", "ask_attempts", "ask_failed_at"]).where("begin_key", "=", keyOf(askKey)).executeTakeFirst();
    if (!row || row.ask_failed_at) return;
    const owed = await waitingRequest(db, askKey);
    let attempts = row.ask_attempts;
    if (owed) {
      if (attempts >= ASK_ATTEMPTS) return failExhaustedAsk(db, row.id);
      // Only a retry waits for the budget: a first run is planned, and planAsked fails it with the budget's reason.
      if (attempts > 0 && (await budgetBlock(askKey))) return;
      // On the pool, not in the claim's transaction: the count commits before the paid call, so a run that dies in it still counts.
      attempts = (await db.updateTable("story_plan_pool").set({ ask_attempts: sql<number>`ask_attempts + 1` }).where("id", "=", row.id).returning("ask_attempts").executeTakeFirstOrThrow()).ask_attempts;
    }
    await plan(askKey);
    if (!owed || !(await waitingRequest(db, askKey))) return;
    if (attempts >= ASK_ATTEMPTS) return failExhaustedAsk(db, row.id);
    throw new Error(`ask row ${row.id} is still owed its planning or first chapter`);
  });
}

/** Fails a request for good once its attempts are spent; one not yet planned says why (failRequest). */
async function failExhaustedAsk(db: Db, rowId: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await trx.updateTable("story_plan_pool").set({ ask_failed_at: sql`now()` }).where("id", "=", rowId).execute();
    await failRequest(trx, rowId, [`it could not be planned after ${ASK_ATTEMPTS} tries`]);
  });
}
