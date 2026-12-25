import { randomUUID } from "node:crypto";
import { tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { type Insertable, type KyselyPlugin, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { AgentRun } from "@/src/agents";
import { ingestUpload, runJob, startBuild } from "@/src/builder/job";
import { createWorldFor, STAGE_DEFS } from "@/src/builder/job/stages";
import type { Db } from "@/src/db";
import type { AuthorStory, StoryPlanPool } from "@/src/db/types";
import type { ModelChoice } from "@/src/llm/providers";
import { AUTHOR_ATTEMPTS } from "@/src/story/author-story";
import { ASK_PREFIX } from "@/src/story/pool";
import { createStory } from "@/src/story/store";
import { later } from "@/src/work";
import { runAgentChunked, type ChunkedResult, type ChunkLimits } from "@/src/work/chunk";
import { countLapsedRun, RECONCILE_LIMIT, reconcileWork } from "@/src/work/reconcile";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { confirmFixtureBook } from "./rights-fixture";
import { createTestDb } from "./test-db";
import { COST, LIMITS } from "@/src/story/service";

/** The Cloudflare queue the request path sends to, when the test sets one; `after` runs its work at once, as the request would. */
const cloud = vi.hoisted(() => ({ WORK: undefined as undefined | { send(body: unknown): Promise<void> } }));
vi.mock("@/src/cloudflare/env", async (original) => ({ ...(await original<typeof import("@/src/cloudflare/env")>()), cloudflareEnv: () => (cloud.WORK ? { WORK: cloud.WORK } : null) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (run: () => unknown) => void run() }));

let db: Db;
let drop: () => Promise<void>;
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});

type Content = { type: "tool-call"; toolCallId: string; toolName: string; input: string } | { type: "text"; text: string };
const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const reply = (content: Content[], unified: "tool-calls" | "stop" = "tool-calls") => ({ content, finishReason: { unified, raw: undefined }, usage, warnings: [] });
const lookupCall = (n: number): Content => ({ type: "tool-call", toolCallId: `c${n}`, toolName: "lookup", input: JSON.stringify({ q: `s${n}` }) });
const final = reply([{ type: "text", text: JSON.stringify({ verdict: "done" }) }], "stop");

/** Looks at how many tool results the request holds, so the answer to a step is the same however many deliveries it took to get there. */
const byProgress = (toolSteps: number, between?: (sent: number) => void) => {
  let sent = 0;
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      between?.(++sent);
      const done = options.prompt.filter((m) => m.role === "tool").length;
      return done < toolSteps ? reply([lookupCall(done + 1)]) : final;
    },
  });
};

const lookup = tool({ description: "Look a thing up.", inputSchema: z.object({ q: z.string() }), execute: async ({ q }) => `found ${q}` });
const choiceOf = (languageModel: MockLanguageModelV4): ModelChoice => ({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel });
const answer = z.object({ verdict: z.string() });

/** A piece of queued work that runs one agent: the message names it and says which piece of it this is. */
interface Item {
  id: string;
  chunk: number;
}

/** The queue consumer in cloudflare/worker.ts: each message goes to the handler once, and one that throws is delivered again (max_retries 1). */
function queue(handle: (item: Item, delivery: number) => Promise<void>) {
  const messages: { body: Item; retries: number }[] = [];
  const deliveries: Item[] = [];
  const send = async (body: Item) => void messages.push({ body, retries: 0 });
  async function drain() {
    for (let message = messages.shift(); message; message = messages.shift()) {
      deliveries.push(message.body);
      try {
        await handle(message.body, deliveries.length);
      } catch {
        if (message.retries++ < 1) messages.unshift(message);
      }
    }
  }
  return { send, drain, deliveries };
}

const agent = (stage: string, item: Item, model: MockLanguageModelV4, extra: Partial<AgentRun<{ verdict: string }>> = {}): AgentRun<{ verdict: string }> => ({
  db,
  role: "small",
  effort: "low",
  prompt: "Decide.",
  instructions: "You decide.",
  tools: { lookup },
  output: answer,
  maxSteps: 6,
  stage,
  unit: item.id,
  resumeKey: "attempt-1",
  choice: choiceOf(model),
  ...extra,
});
const rowsFor = (stage: string) => db.selectFrom("model_call").selectAll().where("stage", "=", stage).orderBy("created_at").execute();
const checkpoints = async (stage: string) => (await rowsFor(stage)).filter((r) => (r.settings as { checkpoint?: boolean }).checkpoint);

