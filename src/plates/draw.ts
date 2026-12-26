// Drawing pictures: the one paid step. A place's picture is drawn once per world, place and image style, for places that open a
// cover; the other kinds (headpiece, cameo, map, initial, frontispiece; pieces.ts) are drawn once per what they depend on.
// Image spend is counted from model_call (stage "plate"), each kind against its own cap (kinds.ts). Server code only.
import { createHash, randomUUID } from "node:crypto";
import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, generateImage } from "ai";
import { sql } from "kysely";
import { checkLook, type Look } from "@/lib/look";
import { plateInstruction, type Era, type PlateOpening } from "@/lib/plate-prompt";
import type { Db } from "@/src/db";
import { withAdvisoryLock } from "@/src/db/lock";
import { readerFlags } from "@/src/identity/reader";
import { keysEnabled } from "@/src/keys/crypto";
import { openReaderKey } from "@/src/keys/store";
import { imageCostOf } from "@/src/llm/prices";
import { redactSecrets } from "@/src/llm/redact";
import { currentKeyScope, currentReaderId } from "@/src/llm/scope";
import { limitFromEnv, readerMonthSpend, readerSiteSpend24h, reservedSpend, siteSpend, siteUserDailyUsd } from "@/src/llm/spend";
import type { ImagePack, PictureKind } from "@/src/packs/image";
import { askedTitle } from "@/src/story/ask";
import { ASK_PREFIX, planFitsPublication, titled } from "@/src/story/pool";
import { findTitle, titlesInWorld, type Title } from "@/src/story/titles";
import { displayCopy } from "@/src/story/display-copy";
import { StoryPlan, youOf } from "@/src/story/plan";
import type { SheetSnapshot } from "@/src/world/operations";
import { readyWorlds } from "@/src/world/ready";
import { publishedPin } from "@/src/world/snapshot";
import type { Rating } from "@/src/world/operations";
import { plateWorld, subjectOf } from "./context";
import { isDrawn, writePlate } from "./files";
import { authorCoverChoices, planOpenings } from "./index";
import { matchPlace, type WorldPlace } from "./resolve";
import { ceilingOfKind, KIND_CAP_USD, promptIdOf, shapeOf } from "./kinds";
import { ceilingOf, defaultImageStyle, imagePackOf, imageStyleOf, storedLook, styleRef, styledLook } from "./style";

export const PLATE_CAP_USD = KIND_CAP_USD.place;
const BASE_URL = "https://api.openai.com/v1";
/**
 * The most one picture request of the default image style can cost, reserved before it is sent (the reasoning is in
 * src/llm/prices.ts, where every style's ceiling is). A request of another style reserves its own (ceilingOf). Rows
 * recorded before reservations, with no cost, count at this.
 */
export const PLATE_CEILING_USD = ceilingOf(defaultImageStyle());
const PROMPT_MAX_BYTES = 4000;
const STOP_AFTER_FAILURES = 2;
/** Pictures are served as they are kept, and uncompressed ones are 2 MB each: too slow for a front page on a phone. */
const WEBP_QUALITY = 80;

export interface Wanted {
  worldId: string;
  /** The picture's key in the world: a place's id, or for another kind the piece's key (kinds.ts, pieceId; a frontispiece's is its story's id). */
  placeKey: string;
  /** What the picture is; absent for a place's. Its cap, shape, reservation ceiling and cache key are the kind's. */
  kind?: PictureKind;
  /** What the picture's record keeps beside its rating and style: a frontispiece's description, a map's labels. */
  record?: Record<string, unknown>;
  placeName: string;
  prompt: string;
  rating: Rating;
  /** The image style (pack id@version) the picture is drawn in: the one the world asked for as the plan it is for was made, carried to the request, its reservation and the picture's record. */
  style: string;
  /** Draw again over an existing picture (the old one stays until the new one is written). */
  replace?: boolean;
  /** Candidate art may only be drawn while the author candidate remains unpublished. */
  candidateId?: string;
}

