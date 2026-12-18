// The superadmin's model spend (app/admin/spend): what the model calls of a period cost, by day, utility, model, reader and
// payer. The site's keys are counted the way the monthly cap counts them (siteSpend, reservedSpend, STORY_MONTHLY_USD), so the
// two agree. Read-only: only the columns that are added up are selected, never a prompt, a response or a parsed answer.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { reservedSpend, siteSpend, siteStorySpendLimits } from "@/src/llm/spend";

export const PERIODS = ["today", "week", "month", "last-month"] as const;
export type Period = (typeof PERIODS)[number];
export const PAYERS = ["all", "site", "own"] as const;
export type Payer = (typeof PAYERS)[number];

/** The period the URL names, or this month when it names none the page knows. */
export const parsePeriod = (value: unknown): Period => PERIODS.find((p) => p === value) ?? "month";
/** The payer the URL names, or everyone. */
export const parsePayer = (value: unknown): Payer => PAYERS.find((p) => p === value) ?? "all";

/** A UTC span: `from` is in it, `to` is not. */
export interface Bounds {
  from: Date;
  to: Date;
}

/** Whole UTC days and months: today; the last seven days with today; this month; last month. */
export function periodBounds(period: Period, now: Date): Bounds {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const utc = (dayOfMonth: number, monthIndex = month) => new Date(Date.UTC(year, monthIndex, dayOfMonth));
  switch (period) {
    case "today":
      return { from: utc(day), to: utc(day + 1) };
    case "week":
      return { from: utc(day - 6), to: utc(day + 1) };
    case "month":
      return { from: utc(1), to: utc(1, month + 1) };
    case "last-month":
      return { from: utc(1, month - 1), to: utc(1) };
  }
}

/**
 * The calls of a span and a payer. The site's keys count only this site's calls when SPEND_SITE is set, as the cap does; a
 * reader's own key counts all of theirs, as their own cap does.
 */
function callsIn(db: Db, bounds: Bounds, payer: Payer) {
  let query = db.selectFrom("model_call").where("created_at", ">=", bounds.from).where("created_at", "<", bounds.to);
  if (payer === "site") query = query.where("key_owner", "is", null);
  if (payer === "own") query = query.where("key_owner", "is not", null);
  const site = process.env.SPEND_SITE;
  if (site) query = query.where((eb) => eb.or([eb("key_owner", "is not", null), eb("site", "=", site)]));
  return query;
}

export interface Spend {
  calls: number;
  usd: number;
}

export interface ReaderSpend extends Spend {
  label: string;
  email: string | null;
}

export interface PayerSpend extends Spend {
  payer: Exclude<Payer, "all">;
}

export interface MonthlyCap {
  capUsd: number | null;
  spentUsd: number;
  heldUsd: number;
  roomUsd: number | null;
}

export interface SpendReport {
  bounds: Bounds;
  totals: Spend & { failed: number; unpriced: number; averageUsd: number | null };
  days: (Spend & { day: string })[];
  utilities: (Spend & { stage: string })[];
  models: (Spend & { provider: string; model: string; inputTokens: number; cachedTokens: number; outputTokens: number })[];
  readers: { shown: ReaderSpend[]; others: (Spend & { readers: number }) | null };
  payers: PayerSpend[];
  cap: MonthlyCap | null;
}

const COUNT = sql<string>`count(*)`;
const SPEND = sql<string>`coalesce(sum(cost_usd), 0)`;

export async function spendReport(db: Db, period: Period, payer: Payer, now: Date): Promise<SpendReport> {
  const bounds = periodBounds(period, now);
  const [totals, days, utilities, models, readers, payers, cap] = await Promise.all([
    totalsOf(db, bounds, payer),
    daysOf(db, bounds, payer),
    utilitiesOf(db, bounds, payer),
    modelsOf(db, bounds, payer),
    readersOf(db, bounds, payer),
    payersOf(db, bounds, payer),
    period === "month" ? monthlyCap(db, now) : null,
  ]);
  return { bounds, totals, days, utilities, models, readers, payers, cap };
}

async function totalsOf(db: Db, bounds: Bounds, payer: Payer): Promise<SpendReport["totals"]> {
  const row = await callsIn(db, bounds, payer)
    .select([
      SPEND.as("usd"),
      COUNT.as("calls"),
      sql<string>`count(*) filter (where error is not null)`.as("failed"),
      sql<string>`count(*) filter (where cost_usd is null)`.as("unpriced"),
      sql<string>`count(*) filter (where error is null)`.as("succeeded"),
      sql<string>`coalesce(sum(cost_usd) filter (where error is null), 0)`.as("succeededUsd"),
    ])
    .executeTakeFirstOrThrow();
  const succeeded = Number(row.succeeded);
  return {
    usd: Number(row.usd),
    calls: Number(row.calls),
    failed: Number(row.failed),
    unpriced: Number(row.unpriced),
    averageUsd: succeeded > 0 ? Number(row.succeededUsd) / succeeded : null,
  };
}

async function daysOf(db: Db, bounds: Bounds, payer: Payer): Promise<SpendReport["days"]> {
  const day = sql<string>`to_char((created_at at time zone 'UTC')::date, 'YYYY-MM-DD')`;
  const rows = await callsIn(db, bounds, payer).select([day.as("day"), COUNT.as("calls"), SPEND.as("usd")]).groupBy(day).orderBy(day).execute();
  return rows.map((r) => ({ day: r.day, calls: Number(r.calls), usd: Number(r.usd) }));
}