describe("a queued agent run that is cut off", () => {
  it("is delivered again and resumes: no model call for a step that was finished", async () => {
    const stage = "agent-queue-crash";
    const first = new AbortController();
    // The consumer is killed while the third step is being sent: the first two have finished and run their tools.
    const killed = byProgress(3, (sent) => sent === 3 && first.abort());
    const resumed = byProgress(3);
    const results: ChunkedResult<{ verdict: string }>[] = [];
    const q = queue(async (item, delivery) => {
      const result = await runAgentChunked(agent(stage, item, delivery === 1 ? killed : resumed, { reuse: true, signal: delivery === 1 ? first.signal : undefined }), {
        chunk: item.chunk,
        requeue: (n) => q.send({ ...item, chunk: n }),
        limits: false,
      });
      results.push(result);
      if (result.outcome === "aborted") throw new Error("the consumer was cut off");
    });
    await q.send({ id: randomUUID(), chunk: 0 });
    await q.drain();

    // The same message came twice.
    expect(q.deliveries).toHaveLength(2);
    expect(q.deliveries[1]).toEqual(q.deliveries[0]);
    expect(results[0]).toMatchObject({ ok: false, outcome: "aborted", paused: false });
    expect(results[1]).toMatchObject({ ok: true, outcome: "submitted", steps: 4, replayed: 3, paused: false });
    // The killed delivery sent three steps (it was cut off in the third); the second sent only the one left. The two steps
    // that had finished were replayed, not sent again.
    expect(killed.doGenerateCalls).toHaveLength(3);
    expect(resumed.doGenerateCalls).toHaveLength(1);
    const prompt = JSON.stringify(resumed.doGenerateCalls[0].prompt);
    expect(prompt).toContain("found s1");
    expect(prompt).toContain("found s3");
    expect(results[1].costUsd).toBeGreaterThan(0);
    // One checkpoint per finished step, none twice.
    const done = await checkpoints(stage);
    expect(done).toHaveLength(4);
    expect(new Set(done.map((r) => r.request_sha256)).size).toBe(4);
  });
});