const kindOf = (want: Pick<Wanted, "kind">): PictureKind => want.kind ?? "place";

async function authorCoverKeyIsProtected(db: Db, worldId: string, placeKey: string): Promise<boolean> {
  const candidate = await db
    .selectFrom("author_story")
    .select("id")
    .where("id", "=", placeKey)
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  return Boolean(candidate || (await authorCoverChoices(db, [placeKey])).has(placeKey));
}

export interface DrawnPlate extends Wanted {
  costUsd: number | null;
  file: string;
}

export interface DrawReport {
  /** Pictures made this run, with what each cost as measured. */
  drawn: DrawnPlate[];
  failed: (Wanted & { error: string })[];
  /** With dryRun: what would be drawn, nothing spent. */
  wouldDraw: Wanted[];
  /** Opening lines of titles no place of the world answers to: those covers stay type only. */
  unmatched: { worldId: string; line: string }[];
  /** Ready worlds with no readable look, skipped. */
  noLook: string[];
  /** All image spend recorded so far, this run included. */
  spentUsd: number;
  stoppedBy: "cap" | "limit" | "failures" | "changed" | null;
}

export interface DrawOptions {
  worldId?: string;
  /** The most pictures to ask for in this run. */
  limit: number;
  /** The most the site's keys may spend on the kind of picture drawn; absent, the kind's own (kinds.ts). */
  capUsd?: number;
  dryRun?: boolean;
  dir?: string;
  apiKey?: string;
  fetch?: typeof fetch;
}

/** The instruction for one picture of a place of the world, built by the builder the look editor's preview uses (lib/plate-prompt.ts). */
export function platePrompt(look: Look, place: WorldPlace, sheet: SheetSnapshot | undefined, rating: Rating, era?: Era, opening?: PlateOpening): string {
  return plateInstruction(look, subjectOf(place, sheet), rating, era, opening);
}

/**
 * What the site's keys have spent on pictures so far, from model_call (a picture drawn on a reader's own key is theirs,
 * not counted). When SPEND_SITE is set (read per call) only rows from that site count, so rows copied from another
 * database (site null) or made by another deployment never do, as in siteSpend; unset, no filter. A request is recorded before it is sent at its ceiling, so one in flight or lost to a crash still
 * counts; it is settled to the measured cost afterwards. A row from before reservations with no cost counts at the
 * ceiling unless the API refused it. With a kind, only that kind's spend (each has its own cap); without, all of it.
 */
export async function spend(db: Db, kind?: PictureKind): Promise<number> {
  const site = process.env.SPEND_SITE;
  const ceiling = kind ? ceilingOfKind(kind, defaultImageStyle()) : PLATE_CEILING_USD;
  const { rows } = await sql<{ spent: string }>`
    select coalesce(sum(coalesce(cost_usd, case when error is null or error not like 'HTTP %' then ${ceiling}::numeric else 0 end)), 0)::text as spent
    from model_call where stage = 'plate' and key_owner is null ${kind ? sql`and prompt_id = ${promptIdOf(kind)}` : sql``} ${site ? sql`and site = ${site}` : sql``}`.execute(db);
  return Number(rows[0].spent);
}

async function worldLook(db: Db, worldId: string, seq?: number | null): Promise<{ look: Look; style: ImagePack } | null> {
  const stored = await storedLook(db, worldId, seq);
  const { look, problems } = checkLook(stored);
  return look && !problems.length ? { look, style: imageStyleOf(stored) } : null;
}

/** The shelf's titles in a world, then the ones planned for readers who asked, as the engine reads them. */
async function coverTitles(db: Db, worldId: string): Promise<Title[]> {
  const shelf = await titlesInWorld(db, worldId);
  const asks = await db
    .selectFrom("story_plan_pool")
    .select("begin_key")
    .where("world_id", "=", worldId)
    .where("begin_key", "like", `${ASK_PREFIX}%`)
    .where(titled)
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  const asked = await Promise.all(asks.map((a) => askedTitle(db, a.begin_key!.slice(ASK_PREFIX.length))));
  return [...shelf, ...asked.flatMap((a) => (a?.title ? [a.title] : []))];
}