async function utilitiesOf(db: Db, bounds: Bounds, payer: Payer): Promise<SpendReport["utilities"]> {
  const rows = await callsIn(db, bounds, payer).select(["stage", COUNT.as("calls"), SPEND.as("usd")]).groupBy("stage").execute();
  return rows.map((r) => ({ stage: r.stage, calls: Number(r.calls), usd: Number(r.usd) })).sort((a, b) => b.usd - a.usd);
}

async function modelsOf(db: Db, bounds: Bounds, payer: Payer): Promise<SpendReport["models"]> {
  const rows = await callsIn(db, bounds, payer)
    .select([
      "provider",
      "model",
      COUNT.as("calls"),
      sql<string>`coalesce(sum(input_tokens), 0)`.as("inputTokens"),
      sql<string>`coalesce(sum(cached_input_tokens), 0)`.as("cachedTokens"),
      sql<string>`coalesce(sum(output_tokens), 0)`.as("outputTokens"),
      SPEND.as("usd"),
    ])
    .groupBy(["provider", "model"])
    .execute();
  return rows
    .map((r) => ({
      provider: r.provider,
      model: r.model,
      calls: Number(r.calls),
      inputTokens: Number(r.inputTokens),
      cachedTokens: Number(r.cachedTokens),
      outputTokens: Number(r.outputTokens),
      usd: Number(r.usd),
    }))
    .sort((a, b) => b.usd - a.usd);
}

async function readersOf(db: Db, bounds: Bounds, payer: Payer): Promise<SpendReport["readers"]> {
  const rows = await callsIn(db, bounds, payer).select(["reader_id", COUNT.as("calls"), SPEND.as("usd")]).groupBy("reader_id").execute();
  const ids = rows.flatMap((r) => (r.reader_id ? [r.reader_id] : []));
  const people = ids.length ? await db.selectFrom("auth_user").select(["id", "name", "email"]).where("id", "in", ids).execute() : [];
  const named = new Map(people.map((p) => [p.id, p]));
  const byReader = new Map<string, ReaderSpend>();
  for (const r of rows) {
    const who = readerOf(r.reader_id, named);
    const row = byReader.get(who.key) ?? { label: who.label, email: who.email, calls: 0, usd: 0 };
    row.calls += Number(r.calls);
    row.usd += Number(r.usd);
    byReader.set(who.key, row);
  }
  return topReaders([...byReader.values()]);
}

/** Who a reader_id is: an account by name and email; the calls with no reader; signed-out readers together; anything else. */
function readerOf(id: string | null, named: Map<string, { name: string; email: string }>) {
  if (id === null) return { key: "none", label: "No reader (builds, system)", email: null };
  const person = named.get(id);
  if (person) return { key: `user:${id}`, label: person.name, email: person.email };
  return id.startsWith("anon_")
    ? { key: "anon", label: "Signed-out readers", email: null }
    : { key: "other", label: "Other (not an account)", email: null };
}

/** The top readers by spend, and the rest summed into one row. */
export function topReaders(rows: ReaderSpend[], top = 20): SpendReport["readers"] {
  const sorted = [...rows].sort((a, b) => b.usd - a.usd || b.calls - a.calls);
  const rest = sorted.slice(top);
  return {
    shown: sorted.slice(0, top),
    others: rest.length ? { readers: rest.length, calls: rest.reduce((n, r) => n + r.calls, 0), usd: rest.reduce((n, r) => n + r.usd, 0) } : null,
  };
}

/** The payers the filter shows, each with its calls and spend: both for everyone, only the chosen one otherwise. */
async function payersOf(db: Db, bounds: Bounds, payer: Payer): Promise<SpendReport["payers"]> {
  const rows = await callsIn(db, bounds, payer)
    .select([sql<boolean>`key_owner is not null`.as("own"), COUNT.as("calls"), SPEND.as("usd")])
    .groupBy(sql`key_owner is not null`)
    .execute();
  const shown: Exclude<Payer, "all">[] = payer === "all" ? ["site", "own"] : [payer];
  return shown.map((paid) => {
    const row = rows.find((r) => r.own === (paid === "own"));
    return { payer: paid, calls: Number(row?.calls ?? 0), usd: Number(row?.usd ?? 0) };
  });
}

/** The site's monthly cap as the admission check reads it: what it has spent and holds this UTC month, and the room left. */
export async function monthlyCap(db: Db, now: Date): Promise<MonthlyCap> {
  const { monthlyUsd } = siteStorySpendLimits();
  const spentUsd = await siteSpend(db, "month", now);
  const heldUsd = await reservedSpend(db);
  return {
    capUsd: monthlyUsd,
    spentUsd,
    heldUsd,
    roomUsd: monthlyUsd === null ? null : Math.max(monthlyUsd - spentUsd - heldUsd, 0),
  };
}

const UTILITY: Partial<Record<string, string>> = {
  "story-plan": "Planning a story",
  "story-chapter": "Writing a chapter",
  "story-polish": "Polishing a chapter",
  "story-choices": "Choices and titles",
  "story-memory": "Remembering a story",
  "story-grade": "Grading a chapter",
  "story-review": "Reviewing a chapter",
  "look.draft": "Drafting a look",
  plate: "Pictures",
  "world-index": "Search index for a world",
};

/** What a stage is for, in plain words; the raw stage name is shown beside it. */
export function utilityName(stage: string): string {
  const known = UTILITY[stage];
  if (known) return known;
  const words = stage.replace(/[-._]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
