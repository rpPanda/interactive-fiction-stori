import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";

// The queries are read from docs/DEPLOY.md, so the test runs the text an operator copies.
const section = readFileSync("docs/DEPLOY.md", "utf8").split("## Operating signals (AR-E4)")[1].split("\n## ")[0];
const queries = new Map([...section.matchAll(/```sql\n([\s\S]*?)```/g)].map(([, text]): [string, string] => [labelOf(text), text]));

function labelOf(text: string): string {
  const match = /^-- ([\w-]+):/.exec(text);
  if (!match) throw new Error("a signal query has no label");
  return match[1];
}

const ALLOWED = ["item", "kind", "n", "oldest_min", "last_24h", "expired_min", "idle_held", "due_rows", "overdue_rows", "oldest_days", "cost_rows_text_removed", "unpriced_24h", "unpriced_this_month", "unpriced_all_time", "all_known_usd", "all_unpriced", "site_counted_usd", "site_held_usd", "unsupported_format", "invalid_shape"];

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Healthy rows (done build, released chapter, priced call, scrubbed old call, shelf plan, ready author) add to no count.
const seed = `
insert into work (id, slug, title, file_sha256, rights_basis, report)
  values ('${u(3)}', 'synthetic-work', 'Synthetic work', 'synthetic', 'public_domain_us', '{}');
insert into world (id, name, visibility) values ('${u(1)}', 'Public world', 'public'), ('${u(2)}', 'Private world', 'private');
insert into story (id, world_id) values ('${u(11)}', '${u(1)}'), ('${u(12)}', '${u(1)}'), ('${u(13)}', '${u(1)}');
insert into story_operation (story_id, seq, id, kind, schema_version, payload, actor, created_at)
  values ('${u(11)}', 1, '${u(61)}', 'story.start', 1, '{}', 'reader', now() - interval '1 hour');
insert into story_chapter (story_id, number, branch, brief, title, complete, gate, error, lease_until, created_at) values
  ('${u(11)}', 1, '', '{}', 'One', true, 'released', null, null, now() - interval '3 hours'),
  ('${u(11)}', 2, 'left', '{}', 'Two', false, null, null, now() - interval '20 minutes', now() - interval '2 hours'),
  ('${u(11)}', 2, 'right', '{}', 'Two', false, 'held', null, null, now() - interval '5 hours'),
  ('${u(12)}', 1, '', '{}', 'One', false, null, 'The writer stopped before the chapter was finished.', null, now() - interval '1 hour'),
  ('${u(13)}', 1, '', '{}', 'One', false, 'held', 'This chapter could not be checked, so it was held back.', null, now() - interval '2 hours'),
  ('${u(13)}', 2, '', '{}', 'Two', false, 'held', 'This chapter was held back because it put someone who may be a minor in a romance.', null, now() - interval '2 hours');
insert into build_job (id, work_id, status, rights_answer, created_at, lease_until, finished_at, error) values
  ('${u(21)}', '${u(3)}', 'done', 'public_domain_us', now() - interval '2 days', null, now() - interval '1 day', null),
  ('${u(22)}', '${u(3)}', 'queued', 'public_domain_us', now() - interval '2 hours', null, null, null),
  ('${u(23)}', '${u(3)}', 'running', 'public_domain_us', now() - interval '1 hour', now() - interval '10 minutes', null, null),
  ('${u(24)}', '${u(3)}', 'failed', 'public_domain_us', now() - interval '4 hours', null, now() - interval '3 hours', 'Reading stopped.'),
  ('${u(25)}', '${u(3)}', 'stopped', 'public_domain_us', now() - interval '3 days', null, now() - interval '2 days', null),
  ('${u(26)}', '${u(3)}', 'paused', 'public_domain_us', now() - interval '5 hours', null, null, 'Budget spent.'),
  ('${u(27)}', '${u(3)}', 'running', 'public_domain_us', now() - interval '3 hours', null, null, null);
insert into story_plan_pool (id, world_id, plan, begin_key, created_at, ask_attempts, ask_failed_at, ready_notice) values
  ('${u(31)}', '${u(1)}', '{}', 'shelf-1', now() - interval '1 day', 0, null, 'none'),
  ('${u(32)}', '${u(1)}', '{}', 'ask/a1', now() - interval '3 hours', 1, null, 'none'),
  ('${u(33)}', '${u(1)}', '{}', 'ask/a2', now() - interval '3 hours', 2, now() - interval '2 hours', 'none'),
  ('${u(34)}', '${u(1)}', '{}', 'shelf-2', now() - interval '1 day', 0, null, 'failed'),
  ('${u(35)}', '${u(1)}', '{}', 'shelf-3', now() - interval '1 day', 0, null, 'attempting');
insert into author_story (id, world_id, request_key, premise, genre, state, world_seq, attempts, claimed_until, created_at, updated_at) values
  ('${u(41)}', '${u(1)}', '${u(51)}', 'Ready premise', 'mystery', 'ready', 1, 1, null, now() - interval '5 days', now() - interval '4 days'),
  ('${u(42)}', '${u(1)}', '${u(52)}', 'Planning premise', 'mystery', 'planning', 1, 0, null, now() - interval '2 hours', now() - interval '2 hours'),
  ('${u(43)}', '${u(1)}', '${u(53)}', 'Writing premise', 'mystery', 'writing', 1, 1, now() - interval '30 minutes', now() - interval '1 hour', now() - interval '1 hour'),
  ('${u(44)}', '${u(1)}', '${u(54)}', 'Failed premise', 'mystery', 'failed', 1, 2, null, now() - interval '2 hours', now() - interval '1 hour'),
  ('${u(45)}', '${u(2)}', '${u(55)}', 'Private premise', 'mystery', 'planning', 1, 0, null, now() - interval '30 minutes', now() - interval '30 minutes'),
  ('${u(46)}', '${u(1)}', '${u(56)}', 'Old premise', 'mystery', 'planning', 1, 0, null, now() - interval '30 hours', now() - interval '30 hours');
insert into model_call (id, stage, prompt_id, prompt_version, provider, model, settings, request_sha256, request, raw_output, parsed, latency_ms, attempt, fallback_used, cost_usd, site, key_owner, created_at) values
  ('${u(71)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{"x":1}', null, null, 1, 1, false, 0.05, 'cloudflare', null, now()),
  ('${u(72)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{"x":1}', null, null, 1, 1, false, null, 'cloudflare', null, now()),
  ('${u(73)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{"x":1}', null, null, 1, 1, false, null, 'cloudflare', 'synthetic-reader', now()),
  ('${u(74)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{"p":"text"}', 'raw text', '{"a":1}', 1, 1, false, 0.01, 'cloudflare', null, now() - interval '100 days'),
  ('${u(75)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{}', null, null, 1, 1, false, 0.02, 'cloudflare', null, now() - interval '95 days'),
  ('${u(76)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{}', 'raw text', null, 1, 1, false, 0.03, 'cloudflare', null, now() - interval '100 days'),
  ('${u(77)}', 'story', 'synthetic', 1, 'openai', 'synthetic', '{}', 'synthetic', '{}', null, '{"b":2}', 1, 1, false, 0.04, 'cloudflare', null, now() - interval '100 days');
insert into spend_reservation (id, site, usd, expires_at) values
  ('${u(81)}', 'cloudflare', 0.30, now() + interval '30 minutes'),
  ('${u(82)}', 'cloudflare', 0.40, now() - interval '5 minutes');
insert into reading_milestone (story_id, kind, chapter, created_at) values
  ('${u(11)}', 'started', 0, now() - interval '1 day'),
  ('${u(13)}', 'started', 0, now() - interval '100 days');
insert into world_snapshot (world_id, seq, state) values
  ('${u(1)}', 0, '{"state":{},"mentions":{}}'),
  ('${u(1)}', 1, '{"format":2,"state":{},"mentions":{}}'),
  ('${u(1)}', 2, '[1,2]'),
  ('${u(1)}', 3, '{"state":[],"mentions":{}}'),
  ('${u(1)}', 4, '{"format":1,"state":{},"mentions":{}}');
`;