/** What a prompt for a place of this world is made from, as the world stood at `seq`, or null if the world has no readable look then. */
export async function worldContext(db: Db, worldId: string, seq?: number | null) {
  const found = await worldLook(db, worldId, seq);
  if (!found) return null;
  return { ...found, ...(await plateWorld(db, worldId, seq)) };
}

async function wantedForOpening(
  db: Db,
  world: { id: string; rating: Rating },
  planId: string,
  opening: { line: string | null; now?: string; seq: number | null },
  report: DrawReport,
  dir?: string,
  knownContext?: Awaited<ReturnType<typeof worldContext>> | null,
): Promise<Wanted | null> {
  const context = knownContext === undefined ? await worldContext(db, world.id, opening.seq) : knownContext;
  if (!context) {
    if (!report.noLook.includes(world.id)) report.noLook.push(world.id);
    return null;
  }
  const { look, style, places, sheets, era } = context;
  if (!style.kinds.includes("place")) return null;
  const place = opening.line ? matchPlace(places, opening.line) : null;
  if (!place) {
    if (opening.line) report.unmatched.push({ worldId: world.id, line: opening.line });
    return null;
  }
  const ref = styleRef(style);
  if (await isDrawn(world.id, planId, dir, ref)) return null;
  const at = { spot: displayCopy(opening.line!), now: opening.now };
  return { worldId: world.id, placeKey: planId, placeName: place.name, rating: world.rating, style: ref, prompt: platePrompt(styledLook(look, style), place, sheets[place.id], world.rating, era, at) };
}

/** Titles without a cover picture, with prompts for their opening places as the world stood when planned. */
async function wantedIn(db: Db, world: { id: string; rating: Rating }, titles: Title[], report: DrawReport, dir?: string): Promise<Wanted[]> {
  const openings = await planOpenings(db, titles.map((t) => t.planId));
  const authorChoices = await authorCoverChoices(db, titles.map((t) => t.planId));
  const contexts = new Map<string, Awaited<ReturnType<typeof worldContext>>>();
  const wanted = new Map<string, Wanted>();
  for (const title of titles) {
    if (authorChoices.has(title.planId)) continue;
    const opening = openings.get(title.planId) ?? { line: null, seq: null };
    const seq = opening.seq;
    if (!contexts.has(`${seq}`)) contexts.set(`${seq}`, await worldContext(db, world.id, seq));
    const item = await wantedForOpening(db, world, title.planId, opening, report, dir, contexts.get(`${seq}`));
    if (item) wanted.set(`${item.placeKey}/${item.style}`, item);
  }
  return [...wanted.values()];
}

interface Generated {
  bytes: Buffer | null;
  usage: { text: number; image: number; output: number } | null;
  error: string | null;
  /** The API turned the request down before drawing: a 4xx (not 408) with an error body. Nothing was billed. */
  refused: boolean;
  latencyMs: number;
}

async function generate(prompt: string, key: string, doFetch: typeof fetch, style: ImagePack, shape: { size: string; quality: string }): Promise<Generated> {
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  const failed = (error: string, refused = false): Generated => ({ bytes: null, usage: null, error: redactSecrets(error, key).slice(0, 500), refused, latencyMs: took() });
  try {
    const openai = createOpenAI({ apiKey: key, baseURL: BASE_URL, fetch: doFetch });
    const result = await generateImage({
      model: openai.image(style.model),
      prompt,
      size: shape.size as `${number}x${number}`,
      n: 1,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(180_000),
      providerOptions: { openai: { quality: shape.quality, outputFormat: "webp", outputCompression: WEBP_QUALITY } },
    });
    const details = (result.providerMetadata.openai?.images?.[0] ?? {}) as { textTokens?: number; imageTokens?: number };
    const { inputTokens, outputTokens } = result.usage;
    const usage = outputTokens === undefined ? null : { text: details.textTokens ?? inputTokens ?? 0, image: details.imageTokens ?? 0, output: outputTokens };
    const bytes = Buffer.from(result.image.uint8Array);
    if (bytes.subarray(0, 4).toString("latin1") !== "RIFF" || bytes.subarray(8, 12).toString("latin1") !== "WEBP") {
      return { bytes: null, usage, error: "the response held no webp picture", refused: false, latencyMs: took() };
    }
    return { bytes, usage, error: null, refused: false, latencyMs: took() };
  } catch (e) {
    if (APICallError.isInstance(e) && e.statusCode !== undefined && e.statusCode >= 400) {
      const message = (e.data as { error?: { message?: string } } | undefined)?.error?.message;
      const refused = e.statusCode < 500 && e.statusCode !== 408 && Boolean(message);
      return failed(`HTTP ${e.statusCode}: ${message ?? "no message"}`, refused);
    }
    return failed(e instanceof Error ? e.message : String(e));
  }
}

