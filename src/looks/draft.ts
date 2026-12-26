// Drafts three whole kits for a world from its profile and voice, and from the author's vibe brief when it has one
// (plan/book-engine/g-art-and-vibe.md, G10). Every candidate must pass the save floor before anyone sees it; one that fails is
// repaired once by the model or dropped. Each keeps its rationale and one line of reason per group. Without a brief the
// drafter works from the profile alone, as it always has.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkKitForSave } from "@/lib/kit";
import { VibeBrief } from "@/lib/vibe";
import type { Fence } from "@/src/builder/job/stages";
import type { Db } from "@/src/db";
import { callOrReuse } from "@/src/builder/extract/common";
import { BuildHalt, currentBudget, reserveFor, RunBudget, withBudget, type BuildBudget } from "@/src/llm/budget";
import { tokenBound } from "@/src/llm/meter";
import { requestCeilingUsd } from "@/src/llm/prices";
import { modelsFor } from "@/src/llm/providers";
import { reserveSiteSpend, siteStorySpendLimits } from "@/src/llm/spend";
import { withAdvisoryLock } from "@/src/db/lock";
import type { Payer } from "@/src/keys/run";
import { strictSchema } from "@/src/llm/strict-schema";
import { loadOperations } from "@/src/world/log";
import { PROFILE_LABEL, VOICE_LABEL } from "@/src/world/describe";
import { PROFILE_FIELDS, VOICE_ASPECTS } from "@/src/world/operations";
import { replay } from "@/src/world/reducer";
import { builderWorldFor } from "./world";
import { DRAFT_CANDIDATES, draftPrompt, repairPrompt, STEER_MAX, toKit, type Candidate, type DraftInput } from "./prompt";
import { bindingPrompt, bindingReviewPrompt, draftBindings } from "./binding";
import { GROUP_ORDER } from "./variables";
import type { Drafted, LookDrafts } from "./store";

const STAGE = "look.draft";
const PASSAGES = 4;
const PASSAGE_CHARS = 700;
const RATIONALE_CHARS = 400;
const REASON_CHARS = 240;

// What drafting is held to, in every path that drafts for a world. The deadline runs from the moment drafting starts to
// the last repair; the budget is a cap on every paid attempt (the draft, its retries and each repair), reserved before it
// is sent, inside whatever cap is already in force (a build's, or a reader's monthly limit). Both are written on the run.
/** An author waits at the kit editor for drafts: past this they are given up. */
export const DRAFT_INTERACTIVE_MS = 120_000;
/** A build drafts in the background, with the build's own cap above this one. */
export const DRAFT_BACKGROUND_MS = 600_000;
/** The most drafting three kits may cost, repairs and retries included, on any model a key can name; it costs cents. */
export const DRAFT_BUDGET_USD = 0.6;
/** The longest answer each call may write: three kits and their reasons; one kit. */
export const DRAFT_MAX_OUTPUT_TOKENS = 20_000;
export const REPAIR_MAX_OUTPUT_TOKENS = 10_000;
export const DRAFT_AUTHOR_DAILY_RUNS = 8;
export const DRAFT_WORLD_DAILY_RUNS = 4;

const DRAFT_RUN_LOCK = "edition-of-one:look-draft-daily-runs";
const MODEL_CANNOT_DRAFT = "This model cannot draft within the $0.60 limit. Choose another model for planning in Settings.";
const MODEL_PRICE_MISSING = "The planning model has no listed price, so drafting cannot be offered. Choose a priced model in Settings.";
const SITE_LIMIT_REACHED = "Drafting is paused because the site's daily or monthly writing limit has been reached.";
const NO_MODEL_PROVIDER = "No model provider configured: set OPENAI_API_KEY or LLM_PRIMARY_API_KEY";

class MissingWorldProfile extends Error {}

export type StoppedBy = "deadline" | "budget";

/** Drafting was stopped by its deadline or its budget before it gave any kit. */
export class DraftStopped extends Error {
  constructor(
    readonly by: StoppedBy,
    message: string,
  ) {
    super(message);
    this.name = "DraftStopped";
  }
}

export interface DraftOffer {
  available: boolean;
  message?: string;
  model?: string;
  expectedCost?: string;
}

export interface DraftAdmission {
  /** The superadmin may run past the count limits, but still needs any site reservation. */
  isSuperadmin: boolean;
  sitePaid: boolean;
  readerId: string | null;
}

