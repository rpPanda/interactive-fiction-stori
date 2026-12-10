// The real engine for a bot run: the same functions the reading page calls (src/story/service.ts begin, read, choose,
// retryFailed, writeOn, and the ask's planAsked), run in this process where the page would hand them to the work queue.
// What the page does that a bot has no use for is left out: the pictures (frontispiece, headpieces, an ask's cover), which
// a bot cannot see and which cost. The service is imported here, not at the top, so the caller can set the site's limits
// in the environment first (they are read when the service is first loaded).
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { safeMessage } from "@/src/llm/redact";
import { StoryOperationRejected } from "@/src/story/state";
import { actBreakTimings } from "@/src/story/showrunner/work";
import { loadStory } from "@/src/story/store";
import { peopleByAct } from "./report";
import { BOT_OWNER } from "./spend";
import type { ActPath, ActPlanned, ActPlanRun, BeginSpec, Begun, Clock, Failure, ReaderEngine, StoryAudit, StoryShot } from "./types";

type Service = typeof import("@/src/story/service");

/** The most failures one story puts in a report: enough to see a pattern, few enough to read. */
const FAILURES_MAX = 40;

/** What a bot needs of the page's own view of a story. */
export function shotOf(view: Awaited<ReturnType<Service["read"]>> & object): StoryShot {
  // The act-break interlude (plan E5) is `actBreak` on the view (planning, then writing, with the time the stage began).
  const pending = view as { pending?: unknown; interlude?: unknown };
  return {
    chapters: view.chapters.map((c) => ({ number: c.number, title: c.title, paragraphs: c.paragraphs.map((p) => p.text), complete: c.complete, choices: c.choices, ...(c.part !== undefined ? { part: c.part } : {}) })),
    ending: view.ending ? { tone: view.ending.tone } : null,
    failed: view.failed,
    pending: Boolean(view.actBreak ?? pending.pending ?? pending.interlude),
  };
}

export async function createServiceEngine({ db, world, clock }: { db: Db; world: { id: string; slug: string }; clock: Clock }): Promise<ReaderEngine> {
  const svc = await import("@/src/story/service");
  const { titlesInWorld } = await import("@/src/story/titles");
  const { askedTitle } = await import("@/src/story/ask");
  const work = new Map<string, Promise<unknown>>();

  /** Starts the story's writing, as the page's work item does, unless it is already under way here. */
  const kick = (storyId: string) => {
    if (work.has(storyId)) return;
    const running = svc
      .writeOn(storyId)
      .catch((e: unknown) => console.error(`botrun: writing ${storyId} failed`, safeMessage(e)))
      .finally(() => work.delete(storyId));
    work.set(storyId, running);
  };

  const beginFrom = async (slug: string, spec: BeginSpec, title: string | null, planMs: number | null): Promise<Begun> => {
    const beganAt = clock.now();
    const begun = await svc.begin(slug, {}, randomUUID(), { readerId: spec.readerId, keyOwner: null });
    if (!begun.ok) throw new Error(`the story was not begun: ${begun.reason}`);
    kick(begun.storyId);
    return { storyId: begun.storyId, title, planMs, beganAt };
  };

  return {
    async begin(spec) {
      if (spec.start === "shelf") {
        const shelf = (await titlesInWorld(db, world.id)).filter((t) => t.genre === spec.genre && t.length === spec.length);
        if (!shelf.length) throw new Error(`no ${spec.length} ${spec.genre} title on the shelf of ${world.slug}: start from an ask (--start ask)`);
        const title = shelf[spec.index % shelf.length];
        return beginFrom(title.slug, spec, title.title, null);
      }
      const askKey = randomUUID();
      // A longer story is planned act by act only for a reader's own settings (wantsShowrunner): a bot asks as a reader does who has chosen
      // how present the world's leading people are on the edition page, and where the story begins; the default asks for neither.
      const terms = { genre: spec.genre, ...(spec.length === "short" ? {} : { length: spec.length }), cast: { default: spec.cast, presence: {} }, ...(spec.seat ? { seat: spec.seat } : {}) };
      const asked = await svc.askForAnother(world.id, askKey, { readerId: spec.readerId, keyOwner: null }, undefined, terms);
      if (!asked.ok) throw new Error(`the ask was refused: ${asked.reason}`);
      const askedAt = clock.now();
      await svc.planAsked(askKey);
      const got = await askedTitle(db, askKey);
      if (got?.status !== "ready" || !got.title) throw new Error(`the ask did not become a title (${got?.status ?? "gone"})`);
      return beginFrom(got.title.slug, spec, got.title.title, clock.now() - askedAt);
    },

    async read(storyId) {
      const view = await svc.read(storyId);
      if (!view) return null;
      // The page starts the writing a story needs and does not have under way, on every read.
      if (!view.closed && (await svc.needsWriting(storyId))) kick(storyId);
      return shotOf(view);
    },

    async choose(storyId, action) {
      try {
        const view = await svc.choose(storyId, action, null);
        if (!view) return false;
      } catch (e) {
        if (e instanceof StoryOperationRejected) return false;
        throw e;
      }
      kick(storyId);
      return true;
    },

    async retry(storyId) {
      const cleared = await svc.retryFailed(storyId);
      if (cleared) kick(storyId);
      return cleared;
    },

    async settle(storyId, ms) {
      const deadline = Date.now() + ms;
      for (let round = 0; round < 4 && Date.now() < deadline; round++) {
        if (await svc.needsWriting(storyId)) kick(storyId);
        const running = work.get(storyId);
        if (!running) return;
        await Promise.race([running, new Promise((resolve) => setTimeout(resolve, Math.max(0, deadline - Date.now())))]);
      }
    },

    audit: (storyId, spec) => auditStory(db, storyId, spec.readerId),
  };
}