const requestOf = (want: Wanted, style: ImagePack) => {
  const { size, quality } = shapeOf(kindOf(want), style);
  return { model: style.model, prompt: want.prompt, size, quality, output_format: "webp", output_compression: WEBP_QUALITY };
};

/** The ceiling one request of this kind in this style reserves. A place's is the style's own (ceilingOf). */
const ceilingFor = (kind: PictureKind, style: ImagePack) => (kind === "place" ? ceilingOf(style) : ceilingOfKind(kind, style));

/**
 * Who pays for a draw, fixed when it is asked for: a reader's own OpenAI key when the work runs in one's scope (their
 * monthly limit, if they set one, is the only limit), else the site's key, held to the site's limits.
 */
interface Payment {
  key: string | undefined;
  /** The reader whose key pays; null when the site's does. */
  owner: string | null;
  /** The reader whose action caused the draw, for the site's per-reader limit and for recording. */
  readerId: string | null;
  /** An own-key payer's monthly limit in dollars. */
  monthlyCapUsd: number | null;
}

async function paymentFor(db: Db, apiKey: string | undefined): Promise<Payment> {
  const scope = currentKeyScope();
  const readerId = currentReaderId();
  if (scope?.provider !== "openai") return { key: apiKey ?? process.env.OPENAI_API_KEY, owner: null, readerId, monthlyCapUsd: null };
  return { key: scope.apiKey, owner: scope.owner, readerId, monthlyCapUsd: (await openReaderKey(db, scope.owner))?.capUsd ?? null };
}

/** True when the draw would pass a limit that applies to its payer. */
async function overLimit(db: Db, pay: Payment, capUsd: number, ceilingUsd: number, kind: PictureKind): Promise<boolean> {
  if (pay.owner) return pay.monthlyCapUsd !== null && (await readerMonthSpend(db, pay.owner)) + ceilingUsd > pay.monthlyCapUsd;
  if ((await spend(db, kind)) + ceilingUsd > capUsd) return true;
  const month = limitFromEnv("STORY_MONTHLY_USD");
  if (month !== null && (await siteSpend(db, "month")) + (await reservedSpend(db)) + ceilingUsd > month) return true;
  const share = siteUserDailyUsd();
  if (share === null || !pay.readerId || (await readerFlags(db, pay.readerId)).isSuperadmin) return false;
  return (await readerSiteSpend24h(db, pay.readerId)) >= share;
}

/**
 * Whether a draw of this kind, for a story paid by this reader's own key or by the site's, would be turned away now for a limit:
 * the same checks drawOne makes before it reserves (the kind's cap on the site's keys, the site's month and a reader's share of
 * it; or the monthly limit of the reader's own OpenAI key), read only. For the reading page, so it does not ask for a picture that
 * will not be drawn. Never opens a key.
 */