export class DraftDailyLimitReached extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DraftDailyLimitReached";
  }
}

export class DraftSiteLimitReached extends Error {
  constructor() {
    super(SITE_LIMIT_REACHED);
    this.name = "DraftSiteLimitReached";
  }
}

/** The vibe brief the world's log holds, or null. */
export async function briefOf(db: Db, worldId: string): Promise<VibeBrief | null> {
  return replay(await loadOperations(db, worldId)).brief?.brief ?? null;
}

type Line = { text: string; passages: string[] };

/** What the model designs from: profile and voice lines in the editor's order, devices, and a few cited passages. */
export async function worldBrief(db: Db, worldId: string, worldName: string): Promise<Omit<DraftInput, "steer" | "brief">> {
  const row = await db.selectFrom("world_profile").selectAll().where("world_id", "=", worldId).executeTakeFirst();
  const profile = (row?.profile ?? {}) as Record<string, Line>;
  const voice = (row?.voice ?? {}) as Record<string, Line>;
  const devices = Object.values((row?.devices ?? {}) as Record<string, Line & { name: string }>);
  // Voice samples first: they carry how the book sounds. Then where it is set.
  const cited = [...VOICE_ASPECTS.map((a) => voice[a]), profile.setting, profile.period].flatMap((l) => l?.passages.slice(0, 1) ?? []);
  const addresses = [...new Set(cited)].slice(0, PASSAGES);
  const blocks = addresses.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [];
  const text = new Map(blocks.map((b) => [b.address, b.text]));
  return {
    worldName,
    profile: PROFILE_FIELDS.filter((f) => profile[f]?.text).map((f) => ({ label: PROFILE_LABEL[f], text: profile[f].text })),
    voice: VOICE_ASPECTS.filter((a) => voice[a]?.text).map((a) => ({ label: VOICE_LABEL[a], text: voice[a].text })),
    devices: devices.map((d) => ({ name: d.name, text: d.text })),
    passages: addresses.flatMap((a) => {
      const t = text.get(a);
      return t ? [t.length > PASSAGE_CHARS ? `${t.slice(0, PASSAGE_CHARS).replace(/\s+\S*$/, "")}…` : t] : [];
    }),
  };
}

const oneLine = (text: string | undefined, max: number) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The reason for each group, one line each, from whatever the model wrote. */
function reasonsOf(candidate: Candidate): Record<string, string> {
  return Object.fromEntries(GROUP_ORDER.flatMap((g) => (candidate.reasons?.[g]?.trim() ? [[g, oneLine(candidate.reasons[g], REASON_CHARS)]] : [])));
}

/** A candidate checked as the kit it describes; one that is not shaped like a kit at all fails like any other, rather than ending the run. */
function checked(candidate: Candidate): ReturnType<typeof checkKitForSave> {
  try {
    return checkKitForSave(toKit(candidate));
  } catch {
    return { kit: null, problems: [{ field: "$", message: "the answer was not shaped like a kit" }] };
  }
}

const problemLines = (problems: { field: string; message: string }[]) => problems.map((p) => `${p.field}: ${p.message}`);

/**
 * The exact input bound callStructured will reserve: system prompt, rendered input, strict output schema and its framing
 * allowance. Keep this in sync with callStructured's request construction.
 */
export function draftCallReservation(model: string, input: DraftInput): number | null {
  const schema = JSON.stringify(strictSchema(draftPrompt.schema).wire);
  const inputTokens = tokenBound(draftPrompt.system, draftPrompt.render(input), schema);
  return reserveFor(model, inputTokens, DRAFT_MAX_OUTPUT_TOKENS);
}

/** The card's measured Luna figure, otherwise the ARCHITECTURE estimate (7k in, 4k out) at the recorded model rates. */
export function expectedDraftCost(model: string): string | null {
  if (model === "gpt-6-luna") return "about half a cent";
  const usd = requestCeilingUsd(model, 7_000, 4_000);
  if (usd === null) return null;
  return usd < 0.01 ? "under $0.01" : `about $${usd.toFixed(2)}`;
}