/** What a story cost and what its checks did, from the calls recorded under the bot's reader id and the story's own rows. */
export async function auditStory(db: Db, storyId: string, readerId: string): Promise<StoryAudit> {
  const calls = await db
    .selectFrom("model_call")
    .select(["id", "stage", "unit", "attempt", "cost_usd", "latency_ms", "error"])
    .where("reader_id", "=", readerId)
    .where("key_owner", "=", BOT_OWNER)
    .orderBy("created_at")
    .execute();
  const chapters = await db.selectFrom("story_chapter").select(["number", "branch", "error", "retries"]).where("story_id", "=", storyId).execute();
  const state = await loadStory(db, storyId).catch(() => null);

  const costOf = (c: { cost_usd: unknown }) => Number(c.cost_usd ?? 0);
  const costByStage: Record<string, number> = {};
  for (const c of calls) costByStage[c.stage] = (costByStage[c.stage] ?? 0) + costOf(c);
  const idsOf = (match: (unit: string) => boolean, max = 12) => calls.filter((c) => c.unit !== null && match(c.unit)).slice(0, max).map((c) => c.id);

  const failures: Failure[] = [];
  const add = (f: Omit<Failure, "storyId">) => failures.length < FAILURES_MAX && failures.push({ ...f, storyId });

  // A chapter held or failed shows as an error on its row, and retried as a count of retries.
  let holds = 0;
  for (const ch of chapters) {
    const unit = `story/${storyId}/${ch.number}/${ch.branch || "start"}`;
    const held = ch.error !== null && /held back/.test(ch.error);
    holds += ch.retries + (ch.error !== null ? 1 : 0);
    if (ch.error !== null || ch.retries > 0) {
      add({ kind: held ? "hold" : ch.error !== null ? "failed" : "retry", chapter: ch.number, detail: ch.error ?? `chapter ${ch.number} was retried ${ch.retries} time(s)`, callIds: idsOf((u) => u === unit || u.startsWith(`${unit}/`)) });
    }
  }

  // Repairs, one per unit however many attempts it took: the output check's (…/repair) and the contradiction check's, before release (…/live/repair).
  const repairUnits = (live: boolean) => [...new Set(calls.flatMap((c) => (c.unit?.endsWith("/repair") && c.unit.includes("/live/") === live ? [c.unit] : [])))];
  for (const unit of repairUnits(true)) add({ kind: "repair", chapter: Number(unit.split("/")[2]) || undefined, detail: "a chapter written ahead was repaired for a contradiction before release", callIds: idsOf((u) => u.startsWith(unit.replace(/\/repair$/, "/"))) });
  for (const unit of repairUnits(false)) add({ kind: "repair", chapter: Number(unit.split("/")[2]) || undefined, detail: "a chapter's flagged paragraphs were rewritten by the output check", callIds: idsOf((u) => u.startsWith(unit.replace(/\/repair$/, "/"))) });

  // The acts of a story planned act by act, from its plan's spine (who planned each) and the work item's rows (when it was planned and opened).
  const spine = state?.plan?.spine?.acts ?? null;
  const timings = spine ? await actBreakTimings(db, storyId) : [];

  // What an act planned at a break cost: every call recorded under the act's own unit (story/<id>/act/<n>, acts.ts: the agent and its sub-agents,
  // the part planner and its repair, the spoiler check, every retry) and the chapters that open the act, written ahead behind its break. Summed
  // from the calls, so an act the part planner made alone (the work item records no agent cost for it) costs what it cost.
  const breakUnit = new RegExp(`^story/${storyId}/act/(\\d+)(?:/|$)`);
  const actOf = (unit: string | null) => (unit ? Number(breakUnit.exec(unit)?.[1] ?? NaN) : NaN);
  const atBreak = (act: number) => ({
    plan: calls.filter((c) => actOf(c.unit) === act),
    opening: spine?.[act - 1] ? calls.filter((c) => c.unit?.startsWith(`story/${storyId}/${spine[act - 1].from}/`)) : [],
  });
  const usdOf = (rows: typeof calls) => rows.reduce((n, c) => n + costOf(c), 0);

  const planned: ActPlanned[] = (spine ?? []).flatMap((a, i): ActPlanned[] => {
    if (!a.detail) return [];
    const row = timings.find((t) => t.act === i + 1);
    const { plan, opening } = atBreak(i + 1);
    return [{ act: i + 1, by: a.detail.by, outcome: row?.outcome ?? null, costUsd: i === 0 ? null : usdOf(plan) + usdOf(opening), secondsToPlan: row?.seconds_to_plan ?? null, secondsToOpen: row?.seconds_to_first_paragraph ?? null }];
  });
  const actPath: ActPath | null = state ? { byAct: spine !== null, acts: planned, agent: planned.filter((a) => a.by === "showrunner").length, fallback: planned.filter((a) => a.by === "planner").length } : null;

  // The showrunner's runs at the ask (a plan made whole, or the first act) are timed by their calls; an act at a break by its work item (queued to planned).
  const runsOf = (rows: typeof calls): ActPlanRun[] => {
    const runs = new Map<string, ActPlanRun>();
    for (const c of rows) {
      if (c.stage !== "agent-showrunner" || !c.unit) continue;
      const run = c.unit.replace(/(\/showrunner\/\d+).*$/, "$1");
      const had = runs.get(run) ?? { costUsd: 0, openingUsd: 0, ms: 0, callIds: [] };
      runs.set(run, { ...had, costUsd: had.costUsd + costOf(c), ms: had.ms + c.latency_ms, callIds: [...had.callIds, c.id] });
    }
    return [...runs.values()];
  };
  const breakActs = [...new Set([...timings.filter((t) => t.seconds_to_plan !== null).map((t) => t.act), ...calls.map((c) => actOf(c.unit)).filter((n) => !Number.isNaN(n))])].sort((a, b) => a - b);
  const atBreakRuns: ActPlanRun[] = breakActs.map((act) => {
    const { plan, opening } = atBreak(act);
    const row = timings.find((t) => t.act === act);
    return { costUsd: usdOf(plan) + usdOf(opening), openingUsd: usdOf(opening), ms: row?.seconds_to_plan != null ? Math.round(row.seconds_to_plan * 1000) : plan.reduce((n, c) => n + c.latency_ms, 0), callIds: plan.slice(0, 4).map((c) => c.id) };
  });
  const actPlans = [...atBreakRuns, ...runsOf(calls.filter((c) => Number.isNaN(actOf(c.unit))))];

  for (const c of calls.filter((x) => x.error !== null)) add({ kind: "call-failed", detail: `${c.stage}${c.unit ? ` (${c.unit})` : ""}: ${c.error!.slice(0, 200)}`, callIds: [c.id] });

  let contradictionsLeft = 0;
  for (const [chapter, findings] of Object.entries(state?.findings ?? {})) {
    contradictionsLeft += findings.length;
    for (const f of findings) add({ kind: "check", chapter: Number(chapter), detail: `contradiction left after repair: ${f.quote} (against ${f.factId}: ${state!.facts[f.factId]?.text ?? "?"}) — ${f.explanation}`, callIds: idsOf((u) => u === `story/${storyId}/memory/${chapter}`) });
  }

  const disputes = await db.selectFrom("story_grade").select(["number", "grader", "verdict"]).where("story_id", "=", storyId).execute();
  for (const d of disputes.filter((g) => (g.verdict as { forPerson?: boolean }).forPerson)) add({ kind: "grader", chapter: d.number, detail: `the graders disagree about chapter ${d.number} (${d.grader})`, callIds: [] });

  return {
    costUsd: calls.reduce((n, c) => n + costOf(c), 0),
    calls: calls.length,
    costByStage,
    retries: calls.filter((c) => c.attempt > 1).length,
    failedCalls: calls.filter((c) => c.error !== null).length,
    holds,
    outputRepairs: repairUnits(false).length,
    contradictionRepairs: repairUnits(true).length,
    contradictionsLeft,
    actPlans,
    actPath,
    newPeople: state?.plan ? peopleByAct(state.plan).map((a) => a.fresh.length) : null,
    failures,
  };
}