describe("a long agent run passed from message to message (A7 fallback)", () => {
  const limits: ChunkLimits = { steps: 2, seconds: 60 };

  it("runs a few steps a message, queues itself, and each message resumes from the cache without paying again", async () => {
    const stage = "agent-queue-chunks";
    const model = byProgress(4);
    const results: ChunkedResult<{ verdict: string }>[] = [];
    const q = queue(async (item) => {
      results.push(await runAgentChunked(agent(stage, item, model), { chunk: item.chunk, limits, requeue: (n) => q.send({ ...item, chunk: n }) }));
    });
    await q.send({ id: randomUUID(), chunk: 0 });
    await q.drain();

    expect(q.deliveries.map((d) => d.chunk)).toEqual([0, 1, 2]);
    expect(results.map((r) => [r.paused, r.outcome, r.steps, r.replayed])).toEqual([
      [true, "capped", 2, 0],
      [true, "capped", 4, 2],
      [false, "submitted", 5, 4],
    ]);
    expect(results[2]).toMatchObject({ ok: true, output: { verdict: "done" } });
    // Five steps in all, each sent once, over three messages.
    expect(model.doGenerateCalls).toHaveLength(5);
    expect(await rowsFor(stage)).toHaveLength(5);
  });

  it("ends on the run's own step cap instead of passing it on again, and does nothing special when chunking is off", async () => {
    const results: ChunkedResult<{ verdict: string }>[] = [];
    const capped = queue(async (item) => {
      results.push(await runAgentChunked(agent("agent-queue-cap", item, byProgress(10), { maxSteps: 3 }), { chunk: item.chunk, limits, requeue: (n) => capped.send({ ...item, chunk: n }) }));
    });
    await capped.send({ id: randomUUID(), chunk: 0 });
    await capped.drain();
    // Two steps a message: the first stops at its limit, the second at the run's own cap of three, which is the end.
    expect(results.map((r) => [r.paused, r.outcome, r.steps])).toEqual([
      [true, "capped", 2],
      [false, "capped", 3],
    ]);

    const model = byProgress(2);
    const requeue = async () => void expect.unreachable("a run that is not chunked is not passed on");
    const plain = await runAgentChunked(agent("agent-queue-off", { id: randomUUID(), chunk: 0 }, model, { maxSteps: 2 }), { chunk: 0, requeue });
    expect(plain).toMatchObject({ outcome: "capped", paused: false, steps: 2 });
  });

  it("passes a run on when a step runs past the message's time, and the next message sends that step again, and no other", async () => {
    const stage = "agent-queue-time";
    // The message's clock is ours: its time is up when the model is asked for the second step, whatever the machine's speed.
    let timeUp = () => {};
    const deadline = () => {
      const clock = new AbortController();
      timeUp = () => clock.abort();
      return clock.signal;
    };
    let slow = true;
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        const done = options.prompt.filter((m) => m.role === "tool").length;
        if (done === 1 && slow) {
          const cutOff = new Promise<never>((_, reject) => options.abortSignal?.addEventListener("abort", () => reject(options.abortSignal!.reason)));
          timeUp();
          return cutOff;
        }
        return done < 2 ? reply([lookupCall(done + 1)]) : final;
      },
    });
    const results: ChunkedResult<{ verdict: string }>[] = [];
    const q = queue(async (item) => {
      results.push(await runAgentChunked(agent(stage, item, model), { chunk: item.chunk, limits: { steps: 100, seconds: 60 }, deadline, requeue: async (n) => (slow = false, q.send({ ...item, chunk: n })) }));
    });
    await q.send({ id: randomUUID(), chunk: 0 });
    await q.drain();

    expect(results.map((r) => [r.paused, r.outcome])).toEqual([
      [true, "aborted"],
      [false, "submitted"],
    ]);
    // Step 1 sent once; step 2 sent and cut off; step 2 sent again; the answer.
    expect(model.doGenerateCalls).toHaveLength(4);
    expect(results[1].replayed).toBe(1);
  });

  it("is delivered again when the next message could not be queued, and still pays for no step twice", async () => {
    const stage = "agent-queue-requeue";
    const model = byProgress(2);
    let failures = 1;
    const q = queue(async (item) => {
      await runAgentChunked(agent(stage, item, model), {
        chunk: item.chunk,
        limits,
        requeue: async (n) => {
          if (failures-- > 0) throw new Error("queue unavailable");
          await q.send({ ...item, chunk: n });
        },
      });
    });
    await q.send({ id: randomUUID(), chunk: 0 });
    await q.drain();

    expect(q.deliveries.map((d) => d.chunk)).toEqual([0, 0, 1]);
    expect(model.doGenerateCalls).toHaveLength(3);
  });

  it("holds the run's cap over all its messages, not for each", async () => {
    const stage = "agent-queue-cap-usd";
    // What one step costs, from a run of its own.
    const probe = { id: randomUUID(), chunk: 0 };
    await runAgentChunked(agent("agent-queue-probe", probe, byProgress(0), { maxOutputTokens: 100 }), { chunk: 0, requeue: async () => {}, limits: false });
    const step = Number((await rowsFor("agent-queue-probe"))[0].cost_usd);
    expect(step).toBeGreaterThan(0);

    // A run is admitted to a step while it is under its cap. The cap is two steps and a half: the first message sends two steps (the ceiling of a message) and is paused under
    // the cap; the next message replays them, and finds half a step of the cap left, which it spends on one more step, and so is over the cap. A cap for each message instead of
    // for the run would let it send until its own two and a half steps were spent: five steps in all.
    const maxCostUsd = step * 2.5;
    const model = byProgress(5);
    const results: ChunkedResult<{ verdict: string }>[] = [];
    const q = queue(async (item) => {
      results.push(await runAgentChunked(agent(stage, item, model, { maxOutputTokens: 100, maxCostUsd }), { chunk: item.chunk, limits, requeue: (n) => q.send({ ...item, chunk: n }) }));
    });
    await q.send({ id: randomUUID(), chunk: 0 });
    await q.drain();

    expect(results.map((r) => [r.paused, r.outcome])).toEqual([
      [true, "capped"],
      [false, "out_of_budget"],
    ]);
    expect(model.doGenerateCalls).toHaveLength(3);
  });
});