async function inputFor(
  db: Db,
  source: { id: string; name: string },
  options: { label: string; steer?: string | null; brief?: VibeBrief | null },
): Promise<DraftInput> {
  const steer = options.steer?.trim().slice(0, STEER_MAX) || null;
  // Parsed again whatever its source: a brief reaches the prompt only in the shape the schema allows.
  const given = options.brief === undefined ? await briefOf(db, source.id) : options.brief;
  const vibe = given ? VibeBrief.parse(given) : null;
  const world = await worldBrief(db, source.id, source.name);
  if (!world.profile.length && !world.voice.length) {
    throw new MissingWorldProfile(`${source.name} has no profile or voice yet; draft them under /worlds first.`);
  }
  return { ...world, steer, brief: vibe };
}

/** The model, reservation check and expected price shown before an author starts a draft. */
export async function draftOffer(
  db: Db,
  worldId: string,
  payer: Payer,
  options: { steer?: string | null; brief?: VibeBrief | null } = {},
): Promise<DraftOffer> {
  try {
    const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirst();
    if (!world) return { available: false, message: "Drafting is not available for this world." };
    const input = await inputFor(db, world, { label: world.id, ...options });
    const selected = await payer.run(async () => {
      const { primary } = modelsFor("strong");
      return { provider: primary.provider, model: primary.model };
    });
    const reservation = draftCallReservation(selected.model, input);
    if (reservation !== null && reservation > DRAFT_BUDGET_USD) return { available: false, message: MODEL_CANNOT_DRAFT };
    const expectedCost = expectedDraftCost(selected.model);
    if (reservation === null || expectedCost === null) return { available: false, message: MODEL_PRICE_MISSING };
    return { available: true, model: `${selected.provider}/${selected.model}`, expectedCost };
  } catch (error) {
    if (error instanceof MissingWorldProfile) return { available: false, message: error.message };
    if (error instanceof Error && error.message === NO_MODEL_PROVIDER) {
      return {
        available: false,
        message: payer.readerPaid
          ? "Your model key could not be used for drafting. Check your key and planning model in Settings."
          : "The site's model key is not configured for drafting. Ask an administrator to configure it.",
      };
    }
    if (error instanceof Error && error.message.includes(" is not offered on ")) {
      return {
        available: false,
        message: "The planning model in your key's Settings is not supported for drafting. Choose another model in Settings.",
      };
    }
    console.error("[looks/draft] Could not prepare the drafting offer.", error);
    return { available: false, message: "Drafting is not available here." };
  }
}

function resetSentence(scope: "author" | "world", now: Date): string {
  const nextDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(nextDay);
  return scope === "world"
    ? `This world has reached its daily limit of ${DRAFT_WORLD_DAILY_RUNS} drafts. It resets at midnight UTC on ${date}.`
    : `The daily limit of ${DRAFT_AUTHOR_DAILY_RUNS} drafts per author has been reached. It resets at midnight UTC on ${date}.`;
}

async function insertRun(
  db: Db,
  source: { id: string; name: string },
  runId: string,
  params: Record<string, unknown>,
  admission?: DraftAdmission,
): Promise<void> {
  const values = { id: runId, world_id: source.id, stage: STAGE, params: JSON.stringify(params) };
  if (!admission) {
    await db.insertInto("builder_run").values(values).execute();
    return;
  }

  const result = await withAdvisoryLock(db, DRAFT_RUN_LOCK, { wait: true }, async (trx) => {
    const world = await trx.selectFrom("world").select("owner_id").where("id", "=", source.id).executeTakeFirst();
    if (!world) throw new Error(`No world ${source.id}.`);
    // Use the database clock after the lock is acquired, so a wait across midnight cannot claim against yesterday.
    const now = (await sql<{ now: Date }>`select clock_timestamp() as now`.execute(trx)).rows[0].now;
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    if (!admission.isSuperadmin) {
      const base = trx
        .selectFrom("builder_run")
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .where("stage", "=", STAGE)
        .where("created_at", ">=", start)
        .where("created_at", "<", end);
      const worldCount = Number((await base.where("world_id", "=", source.id).executeTakeFirstOrThrow()).count);
      if (worldCount >= DRAFT_WORLD_DAILY_RUNS) return { scope: "world" as const, now };
      if (world.owner_id) {
        const authorCount = Number(
          (
            await trx
              .selectFrom("builder_run")
              .innerJoin("world", "world.id", "builder_run.world_id")
              .select((eb) => eb.fn.countAll<string>().as("count"))
              .where("builder_run.stage", "=", STAGE)
              .where("builder_run.created_at", ">=", start)
              .where("builder_run.created_at", "<", end)
              .where("world.owner_id", "=", world.owner_id)
              .executeTakeFirstOrThrow()
          ).count,
        );
        if (authorCount >= DRAFT_AUTHOR_DAILY_RUNS) return { scope: "author" as const, now };
      }
    }
    await trx.insertInto("builder_run").values({ ...values, created_at: now }).execute();
    return null;
  });
  if (result) throw new DraftDailyLimitReached(resetSentence(result.scope, result.now));
}