export async function atLimit(db: Db, who: { keyOwner: string | null; readerId: string | null }, kind: PictureKind, style: ImagePack): Promise<boolean> {
  const row = who.keyOwner && keysEnabled() ? await db.selectFrom("reader_key").select(["provider", "cap_usd"]).where("reader_id", "=", who.keyOwner).executeTakeFirst() : undefined;
  const own = row?.provider === "openai";
  const pay: Payment = { key: undefined, owner: own ? who.keyOwner : null, readerId: who.readerId, monthlyCapUsd: own && row.cap_usd !== null ? Number(row.cap_usd) : null };
  return overLimit(db, pay, KIND_CAP_USD[kind], ceilingFor(kind, style), kind);
}

/** Records the request at its ceiling before it is sent, committed on its own so a crash keeps the reservation. */
async function reserve(db: Db, want: Wanted, pay: Payment, style: ImagePack): Promise<string> {
  const id = randomUUID();
  const request = requestOf(want, style);
  const kind = kindOf(want);
  await db
    .insertInto("model_call")
    .values({
      id,
      stage: "plate",
      unit: kind === "place" ? `plate/${want.worldId}/${want.placeKey}` : `plate/${want.worldId}/${kind}/${want.placeKey}`,
      prompt_id: promptIdOf(kind),
      prompt_version: kind === "place" ? 5 : 1,
      provider: style.provider,
      model: style.model,
      settings: JSON.stringify({ size: request.size, quality: request.quality, style: styleRef(style), ...(kind === "place" ? {} : { kind }) }),
      request_sha256: createHash("sha256").update(JSON.stringify(request)).digest("hex"),
      request: JSON.stringify(request),
      cost_usd: ceilingFor(kind, style).toFixed(6),
      latency_ms: 0,
      attempt: 1,
      fallback_used: false,
      error: "in flight",
      key_owner: pay.owner,
      reader_id: pay.readerId,
      site: process.env.SPEND_SITE || null,
    })
    .execute();
  return id;
}

/**
 * Replaces the reservation with what happened. A measured cost replaces the ceiling; a known refusal before drawing
 * (a 4xx with an error body) releases it; every other outcome (a 5xx, a network error, a timeout, no usage reported)
 * keeps the style's ceiling, since the picture may have been billed.
 */
async function settle(db: Db, id: string, made: Generated, costUsd: number | null, error: string | null, ceilingUsd: number): Promise<void> {
  const cost = costUsd ?? (made.refused ? 0 : ceilingUsd);
  await db
    .updateTable("model_call")
    .set({
      input_tokens: made.usage ? made.usage.text + made.usage.image : null,
      output_tokens: made.usage?.output ?? null,
      cost_usd: cost.toFixed(6),
      latency_ms: made.latencyMs,
      error,
    })
    .where("id", "=", id)
    .execute();
}

/** Draws wait their turn here, in this process, before they borrow a connection: waiting never holds one. */
let turn: Promise<unknown> = Promise.resolve();

/**
 * Draws one picture under the plates lock, which every draw in every process takes in turn, so that two draws never
 * make the same place and the cap is checked against all spend so far. Admitted only if the spend recorded so far plus
 * this request's ceiling fits under the cap. The lock sits on a connection of its own (see withAdvisoryLock); the draw
 * itself runs on the ordinary db, so its records commit at once and a crash keeps the reservation.
 */