let books = 0;
/** A book brought in; returns its work's id. */
async function bookWork() {
  books += 1;
  const para = (n: number) => `Paragraph ${n} of the story has enough words in it to count as a paragraph, with a comma, and an end.`;
  const md = `# Book ${books}\n\n## One\n\n${para(1)}\n\n${para(2)}\n\n## Two\n\n${para(3)}\n\n## Three\n\n${para(4)}\n`;
  const upload = await ingestUpload(db, { file: { name: "b.md", content: md }, title: `Book ${books}`, author: null, rights: "wrote_it" });
  if (!upload.ok) throw new Error(upload.message);
  return upload.work.id;
}

/** A book brought in and a build queued for it, made as build-job.test.ts makes one. */
async function newBuild() {
  return startBuild(db, { workId: await bookWork(), rights: "wrote_it" });
}

/** The queue as the scheduled tick sees it: each send is kept, in order. */
const queueDouble = () => {
  const sent: unknown[] = [];
  return { sent, send: async (work: unknown) => void sent.push(work) };
};

describe("work the queue lost, found by the scheduled tick", () => {
  const stateOf = (id: string) => db.selectFrom("build_job").select(["status", "error"]).where("id", "=", id).executeTakeFirstOrThrow();

  it("sends a queued build that nothing sent; a run of it with no browser finishes it, and a later tick does not send it again", async () => {
    const job = await newBuild();
    const first = queueDouble();
    await reconcileWork(db, first);
    expect(first.sent).toContainEqual({ kind: "build", jobId: job.id });

    await runJob(db, job.id, { stages: STAGE_DEFS.map((d) => ({ ...d, run: async () => ({ unread: [] }) })) });
    expect((await stateOf(job.id)).status).toBe("done");
    const later = queueDouble();
    await reconcileWork(db, later);
    expect(later.sent).not.toContainEqual({ kind: "build", jobId: job.id });
  });

  it("two ticks send the build twice, and its two deliveries run its stages once", async () => {
    const job = await newBuild();
    const q = queueDouble();
    await reconcileWork(db, q);
    await reconcileWork(db, q);
    expect(q.sent.filter((w) => JSON.stringify(w) === JSON.stringify({ kind: "build", jobId: job.id }))).toHaveLength(2);

    let runs = 0;
    const counted = STAGE_DEFS.map((d) => ({
      ...d,
      run: async () => {
        runs += 1;
        return { unread: [] };
      },
    }));
    await runJob(db, job.id, { stages: counted });
    await runJob(db, job.id, { stages: counted });
    expect(runs).toBe(STAGE_DEFS.length);
    expect((await stateOf(job.id)).status).toBe("done");
  });

  it("a run that dies with its lease lapsed is counted, and the third count fails the build for good: the tick sends nothing more", async () => {
    const job = await newBuild();
    await db
      .updateTable("build_job")
      .set({ status: "running", lease_until: sql`now() - interval '1 minute'`, report: sql`'{"consecutiveErrors": 2}'::jsonb` })
      .where("id", "=", job.id)
      .execute();
    const q = queueDouble();
    await reconcileWork(db, q);
    expect(q.sent).not.toContainEqual({ kind: "build", jobId: job.id });
    expect(await stateOf(job.id)).toMatchObject({ status: "failed", error: expect.stringContaining("problem on our side") });
  });

  /** A build with its world and a survey run in it, as a first run leaves it. */
  async function runningBuild() {
    const job = await newBuild();
    const { work_id: workId } = await db.selectFrom("build_job").select("work_id").where("id", "=", job.id).executeTakeFirstOrThrow();
    const worldId = await createWorldFor(db, workId, async () => undefined);
    await db.updateTable("build_job").set({ world_id: worldId }).where("id", "=", job.id).execute();
    const runId = randomUUID();
    await db.insertInto("builder_run").values({ id: runId, world_id: worldId, stage: "survey", params: "{}" }).execute();
    return { jobId: job.id, runId };
  }
  const payUnit = (runId: string, unit: string) =>
    db
      .insertInto("model_call")
      .values({ id: randomUUID(), run_id: runId, stage: "survey", unit, prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1000, attempt: 1, fallback_used: false, cost_usd: "0.010000", key_owner: null, reader_id: null })
      .execute();
  /** A run that was cut off: its lease ran out, and the tick counts it. */
  async function cutOff(jobId: string) {
    await db.updateTable("build_job").set({ status: "running", lease_until: sql`now() - interval '1 minute'` }).where("id", "=", jobId).execute();
    return countLapsedRun(db, jobId);
  }

  it("a build cut off four times, each after paying for a unit no earlier run had paid for, is not failed", async () => {
    const { jobId, runId } = await runningBuild();
    for (let i = 1; i <= 4; i++) {
      await payUnit(runId, `part ${i}#1`);
      expect(await cutOff(jobId)).toBe(false);
    }
    expect(await stateOf(jobId)).toMatchObject({ status: "running" });
  });

  it("a build whose runs keep paying for the same unit is failed at the third cut-off that adds no unit", async () => {
    const { jobId, runId } = await runningBuild();
    const failed: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      await payUnit(runId, "part 1#1");
      failed.push(await cutOff(jobId));
    }
    expect(failed).toEqual([false, false, false, true]);
    expect(await stateOf(jobId)).toMatchObject({ status: "failed" });
  });

  it("a build that cannot run does not hold back a newer one that can, however many older ones there are", async () => {
    // A reader who is not an author: their builds are refused, so each older one is queued and never runnable.
    const reader = randomUUID();
    await db.insertInto("auth_user").values({ id: reader, name: "Reader", email: `${reader}@example.test`, email_verified: true }).execute();
    for (let i = 0; i < RECONCILE_LIMIT; i++) {
      const older = await newBuild();
      await db
        .updateTable("build_job")
        .set({ reader_id: reader, created_at: new Date(Date.now() - (RECONCILE_LIMIT - i + 1) * 60_000) })
        .where("id", "=", older.id)
        .execute();
    }
    const newer = await newBuild();
    const tick = queueDouble();
    await reconcileWork(db, tick);
    expect(tick.sent).toContainEqual({ kind: "build", jobId: newer.id });
  });

  it("a lapsed build that a duplicate delivery takes between the count and the failing is not failed", async () => {
    const job = await newBuild();
    await db
      .updateTable("build_job")
      .set({ status: "running", lease_until: sql`now() - interval '1 minute'`, report: sql`'{"consecutiveErrors": 2}'::jsonb` })
      .where("id", "=", job.id)
      .execute();
    // The duplicate takes the job right after the count, before the failing update.
    let counted = false;
    const duplicate: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      transformResult: async ({ result }) => {
        if (!counted && result.rows.some((row) => "errors" in row)) {
          counted = true;
          await db.updateTable("build_job").set({ lease_until: sql`clock_timestamp() + interval '1 hour'` }).where("id", "=", job.id).execute();
        }
        return result;
      },
    };
    expect(await countLapsedRun(db.withPlugin(duplicate), job.id)).toBe(false);
    expect(await stateOf(job.id)).toMatchObject({ status: "running" });
    const { lease_until: lease } = await db.selectFrom("build_job").select("lease_until").where("id", "=", job.id).executeTakeFirstOrThrow();
    expect(lease).not.toBeNull();
  });
});