/** Keeps the candidates whose kit passes the floor, giving each failing one a single repair. */
export async function settleCandidates(
  candidates: Candidate[],
  repair: (candidate: Candidate, problems: string[], slot: number) => Promise<Candidate | null>,
): Promise<{ kept: Drafted[]; dropped: { name: string; problems: string[] }[] }> {
  const settled = await Promise.all(
    candidates.map(async (candidate, i) => {
      const rationale = oneLine(candidate.rationale, RATIONALE_CHARS);
      const first = checked(candidate);
      if (first.kit && !first.problems.length) return { kept: { look: first.kit, rationale, reasons: reasonsOf(candidate), repaired: false } };
      const problems = problemLines(first.problems);
      const fixed = await repair(candidate, problems, i + 1);
      if (!fixed) return { dropped: { name: candidate.name, problems } };
      const second = checked(fixed);
      // The repair is told to keep the idea, so the first reasons stand unless the repaired kit wrote its own.
      if (second.kit && !second.problems.length) return { kept: { look: second.kit, rationale, reasons: { ...reasonsOf(candidate), ...reasonsOf(fixed) }, repaired: true } };
      return { dropped: { name: candidate.name, problems: problemLines(second.problems) } };
    }),
  );
  return {
    kept: settled.flatMap((s) => (s.kept ? [s.kept] : [])),
    dropped: settled.flatMap((s) => (s.dropped ? [s.dropped] : [])),
  };
}

export interface CallLine {
  unit: string | null;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  costUsd: number | null;
  error: string | null;
}

export interface DraftOptions {
  world: WorldId;
  steer?: string | null;
  /** The author's vibe brief; read from the world's log when absent. */
  brief?: VibeBrief | null;
  /** The builder world to read; it must be made from the world's source book. Found from it when absent. */
  builderWorldId?: string;
  /** How long drafting may take in all; the background deadline when absent. A caller with someone waiting passes DRAFT_INTERACTIVE_MS. */
  deadlineMs?: number;
  /** Set only for an author-started draft; the row is then claimed atomically against the daily author and world limits. */
  admission?: DraftAdmission;
  /** Runs after the paid reservation and counted run claim succeed, but before any model call. */
  onAdmitted?: () => Promise<void>;
  log?: (message: string) => void;
}

export async function draftLooks(db: Db, options: DraftOptions): Promise<{ drafts: LookDrafts; calls: CallLine[] }> {
  const source = await builderWorldFor(db, options.world, options.builderWorldId);
  if (!source) throw new Error(`No live built world with a profile is made from the source book of ${WORLDS[options.world].name}${options.builderWorldId ? ` with id ${options.builderWorldId}` : ""}.`);
  return draftLooksFrom(db, source, {
    label: options.world,
    steer: options.steer,
    brief: options.brief,
    deadlineMs: options.deadlineMs,
    admission: options.admission,
    onAdmitted: options.onAdmitted,
    log: options.log,
  });
}

/** Drafts for any builder world, such as one built from an author's book. The drafts belong to the caller to keep. */
export async function draftWorldLooks(
  db: Db,
  worldId: string,
  options: {
    steer?: string | null;
    brief?: VibeBrief | null;
    reuseRunIds?: string[];
    deadlineMs?: number;
    admission?: DraftAdmission;
    onAdmitted?: () => Promise<void>;
    log?: (message: string) => void;
    fence?: Fence;
  } = {},
) {
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirst();
  if (!world) throw new Error(`No world ${worldId}.`);
  return draftLooksFrom(db, world, { label: world.id, ...options });
}

/**
 * The model's three kits for one input, each checked and given its one repair. The same path production takes and the
 * golden set runs (eval/golden/look.draft), so what is measured is what ships. `unit` names the calls for the run's cost.
 */
