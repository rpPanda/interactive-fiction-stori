// Plan-only asks (roadmap/mp): N asks for a medium story, each planned by the call the ask path makes (ask.ts planRequest, with the
// terms and the showrunner choice service.ts planAsked gives it) and stopped there. No chapter is read or written, so
// service.planAsked, which writes the first chapter, is not called. Paid. Every call runs under the bot's key scope (key_owner
// 'botrun') and a budget: a call starts only if the card's known spend plus its worst case stays within --cap-usd, and none starts
// once the card's known spend has reached --stop-usd. Known spend is --prior-usd (spend the card made on another database) plus the
// ledger of this database since --since. Refuses any database whose name is not eoo_mp* or eoo_bot* (never eoo).
//
//   env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u STORY_MONTHLY_USD DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_mp_clean \
//     npx tsx scripts/plan-asks.ts --arm after --since <ISO> --prior-usd 1.2321 --cap-usd 3.5 --stop-usd 2.8 --out <file.json>
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { createDb, type Db } from "@/src/db";
import { botScope } from "@/src/botrun/spend";
import { BuildBudget, BuildHalt, withBudget } from "@/src/llm/budget";
import { withKeyScope } from "@/src/llm/scope";
import { askForTitle, planRequest, waitingRequest, worldIsReady } from "@/src/story/ask";
import { wantsShowrunner } from "@/src/story/showrunner";
import { worldBySlug } from "@/src/story/titles";

const WORLD = "the-adventures-of-sherlock-holmes";
const TERMS: Parameters<typeof askForTitle>[6] = { genre: "mystery", length: "medium", cast: { default: "leads-central", presence: {} } };
const SCRATCH = /^eoo_(mp|bot)[a-z0-9_]*$/;

interface Ask {
  n: number;
  askKey: string;
  outcome: "accepted" | "refused" | "not-asked" | "guard-halted";
  problems: string[];
  spineRepairs: number;
  repairs: number;
  checks: number;
  calls: number;
  usd: number;
  unpriced: number;
  errors: number;
  seconds: number;
}

async function spentSince(db: Db, since: string): Promise<number> {
  const { rows } = await sql<{ usd: string }>`select coalesce(sum(cost_usd), 0)::text as usd from model_call where created_at >= ${since}::timestamptz`.execute(db);
  return Number(rows[0].usd);
}

async function ledgerOf(db: Db, rowId: string) {
  const { rows } = await sql<{ calls: string; usd: string; unpriced: string; errors: string; spine: string; repairs: string; checks: string }>`
    select count(*)::text as calls, coalesce(sum(cost_usd), 0)::text as usd, count(*) filter (where cost_usd is null)::text as unpriced,
      count(*) filter (where error is not null)::text as errors, count(*) filter (where prompt_id = 'story.plan.spine.repair')::text as spine,
      count(*) filter (where prompt_id = 'story.plan.part.repair')::text as repairs, count(*) filter (where prompt_id like 'story.plan.leaks%')::text as checks
    from model_call where unit like ${`ask/${rowId}%`}`.execute(db);
  const r = rows[0];
  return { calls: Number(r.calls), usd: Number(r.usd), unpriced: Number(r.unpriced), errors: Number(r.errors), spineRepairs: Number(r.spine), repairs: Number(r.repairs), checks: Number(r.checks) };
}

async function planOne(db: Db, worldId: string, budget: BuildBudget, arm: string, tag: string, n: number): Promise<Ask> {
  const started = Date.now();
  const askKey = `plan-only-${arm}-${n}-${tag}`;
  const base = { n, askKey, problems: [] as string[], spineRepairs: 0, repairs: 0, checks: 0, calls: 0, usd: 0, unpriced: 0, errors: 0 };
  const done = async (outcome: Ask["outcome"], rowId: string | null, problems: string[]): Promise<Ask> => {
    const ledger = rowId ? await ledgerOf(db, rowId) : null;
    return { ...base, outcome, problems, ...(ledger ?? {}), seconds: Math.round((Date.now() - started) / 1000) };
  };
  const asked = await askForTitle(db, worldId, askKey, Infinity, { readerId: `botrun:plan-only:${n}`, keyOwner: null }, undefined, TERMS);
  if (!asked.ok) return done("not-asked", null, [asked.reason]);
  const waiting = await waitingRequest(db, askKey);
  if (!waiting || waiting.stage !== "plan") return done("not-asked", null, ["the request is not waiting for a plan"]);
  if (!(await worldIsReady(db, worldId))) return done("refused", waiting.id, ["the world is no longer ready for a story"]);
  try {
    const showrunner = wantsShowrunner(waiting, waiting.length);
    const kept = await planRequest(db, waiting.id, worldId, waiting.canon, waiting.length, { cast: waiting.cast, seat: waiting.seat, showrunner, readerWorldId: waiting.readerWorldId }, { genre: waiting.genre, narration: waiting.narration });
    if (kept) return done("accepted", waiting.id, []);
    const { rows } = await sql<{ plan: { problems?: string[] } }>`select plan from story_plan_pool where id = ${waiting.id}`.execute(db);
    const problems = rows[0]?.plan.problems ?? ["the plan was not kept"];
    return done(budget.halt ? "guard-halted" : "refused", waiting.id, problems);
  } catch (e) {
    if (!(e instanceof BuildHalt)) throw e;
    return done("guard-halted", waiting.id, [e.message]);
  }
}