function drawOne(db: Db, want: Wanted, o: { capUsd: number; dir?: string; pay: Payment & { key: string }; fetch: typeof fetch; style: ImagePack }) {
  const kind = kindOf(want);
  const run = () =>
    withAdvisoryLock(db, "edition-of-one:plates", { wait: true }, async () => {
      if (want.candidateId) {
        const candidate = await db
          .selectFrom("author_story")
          .select(["state", "published_at"])
          .where("id", "=", want.candidateId)
          .where("world_id", "=", want.worldId)
          .executeTakeFirst();
        if (!candidate || candidate.state !== "ready" || candidate.published_at) return { kind: "cancelled" as const };
      }
      if (want.replace && kind === "place" && (await authorCoverKeyIsProtected(db, want.worldId, want.placeKey))) {
        return { kind: "failed" as const, error: "An author story's cover cannot be redrawn as a world place.", refused: true };
      }
      if (!want.replace && (await isDrawn(want.worldId, want.placeKey, o.dir, want.style, kind))) return { kind: "have" as const };
      if (Buffer.byteLength(want.prompt, "utf8") > PROMPT_MAX_BYTES) return { kind: "failed" as const, error: "the prompt is too long to send", refused: true };
      if (await overLimit(db, o.pay, o.capUsd, ceilingFor(kind, o.style), kind)) return { kind: "cap" as const };
      const reservation = await reserve(db, want, o.pay, o.style);
      const made = await generate(want.prompt, o.pay.key, o.fetch, o.style, shapeOf(kind, o.style));
      const costUsd = made.usage ? imageCostOf(o.style.model, { textInputTokens: made.usage.text, imageInputTokens: made.usage.image, outputTokens: made.usage.output }) : null;
      let error = made.error;
      let file = "";
      if (made.bytes) {
        try {
          file = await writePlate(want.worldId, want.placeKey, made.bytes, want.rating, o.dir, want.style, kind, want.record);
        } catch (e) {
          error = `could not keep the picture: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
      await settle(db, reservation, made, costUsd, error, ceilingFor(kind, o.style));
      return error ? { kind: "failed" as const, error, refused: made.refused } : { kind: "drawn" as const, costUsd, file };
    });
  const mine = turn.then(run, run);
  turn = mine.catch(() => undefined);
  return mine;
}

/**
 * Draws one picture on the site's key alone, whatever key the scope holds (a reader's own is never spent here), under the kind's
 * cap, reservation and site limits, as drawWanted does. A failure says whether it was `refused`: the API or a check before it turned
 * the request down, so nothing was billed; any other failure leaves the outcome unknown.
 */
export function drawOnSite(db: Db, want: Wanted, o: { apiKey: string; readerId: string | null; capUsd: number; dir?: string; fetch?: typeof fetch }) {
  return drawOne(db, want, { capUsd: o.capUsd, dir: o.dir, pay: { key: o.apiKey, owner: null, readerId: o.readerId, monthlyCapUsd: null }, fetch: o.fetch ?? fetch, style: imagePackOf(want.style) });
}

export async function drawWanted(db: Db, wanted: Wanted[], options: DrawOptions, report: DrawReport): Promise<DrawReport> {
  const { limit, dryRun = false, dir } = options;
  const pay = await paymentFor(db, options.apiKey);
  if (!dryRun && !pay.key) throw new Error("OPENAI_API_KEY is not set");
  report.spentUsd = await spend(db);
  if (dryRun) {
    report.wouldDraw = wanted.slice(0, limit);
    if (wanted.length > limit) report.stoppedBy = "limit";
    return report;
  }

  let failures = 0;
  let asked = 0;
  for (const want of wanted) {
    if (asked >= limit) {
      report.stoppedBy = "limit";
      break;
    }
    const step = await drawOne(db, want, { capUsd: options.capUsd ?? KIND_CAP_USD[kindOf(want)], dir, pay: pay as Payment & { key: string }, fetch: options.fetch ?? fetch, style: imagePackOf(want.style) });
    if (step.kind === "cancelled") {
      report.stoppedBy = "changed";
      break;
    }
    if (step.kind === "have") continue;
    if (step.kind === "cap") {
      report.stoppedBy = "cap";
      break;
    }
    asked += 1;
    if (step.kind === "failed") {
      report.failed.push({ ...want, error: step.error });
      if (++failures >= STOP_AFTER_FAILURES) {
        report.stoppedBy = "failures";
        break;
      }
    } else {
      failures = 0;
      report.drawn.push({ ...want, costUsd: step.costUsd, file: step.file });
    }
  }
  report.spentUsd = await spend(db);
  return report;
}

export const emptyReport = (): DrawReport => ({ drawn: [], failed: [], wouldDraw: [], unmatched: [], noLook: [], spentUsd: 0, stoppedBy: null });

/**
 * Draws the missing cover pictures for shelf and asked titles, one at a time. A title's picture is never drawn again,
 * and no more is drawn than the cap leaves room for (see drawOne).
 */
export async function drawPlates(db: Db, options: DrawOptions): Promise<DrawReport> {
  const report = emptyReport();
  const worlds = (await readyWorlds(db)).filter((w) => !options.worldId || w.id === options.worldId);
  const wanted: Wanted[] = [];
  for (const world of worlds) wanted.push(...(await wantedIn(db, world, await coverTitles(db, world.id), report, options.dir)));
  return drawWanted(db, wanted, options, report);
}

/**
 * The picture for one title's opening place, if it has none yet: for the engine or the world page to ask for once an
 * asked title is ready. Same cap and same never-twice rule; an unknown title draws nothing.
 */
export async function drawPlatesForTitle(db: Db, slug: string, options: Omit<DrawOptions, "limit" | "worldId"> = {}): Promise<DrawReport> {
  const report = emptyReport();
  // The engine, for the title an asked-for cover is drawn for (its own caller has the reader's key).
  const found = await findTitle(db, slug, "engine");
  if (!found.ok) return report;
  const world = (await readyWorlds(db)).find((w) => w.id === found.title.world.id);
  const wanted = world ? await wantedIn(db, world, [found.title], report, options.dir) : [];
  return drawWanted(db, wanted, { ...options, limit: 1 }, report);
}

/** Draws a ready author's candidate cover once under its candidate ID; publication keeps that ID only if the author includes it. */
export async function drawPlatesForAuthorCandidate(db: Db, worldId: string, candidateId: string, options: Omit<DrawOptions, "limit" | "worldId"> = {}): Promise<DrawReport> {
  const report = emptyReport();
  const row = await db
    .selectFrom("author_story")
    .select(["plan", "world_seq", "state", "published_at"])
    .where("id", "=", candidateId)
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  if (!row || row.state !== "ready" || row.published_at) {
    report.stoppedBy = "changed";
    return report;
  }
  const world = (await readyWorlds(db)).find((w) => w.id === worldId);
  const parsed = StoryPlan.safeParse(row?.plan);
  const first = parsed.success ? parsed.data.acts[0] : undefined;
  if (!world || !first || !(await planFitsPublication(db, worldId, row.world_seq))) return report;
  const want = await wantedForOpening(db, world, candidateId, { line: first.place, now: youOf(row.plan)?.now, seq: Number(row.world_seq) }, report, options.dir);
  if (want) want.candidateId = candidateId;
  return drawWanted(db, want ? [want] : [], { ...options, limit: 1 }, report);
}

/**
 * Draws one place again, over its picture: for a picture that came out wrong. The old file and rating record stay until
 * the new picture is written, so a failed draw keeps them. Same cap, lock and reservation as any draw. Throws if the
 * world is not ready, has no readable look, or has no such place.
 */
export async function redrawPlace(db: Db, worldId: string, placeKey: string, options: Omit<DrawOptions, "limit" | "worldId"> = {}): Promise<DrawReport> {
  if (await authorCoverKeyIsProtected(db, worldId, placeKey)) throw new Error("An author story's cover cannot be redrawn as a world place.");
  const world = (await readyWorlds(db)).find((w) => w.id === worldId);
  if (!world) throw new Error(`world ${worldId} is not ready for a story`);
  // A world nobody has published has no version to hold back: its live state is its current version.
  const context = await worldContext(db, worldId, await publishedPin(db, worldId));
  if (!context) throw new Error(`world ${worldId} has no readable look`);
  const place = context.places.find((p) => p.id === placeKey);
  if (!place) throw new Error(`world ${worldId} has no place ${placeKey}`);
  if (!context.style.kinds.includes("place")) throw new Error(`world ${worldId} draws with ${styleRef(context.style)}, which does not draw place pictures`);
  const want: Wanted = { worldId, placeKey, placeName: place.name, rating: world.rating, style: styleRef(context.style), replace: true, prompt: platePrompt(styledLook(context.look, context.style), place, context.sheets[place.id], world.rating, context.era) };
  return drawWanted(db, [want], { ...options, limit: 1 }, emptyReport());
}