export async function draftKits(
  db: Db,
  input: DraftInput,
  ctx: { runId?: string; unit?: string; reuse?: string[]; signal?: AbortSignal; ownBudget?: BuildBudget; log?: (message: string) => void },
): Promise<{ kept: Drafted[]; dropped: { name: string; problems: string[] }[] }> {
  const log = ctx.log ?? (() => {});
  const reuse = ctx.reuse ?? [];
  const prefix = ctx.unit ? `${ctx.unit}/` : "";
  const drafted = await callOrReuse(
    { db, stage: STAGE, tier: "strong", runId: ctx.runId, unit: `${prefix}draft`, signal: ctx.signal, maxOutputTokens: DRAFT_MAX_OUTPUT_TOKENS },
    draftPrompt,
    input,
    reuse,
  );
  if (!drafted.ok) throw new Error(`The draft call failed: ${drafted.error}`);
  // The schema holds the answer to exactly three, so there is nothing to cut or to make up.
  const raw = drafted.output.candidates;
  log(`  ${raw.length} of ${DRAFT_CANDIDATES} candidates drafted`);

  // A repair is named by its slot, not the drafted name: a cut-off build counts a new unit as progress, so a redraft must not make new ones.
  const settled = await settleCandidates(raw, async (candidate, problems, slot) => {
    log(`  repairing ${candidate.name}: ${problems.join(" ")}`);
    try {
      const fixed = await callOrReuse(
        { db, stage: STAGE, tier: "strong", runId: ctx.runId, unit: `${prefix}repair:${slot}`, signal: ctx.signal, maxOutputTokens: REPAIR_MAX_OUTPUT_TOKENS },
        repairPrompt,
        { candidate, problems },
        reuse,
      );
      return fixed.ok ? fixed.output : null;
    } catch (e) {
      // Drafting's own budget is spent: this kit goes unrepaired, and the others already drafted are still offered. Any other halt is the caller's, and goes up.
      if (e instanceof BuildHalt && e === ctx.ownBudget?.halt) return null;
      throw e;
    }
  });

  // The binding is drawn round the pages the kits came to, so it is asked for last.
  const looks = settled.kept.map((k) => k.look);
  const bindings = looks.length ? await draftBindings({ db, stage: STAGE, tier: "strong", runId: ctx.runId, unit: prefix, signal: ctx.signal }, { world: input, looks }, { reuse, log, ownBudget: ctx.ownBudget }) : null;
  return bindings ? { ...settled, kept: settled.kept.map((k, i) => ({ ...k, look: { ...k.look, cover: bindings[i] } })) } : settled;
}