const numeric = (value: unknown) => (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value);

describe("operating signals in docs/DEPLOY.md", () => {
  let db: Db;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    await sql.raw(seed).execute(db);
  }, 60_000);

  afterAll(async () => {
    await drop();
  });

  async function run(label: string): Promise<Record<string, unknown>[]> {
    const text = queries.get(label);
    if (!text) throw new Error(`no signal query labelled ${label}`);
    const { rows } = await sql.raw<Record<string, unknown>>(text).execute(db);
    return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, numeric(value)])));
  }

  it("names the ten signal queries", () => {
    expect([...queries.keys()].sort()).toEqual(["abandoned", "check-unavailable", "expired-claims", "held-chapters", "owed-work", "paused-and-idle", "privacy-cleanup", "snapshot-shape", "spend-reconciliation", "unpriced-calls"]);
  });

  it("counts owed, expired, abandoned, paused and idle work and leaves the healthy rows out", async () => {
    expect(await run("owed-work")).toEqual([
      { kind: "build", n: 3, oldest_min: 180 },
      { kind: "ask", n: 1, oldest_min: 180 },
      { kind: "author", n: 2, oldest_min: 120 },
      { kind: "chapter", n: 2, oldest_min: 300 },
    ]);
    expect(await run("expired-claims")).toEqual([
      { kind: "chapter", n: 1, expired_min: 20 },
      { kind: "author", n: 1, expired_min: 30 },
      { kind: "build", n: 1, expired_min: 10 },
      { kind: "budget hold", n: 1, expired_min: 5 },
    ]);
    expect(await run("abandoned")).toEqual([
      { item: "build failed", n: 1, last_24h: 1 },
      { item: "build stopped by author", n: 1, last_24h: 0 },
      { item: "requested title, tries used", n: 1, last_24h: 1 },
      { item: "author candidate failed", n: 1, last_24h: 1 },
      { item: "chapter with error", n: 3, last_24h: null },
      { item: "ready email failed or attempting", n: 2, last_24h: null },
    ]);
    expect(await run("paused-and-idle")).toEqual([
      { item: "paused: build (budget or access hold)", n: 1, oldest_min: 300 },
      { item: "idle: candidate over 24 h old", n: 1, oldest_min: 1800 },
      { item: "idle: candidate in a private world", n: 1, oldest_min: 30 },
    ]);
    expect(await run("held-chapters")).toEqual([{ n: 1, idle_held: 1, oldest_min: 300 }]);
    expect(await run("check-unavailable")).toEqual([{ n: 1 }]);
  });

  it("counts overdue text, unpriced calls, reconciled spend and rejected snapshot shapes", async () => {
    expect(await run("privacy-cleanup")).toEqual([
      { item: "model_call text", due_rows: 3, overdue_rows: 3, oldest_days: 100, cost_rows_text_removed: 1 },
      { item: "reading milestone", due_rows: 1, overdue_rows: 1, oldest_days: 100, cost_rows_text_removed: null },
    ]);
    expect(await run("unpriced-calls")).toEqual([{ unpriced_24h: 2, unpriced_this_month: 2, unpriced_all_time: 2 }]);
    expect(await run("spend-reconciliation")).toEqual([{ all_known_usd: 0.05, all_unpriced: 2, site_counted_usd: 0.25, site_held_usd: 0.3 }]);
    expect(await run("snapshot-shape")).toEqual([{ n: 5, unsupported_format: 1, invalid_shape: 2 }]);
  });

  it("prints counts and fixed labels only, never an identifier", async () => {
    const outputs = await Promise.all([...queries.keys()].map(run));
    for (const row of outputs.flat()) {
      for (const key of Object.keys(row)) expect(ALLOWED).toContain(key);
    }
    expect(JSON.stringify(outputs)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});