async function main() {
  lockToLocalDatabase();
  const url = new URL(process.env.DATABASE_URL ?? "");
  const name = url.pathname.slice(1);
  if (url.hostname !== "localhost" || url.port !== "54391" || !SCRATCH.test(name)) throw new Error("set DATABASE_URL to a scratch database on localhost:54391 whose name is eoo_mp* or eoo_bot* (never eoo)");
  const { values } = parseArgs({
    options: {
      arm: { type: "string" },
      since: { type: "string" },
      "prior-usd": { type: "string", default: "0" },
      "cap-usd": { type: "string" },
      "stop-usd": { type: "string" },
      n: { type: "string", default: "6" },
      concurrency: { type: "string", default: "3" },
      world: { type: "string", default: WORLD },
      out: { type: "string" },
    },
  });
  if (!values.arm || !/^[a-z]+$/.test(values.arm)) throw new Error("--arm <name> is required");
  if (!values.since || Number.isNaN(Date.parse(values.since))) throw new Error("--since <ISO time> is required: the ledger of this database counts from there");
  if (!values.out) throw new Error("--out <file.json> is required");
  if (!values["cap-usd"] || !values["stop-usd"]) throw new Error("--cap-usd and --stop-usd are required");
  const cap = Number(values["cap-usd"]);
  const stop = Number(values["stop-usd"]);
  const prior = Number(values["prior-usd"]);
  const n = Number(values.n);
  const concurrency = Number(values.concurrency);
  if (![cap, stop, prior].every(Number.isFinite) || cap <= 0 || stop <= 0 || stop > cap || prior < 0) throw new Error("--cap-usd and --stop-usd are positive numbers with stop <= cap, and --prior-usd is not negative");
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(concurrency) || concurrency < 1) throw new Error("--n and --concurrency are whole numbers of at least 1");
  const db = createDb();
  try {
    const { rows } = await sql<{ db: string }>`select current_database() as db`.execute(db);
    if (rows[0].db !== name) throw new Error(`connected to ${rows[0].db}, not ${name}`);
    const world = await worldBySlug(db, values.world);
    if (!world) throw new Error(`no ready world "${values.world}"`);
    const since = values.since;
    const known = async () => prior + (await spentSince(db, since));
    const budget = new BuildBudget({
      check: async () => {
        const spentUsd = await known();
        return { spentUsd, capUsd: cap, stopped: spentUsd >= stop };
      },
    });
    const tag = Date.now().toString(36);
    const asks: Ask[] = [];
    console.log(`arm ${values.arm} on ${name}: ${n} asks, concurrency ${concurrency}; prior $${prior.toFixed(4)}; known $${(await known()).toFixed(4)}; cap $${cap}, stop line $${stop}`);
    let next = 1;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i > n) return;
        if (budget.halt) {
          asks.push({ n: i, askKey: "", outcome: "guard-halted", problems: ["not started: the guard had halted the run"], spineRepairs: 0, repairs: 0, checks: 0, calls: 0, usd: 0, unpriced: 0, errors: 0, seconds: 0 });
          continue;
        }
        const ask = await planOne(db, world.id, budget, values.arm!, tag, i);
        asks.push(ask);
        console.log(`ask ${i}: ${ask.outcome}, spine re-asks ${ask.spineRepairs}, repairs ${ask.repairs}, $${ask.usd.toFixed(4)}; ${ask.problems.join(" | ").slice(0, 300)}`);
      }
    };
    await withKeyScope(botScope(null), () => withBudget(budget, () => Promise.all(Array.from({ length: Math.min(concurrency, n) }, worker))));
    asks.sort((a, b) => a.n - b.n);
    const total = await known();
    const report = { arm: values.arm, database: name, world: values.world, terms: TERMS, since, priorUsd: prior, knownSpendUsd: total, capUsd: cap, stopLineUsd: stop, halted: budget.halt?.message ?? null, asks };
    writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`saved ${values.out}; known spend $${total.toFixed(4)}${report.halted ? `; halted: ${report.halted}` : ""}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