describe("recovery predicates, proved on seeded rows", () => {
  const HOUR = 3_600_000;

  const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
  let book = "";
  beforeAll(async () => {
    (globalThis as { storyDb?: Db }).storyDb = db;
    book = await bookWork();
    await confirmFixtureBook(db, book);
  });
  afterAll(() => {
    delete (globalThis as { storyDb?: Db }).storyDb;
  });

  /** A world, ready (a book, a look, a rating, marked ready) or not; setRating and markReady need the book, or the projection fails on an empty world. */
  const worldOf = async (visibility: "public" | "private", ready = false) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name: `Recovery ${id.slice(0, 8)}`, visibility }).execute();
    if (ready) {
      await db.insertInto("world_source").values({ world_id: id, work_id: book, publication_order: 1, in_world_order: 1 }).execute();
      await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], "test");
      await setRating(db, id, "teens", "test");
      await markReady(db, id, "test");
    }
    return id;
  };
  const storyIn = (worldId: string) => createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
  /** A story whose log is dated 25 hours back: a copy of a real story's row and its first operation. */
  const oldStoryIn = async (worldId: string) => {
    const storyId = await storyIn(worldId);
    const story = await db.selectFrom("story").selectAll().where("id", "=", storyId).executeTakeFirstOrThrow();
    const op = await db.selectFrom("story_operation").selectAll().where("story_id", "=", storyId).executeTakeFirstOrThrow();
    const oldId = randomUUID();
    await db.insertInto("story").values({ ...story, id: oldId }).execute();
    await db.insertInto("story_operation").values({ ...op, id: randomUUID(), story_id: oldId, created_at: new Date(Date.now() - 25 * HOUR) }).execute();
    return oldId;
  };
  /** A requested title still waiting to be planned; returns its ask key. */
  const askIn = async (worldId: string, extra: Partial<Insertable<StoryPlanPool>> = {}) => {
    const askKey = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ ask: "planning" }), begin_key: `${ASK_PREFIX}${askKey}`, ...extra }).execute();
    return askKey;
  };
  const authorUser = async () => {
    const id = randomUUID();
    await db.insertInto("auth_user").values({ id, name: "Author", email: `${id}@example.test`, role: "author", site_keys: true }).execute();
    return id;
  };
  /** A candidate that no run holds and that was last touched ten minutes ago, so it is stalled unless the extras say otherwise. */
  const candidateIn = async (worldId: string, authorId: string, extra: Partial<Insertable<AuthorStory>> = {}) => {
    const id = randomUUID();
    await db
      .insertInto("author_story")
      .values({ id, world_id: worldId, author_id: authorId, premise: "A premise", genre: "mystery", request_key: randomUUID(), world_seq: 0, state: "planning", updated_at: new Date(Date.now() - 10 * 60_000), ...extra })
      .execute();
    return id;
  };
  const candidateState = (id: string) => db.selectFrom("author_story").select("state").where("id", "=", id).executeTakeFirstOrThrow();
  /** A build a runner left running, its lease lapsed or none at all. */
  const lapsedBuild = async (lease: "lapsed" | "none") => {
    const job = await newBuild();
    await db
      .updateTable("build_job")
      .set({ status: "running", lease_until: lease === "lapsed" ? sql<Date>`now() - interval '1 minute'` : null })
      .where("id", "=", job.id)
      .execute();
    return job.id;
  };
  const errorsOf = async (jobId: string) => (await db.selectFrom("build_job").select(sql<number | null>`(report ->> 'consecutiveErrors')::int`.as("errors")).where("id", "=", jobId).executeTakeFirstOrThrow()).errors;
  /** Holds `usd` of the site's budget until it is deleted. */
  const holdBudget = async (usd: number) =>
    (await db.insertInto("spend_reservation").values({ id: randomUUID(), usd, expires_at: new Date(Date.now() + HOUR), site: null, reader_id: null }).returning("id").executeTakeFirstOrThrow()).id;

  it("(1) a write the queue lost is sent again, though the request's own repeat is held back by the 60-second dedupe", async () => {
    const storyId = await storyIn(await worldOf("public"));
    const lost = queueDouble();
    cloud.WORK = lost;
    try {
      later({ kind: "write", storyId });
      later({ kind: "write", storyId });
    } finally {
      cloud.WORK = undefined;
    }
    expect(lost.sent).toEqual([{ kind: "write", storyId }]);

    const tick = queueDouble();
    await reconcileWork(db, tick);
    expect(tick.sent).toContainEqual({ kind: "write", storyId });
  });

  it("(2) a waiting requested title is sent again, and not once it has failed", async () => {
    const worldId = await worldOf("public");
    const waiting = await askIn(worldId);
    const failed = await askIn(worldId, { ask_failed_at: new Date() });
    const tick = queueDouble();
    await reconcileWork(db, tick);
    expect(tick.sent).toContainEqual({ kind: "ask", askKey: waiting });
    expect(tick.sent).not.toContainEqual({ kind: "ask", askKey: failed });
  });

  it("(3) a stalled author candidate is sent; a spent one is failed, even in a world that is no longer ready", async () => {
    const author = await authorUser();
    const ready = await worldOf("public", true);
    const stalled = await candidateIn(ready, author);
    const spent = await candidateIn(ready, author, { attempts: AUTHOR_ATTEMPTS });
    const spentUnready = await candidateIn(await worldOf("public"), author, { attempts: AUTHOR_ATTEMPTS });
    const tick = queueDouble();
    await reconcileWork(db, tick);
    expect(tick.sent).toContainEqual({ kind: "author", authorStoryId: stalled });
    expect(tick.sent).not.toContainEqual({ kind: "author", authorStoryId: spent });
    expect(await candidateState(spent)).toEqual({ state: "failed" });
    expect(await candidateState(spentUnready)).toEqual({ state: "failed" });
  });

  it("(4) duplicate ticks count a lapsed run once, and do not send a spent candidate again", async () => {
    const lapsed = await lapsedBuild("lapsed");
    const noLease = await lapsedBuild("none");
    const spent = await candidateIn(await worldOf("public", true), await authorUser(), { attempts: AUTHOR_ATTEMPTS });
    await reconcileWork(db, queueDouble());
    const second = queueDouble();
    await reconcileWork(db, second);

    expect(await errorsOf(lapsed)).toBe(1);
    expect(await errorsOf(noLease)).toBe(1);
    expect(second.sent).toContainEqual({ kind: "build", jobId: lapsed });
    expect(await candidateState(spent)).toEqual({ state: "failed" });
    expect(second.sent).not.toContainEqual({ kind: "author", authorStoryId: spent });
  });

  it("holds a candidate's opening back while the budget has room for a chapter but not for one checked before release", async () => {
    const worldId = await worldOf("public", true);
    const candidate = await candidateIn(worldId, await authorUser(), { state: "writing", story_id: await storyIn(worldId) });
    const work = { kind: "author", authorStoryId: candidate };
    const daily = LIMITS.dailyUsd;
    try {
      LIMITS.dailyUsd = COST.first + 0.02;
      const short = queueDouble();
      await reconcileWork(db, short);
      expect(short.sent).not.toContainEqual(work);
      LIMITS.dailyUsd = COST.unwatchedFirst + 0.02;
      const enough = queueDouble();
      await reconcileWork(db, enough);
      expect(enough.sent).toContainEqual(work);
    } finally {
      LIMITS.dailyUsd = daily;
    }
  });

  it("(5) a closed world, a paused budget, and work begun more than 24 hours ago each send nothing", async () => {
    const author = await authorUser();
    const open = await worldOf("public", true);
    const closed = await worldOf("private", true);
    const openStory = await storyIn(open);
    // A retry, which a paused budget holds; a first run is sent whatever the budget says (story-ask.test.ts).
    const openAsk = await askIn(open, { ask_attempts: 1 });
    const openCandidate = await candidateIn(open, author);
    const closedStory = await storyIn(closed);
    const closedAsk = await askIn(closed);
    const closedCandidate = await candidateIn(closed, author);
    const oldStory = await oldStoryIn(open);
    const oldAsk = await askIn(open, { created_at: new Date(Date.now() - 25 * HOUR) });
    const oldCandidate = await candidateIn(open, author, { created_at: new Date(Date.now() - 25 * HOUR) });
    const owed = [
      { kind: "write", storyId: openStory },
      { kind: "ask", askKey: openAsk },
      { kind: "author", authorStoryId: openCandidate },
    ];
    const gated = [
      { kind: "write", storyId: closedStory },
      { kind: "ask", askKey: closedAsk },
      { kind: "author", authorStoryId: closedCandidate },
      { kind: "write", storyId: oldStory },
      { kind: "ask", askKey: oldAsk },
      { kind: "author", authorStoryId: oldCandidate },
    ];

    const tick = queueDouble();
    await reconcileWork(db, tick);
    for (const work of owed) expect(tick.sent).toContainEqual(work);
    for (const work of gated) expect(tick.sent).not.toContainEqual(work);

    const held = await holdBudget(1000);
    const paused = queueDouble();
    try {
      await reconcileWork(db, paused);
    } finally {
      await db.deleteFrom("spend_reservation").where("id", "=", held).execute();
    }
    for (const work of owed) expect(paused.sent).not.toContainEqual(work);
  });
});