async function draftLooksFrom(
  db: Db,
  source: { id: string; name: string },
  options: {
    label: string;
    steer?: string | null;
    brief?: VibeBrief | null;
    reuseRunIds?: string[];
    deadlineMs?: number;
    admission?: DraftAdmission;
    onAdmitted?: () => Promise<void>;
    log?: (message: string) => void;
    fence?: Fence;
  },
): Promise<{ drafts: LookDrafts; calls: CallLine[] }> {
  const log = options.log ?? (() => {});
  const input = await inputFor(db, source, options);
  const { steer, brief: vibe } = input;
  let releaseSite: (() => Promise<void>) | null = null;
  try {
    if (options.admission) {
      const { model } = modelsFor("strong").primary;
      const reservation = draftCallReservation(model, input);
      if (reservation !== null && reservation > DRAFT_BUDGET_USD) throw new Error(MODEL_CANNOT_DRAFT);
      if (reservation === null) throw new Error("Drafting is not available for the model set for planning in Settings.");
      if (options.admission.sitePaid) {
        releaseSite = await reserveSiteSpend(db, DRAFT_BUDGET_USD, siteStorySpendLimits(), options.admission.readerId);
        if (!releaseSite) throw new DraftSiteLimitReached();
      }
    }

    const runId = randomUUID();
    // A job's drafts are written only while it still holds the job; the kit editor reads them from this report.
    const reportRun = (report: object) =>
      db.transaction().execute(async (trx) => {
        await options.fence?.(trx);
        await trx.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
      });
    const limits = { deadlineMs: options.deadlineMs ?? DRAFT_BACKGROUND_MS, budgetUsd: DRAFT_BUDGET_USD, maxOutputTokens: { draft: DRAFT_MAX_OUTPUT_TOKENS, repair: REPAIR_MAX_OUTPUT_TOKENS } };
    await insertRun(
      db,
      source,
      runId,
      { world: options.label, steer, brief: vibe, limits, prompts: [draftPrompt.id, draftPrompt.version, repairPrompt.id, repairPrompt.version, bindingPrompt.id, bindingPrompt.version, bindingReviewPrompt.id, bindingReviewPrompt.version] },
      options.admission,
    );
    if (options.admission) await options.onAdmitted?.();
    log(`run ${runId}: drafting for ${source.name} (${source.id}), within ${limits.deadlineMs / 1000}s and $${limits.budgetUsd.toFixed(2)}`);

    const started = performance.now();
    const deadline = AbortSignal.timeout(limits.deadlineMs);
    const budget = new RunBudget(limits.budgetUsd, currentBudget());
    const stopOf = (e?: unknown): StoppedBy | null => (deadline.aborted ? "deadline" : budget.halt && (e === undefined || e === budget.halt) ? "budget" : null);
    const callsOf = async (): Promise<CallLine[]> =>
      (
        await db
          .selectFrom("model_call")
          .select(["unit", "provider", "model", "input_tokens", "output_tokens", "reasoning_tokens", "cost_usd", "error"])
          .where("run_id", "=", runId)
          .orderBy("created_at")
          .execute()
      ).map((c) => ({
        unit: c.unit,
        model: `${c.provider}/${c.model}`,
        inputTokens: c.input_tokens,
        outputTokens: c.output_tokens,
        reasoningTokens: c.reasoning_tokens,
        costUsd: c.cost_usd === null ? null : Number(c.cost_usd),
        error: c.error,
      }));
    const spentOf = (calls: CallLine[]) => Number(calls.reduce((sum, c) => sum + (c.costUsd ?? 0), 0).toFixed(6));

    let settled: Awaited<ReturnType<typeof draftKits>>;
    try {
      settled = await withBudget(budget, () => draftKits(db, input, { runId, reuse: options.reuseRunIds ?? [], signal: deadline, ownBudget: budget, log }));
    } catch (e) {
      const by = stopOf(e);
      // Stopped by a limit of its own, nothing kept: the run says so. Anything else (the caller's cap, a provider's refusal) is not drafting's to name.
      if (!by) throw e;
      const calls = await callsOf();
      const elapsedMs = Math.round(performance.now() - started);
      await reportRun({ kept: 0, dropped: [], repaired: 0, costUsd: spentOf(calls), elapsedMs, stoppedBy: by, limits });
      log(`  stopped by the ${by} after ${elapsedMs} ms and $${spentOf(calls).toFixed(4)}`);
      throw new DraftStopped(by, by === "deadline" ? `Drafting took longer than ${Math.round(limits.deadlineMs / 1000)} seconds and was stopped; nothing was kept.` : `Drafting reached its spending limit of $${limits.budgetUsd.toFixed(2)} and was stopped; nothing was kept.`);
    }
    const { kept, dropped } = settled;
    // A limit that was reached only matters if it cost a kit: after the last repair, a deadline passing changes nothing.
    const stoppedBy = dropped.length ? stopOf() : null;
    const elapsedMs = Math.round(performance.now() - started);

    const calls = await callsOf();
    const costUsd = spentOf(calls);
    log(`  ${kept.length} kept, ${dropped.length} dropped, ${elapsedMs} ms, $${costUsd.toFixed(4)}${stoppedBy ? `, stopped by the ${stoppedBy}` : ""}`);
    const drafts: LookDrafts = {
      world: options.label,
      builderWorldId: source.id,
      runId,
      drafted: new Date().toISOString(),
      steer,
      brief: vibe,
      costUsd,
      ...(stoppedBy ? { stoppedBy } : {}),
      candidates: kept,
      dropped,
    };
    // The run keeps the drafts themselves, so the world's latest kits can be read back by the kit editor without a file.
    await reportRun({ kept: kept.length, dropped, repaired: kept.filter((k) => k.repaired).length, costUsd, elapsedMs, stoppedBy, limits, drafts });
    return { drafts, calls };
  } finally {
    await releaseSite?.();
  }
}
