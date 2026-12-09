import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PUBLISHED } from "@/lib/published-looks";
import { carryOn, estimateBuild, estimateForWork, ingestUpload, jobProgress, resumeIfIdle, runJob, startBuild, stopHere, tryAgain } from "@/src/builder/job";
import { createWorldFor, STAGE_DEFS, type StageContext, type StageDef, type StageResult } from "@/src/builder/job/stages";
import type { StageName } from "@/src/builder/job/names";
import type { Db } from "@/src/db";
import { callStructured, type PromptModule } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { looksFor } from "@/src/viewer/look";
import { createTestDb } from "./test-db";

// The provider is never reached: generateText answers with a usage that costs what the test says.
vi.mock("ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("ai")>()), generateText: vi.fn() }));
const { generateText } = await import("ai");

const CALL_USD = 0.3;
const answer = () => ({
  text: '{"ok":true}',
  finishReason: "stop",
  output: { ok: true },
  usage: {
    inputTokens: 100,
    inputTokenDetails: { noCacheTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: 599_980,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  },
});

const choice: ModelChoice = { provider: "openai", model: "gpt-6-luna", reasoningEffort: null, languageModel: {} as ModelChoice["languageModel"] };
const prompt: PromptModule<{ n: number }, { ok: boolean }> = {
  id: "test.call",
  version: 1,
  system: "Answer.",
  schemaName: "answer",
  schema: z.object({ ok: z.boolean() }),
  render: (input) => `Question ${input.n}`,
};
/** One model call that belongs to no run of its own, as a stage might make. */
const ask = (db: Db, n: number) => callStructured({ db, stage: "survey", tier: "strong", choice, noRetry: true }, prompt, { n });

const para = (n: number) => `Paragraph ${n} of the story has enough words in it to count as a paragraph, with a comma, and an end.`;

let db: Db;
let drop: () => Promise<void>;
let books = 0;

/** A book brought in and a job queued for it. */
async function newJob(capUsd?: number) {
  books += 1;
  const md = `# Book ${books}\n\n## One\n\n${para(1)}\n\n${para(2)}\n\n## Two\n\n${para(3)}\n\n## Three\n\n${para(4)}\n`;
  const upload = await ingestUpload(db, { file: { name: "b.md", content: md }, title: `Book ${books}`, author: null, rights: "wrote_it" });
  if (!upload.ok) throw new Error(upload.message);
  const job = await startBuild(db, { workId: upload.work.id, capUsd, rights: "wrote_it" });
  return { job, workId: upload.work.id };
}

/** The builder's own stages and their needs, each replaced by a stub that notes it ran. */
function stubs(log: string[], runs: Partial<Record<StageName, (ctx: StageContext) => Promise<StageResult | void>>> = {}): StageDef[] {
  return STAGE_DEFS.map((d) => ({
    name: d.name,
    needs: d.needs,
    retryUnread: d.retryUnread,
    run: async (ctx) => {
      log.push(d.name);
      return (await runs[d.name]?.(ctx)) ?? { unread: [] };
    },
  }));
}

const row = (id: string) => db.selectFrom("build_job").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});
beforeEach(() => {
  vi.mocked(generateText).mockReset();
  vi.mocked(generateText).mockImplementation((async () => answer()) as unknown as typeof generateText);
});

describe("the estimate", () => {
  it("comes to about a dollar and half an hour for the calibration book, and scales with length", () => {
    const book = estimateBuild(121_571);
    expect(book.usd).toBeGreaterThan(0.95);
    expect(book.usd).toBeLessThan(1.1);
    expect(book.minutes).toBeGreaterThanOrEqual(28);
    expect(book.minutes).toBeLessThanOrEqual(32);
    expect(book.stages).toHaveLength(8);
    expect(book.stages.reduce((n, s) => n + s.usd, 0)).toBeCloseTo(book.usd, 1);
    const story = estimateBuild(8_000);
    expect(story.usd).toBeLessThan(0.15);
    expect(estimateBuild(240_000).usd).toBeGreaterThan(book.usd * 1.8);
  });
});

describe("startBuild", () => {
  it("makes one job for a book however often it is asked, and refuses an answer that is not the book's", async () => {
    const { job, workId } = await newJob(1.5);
    expect(job).toMatchObject({ status: "queued", capUsd: 1.5, rightsAnswer: "wrote_it", worldId: null });
    expect((await startBuild(db, { workId, rights: "wrote_it" })).id).toBe(job.id);
    await expect(startBuild(db, { workId, rights: "public_domain_us" })).rejects.toThrow(/rights answer/);
    await expect(startBuild(db, { workId, capUsd: 0, rights: "wrote_it" })).rejects.toThrow(/limit/);
    expect((await estimateForWork(db, workId)).words).toBeGreaterThan(0);
  });
});

describe("runJob", () => {
  it("makes the world and runs the stages in order", async () => {
    const { job, workId } = await newJob();
    const log: string[] = [];
    await runJob(db, job.id, { stages: stubs(log) });
    expect(log).toEqual(["survey", "profile", "relationships", "frame", "facts", "chronology", "derive", "looks"]);
    const done = await row(job.id);
    expect(done).toMatchObject({ status: "done", error: null, lease_until: null });
    expect(done.finished_at).not.toBeNull();
    const source = await db.selectFrom("world_source").select("work_id").where("world_id", "=", done.world_id!).executeTakeFirst();
    expect(source?.work_id).toBe(workId);
    const view = await jobProgress(db, job.id);
    expect(view?.stages.map((s) => s.view)).toEqual(Array(8).fill("done"));
  });

  it("carries on from what a lost runner left, without running a finished stage again", async () => {
    const { job } = await newJob();
    const lostAt = { state: "running", attempts: 0, seconds: 0, unread: [], startedAt: new Date().toISOString() };
    const survey = { state: "done", attempts: 1, seconds: 3, unread: [] };
    await db
      .updateTable("build_job")
      .set({ status: "running", stage: "profile", lease_until: sql<Date>`now() - interval '1 minute'`, progress: JSON.stringify({ survey, profile: lostAt }) })
      .where("id", "=", job.id)
      .execute();
    const log: string[] = [];
    expect(await jobProgress(db, job.id)).toMatchObject({ held: false, status: "running" });
    await runJob(db, job.id, { stages: stubs(log) });
    expect(log).toEqual(["profile", "relationships", "frame", "facts", "chronology", "derive", "looks"]);
    expect(await row(job.id)).toMatchObject({ status: "done" });
  });

  it("leaves a job another runner holds alone, and resumeIfIdle only starts one nobody holds", async () => {
    const { job } = await newJob();
    await db.updateTable("build_job").set({ status: "running", lease_until: sql<Date>`now() + interval '1 minute'` }).where("id", "=", job.id).execute();
    const log: string[] = [];
    await runJob(db, job.id, { stages: stubs(log) });
    expect(log).toEqual([]);
    expect(await resumeIfIdle(db, job.id)).toBe(false);
  });

  it("tries a stage that failed once more at the end, after the stages that did not need it", async () => {
    const { job } = await newJob();
    const log: string[] = [];
    let tries = 0;
    await runJob(db, job.id, {
      stages: stubs(log, {
        frame: async () => {
          tries += 1;
          if (tries === 1) throw new Error("boom");
        },
      }),
    });
    expect(log).toEqual(["survey", "profile", "relationships", "frame", "looks", "frame", "facts", "chronology", "derive"]);
    const done = await row(job.id);
    expect(done.status).toBe("done");
    expect((done.progress as Record<string, { attempts: number }>).frame.attempts).toBe(2);
  });

  it("says which stage failed, in plain words, when its second try fails too, and keeps the rest", async () => {
    const { job } = await newJob();
    const log: string[] = [];
    await runJob(db, job.id, {
      stages: stubs(log, {
        frame: async () => {
          throw new Error("boom");
        },
      }),
    });
    expect(log.filter((s) => s === "frame")).toHaveLength(2);
    expect(log).not.toContain("facts");
    const failed = await row(job.id);
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("We couldn't finish learning how this book's world works after two tries. Everything read so far is kept.");
    expect((failed.progress as Record<string, { state: string }>).looks.state).toBe("done");
    const view = await jobProgress(db, job.id);
    expect(view?.stages.find((s) => s.stage === "frame")?.view).toBe("trouble");

    expect(await tryAgain(db, job.id)).toMatchObject({ status: "queued" });
    await runJob(db, job.id, { stages: stubs(log) });
    expect(await row(job.id)).toMatchObject({ status: "done", error: null });
  });

  it("finishes with a sentence naming what stayed unread after two tries", async () => {
    const { job } = await newJob();
    await runJob(db, job.id, { stages: stubs([], { facts: async () => ({ unread: ["chapter XIV"] }) }) });
    const done = await row(job.id);
    expect(done.status).toBe("done");
    expect(done.error).toBe("We couldn't read chapter XIV after two tries. Everything else is read.");
    expect((await jobProgress(db, job.id))?.stages.find((s) => s.stage === "facts")).toMatchObject({ view: "trouble", unread: ["chapter XIV"] });
  });
});

describe("the cap", () => {
  it("refuses a call that would pass it, pauses the job, and goes on when it is raised", async () => {
    const { job } = await newJob(1);
    let made = 0;
    const log: string[] = [];
    const stages = stubs(log, {
      survey: async (ctx) => {
        for (; made < 6; made++) await ask(ctx.db, made);
      },
    });
    await runJob(db, job.id, { stages });
    expect(made).toBe(4);
    expect(vi.mocked(generateText)).toHaveBeenCalledTimes(4);
    const paused = await row(job.id);
    expect(paused).toMatchObject({ status: "paused", lease_until: null, cap_usd: "1.00" });
    expect(paused.error).toMatch(/^We've reached the \$1\.00 you set for this book with 8 of 8 steps left\./);
    expect(log).toEqual(["survey"]);

    const view = await jobProgress(db, job.id);
    expect(view?.spentUsd).toBeCloseTo(4 * CALL_USD, 4);
    expect(view?.stages[0]).toMatchObject({ view: "now", state: "to_come" });

    expect(await carryOn(db, job.id, 2)).toMatchObject({ status: "queued", capUsd: 3, error: null });
    await runJob(db, job.id, { stages });
    expect(await row(job.id)).toMatchObject({ status: "done" });
    expect(made).toBe(6);
    expect((await jobProgress(db, job.id))?.spentUsd).toBeCloseTo(6 * CALL_USD, 4);
  });

  it("attributes every call of the build to the world, even one a stage made with no run", async () => {
    const { job } = await newJob(5);
    await runJob(db, job.id, { stages: stubs([], { survey: (ctx) => ask(ctx.db, 1).then(() => undefined) }) });
    const { world_id } = await row(job.id);
    const unattributed = await db.selectFrom("model_call").select("id").where("run_id", "is", null).execute();
    const owned = await db.selectFrom("model_call").innerJoin("builder_run", "builder_run.id", "model_call.run_id").select("model_call.id").where("builder_run.world_id", "=", world_id!).execute();
    expect(unattributed).toEqual([]);
    expect(owned).toHaveLength(1);
  });

  it("ends a job the author stopped, keeping it stopped, before its next call", async () => {
    const { job } = await newJob(5);
    const log: string[] = [];
    await runJob(db, job.id, {
      stages: stubs(log, {
        survey: async (ctx) => {
          await ask(ctx.db, 1);
          await stopHere(db, job.id);
          await ask(ctx.db, 2);
        },
      }),
    });
    expect(log).toEqual(["survey"]);
    expect(vi.mocked(generateText)).toHaveBeenCalledTimes(1);
    expect(await row(job.id)).toMatchObject({ status: "stopped", lease_until: null });
    expect(await carryOn(db, job.id, 0)).toMatchObject({ status: "queued" });
  });
});

describe("progress", () => {
  it("counts the chapters a stage has read and the people found so far", async () => {
    const { job } = await newJob();
    await runJob(db, job.id, { stages: stubs([]) });
    const { world_id } = await row(job.id);
    const columns = await db.selectFrom("division").select("address").where("level", "=", 1).orderBy("position").execute();
    const runId = randomUUID();
    await db.insertInto("builder_run").values({ id: runId, world_id: world_id!, stage: "relationships", params: "{}" }).execute();
    await db.insertInto("proposal").values({ id: randomUUID(), run_id: runId, world_id: world_id!, stage: "relationships", unit: `${columns[0].address}#1`, payload: "{}", status: "accepted" }).execute();
    const ada = randomUUID();
    await db.insertInto("entity").values({ id: ada, world_id: world_id!, kind: "character", name: "Ada", description: "A clerk.", mention_count: 7, status: "active" }).execute();
    await db
      .updateTable("build_job")
      .set({ status: "running", progress: JSON.stringify({ relationships: { state: "running", attempts: 0, seconds: 0, unread: [] } }) })
      .where("id", "=", job.id)
      .execute();
    const view = await jobProgress(db, job.id);
    expect(view?.stages.find((s) => s.stage === "relationships")).toMatchObject({ view: "now", progress: { done: 1, total: 3, unit: "chapters" } });
    expect(view?.found.people).toEqual([{ id: ada, name: "Ada", mentions: 7, description: "A clerk." }]);
    expect(view?.found.counts).toMatchObject({ character: 1, place: 0 });
  });

  it("offers the looks a world's build kept, and none of a catalogue world's published ones", async () => {
    const { job } = await newJob();
    await runJob(db, job.id, { stages: stubs([]) });
    const { world_id } = await row(job.id);
    const drafts = { world: world_id, builderWorldId: world_id, runId: "r", drafted: "2026-12-09T00:00:00Z", steer: null, costUsd: 0, candidates: [{ look: PUBLISHED.austen, rationale: "Fits.", repaired: false }], dropped: [] };
    await db.updateTable("build_job").set({ report: JSON.stringify({ looks: drafts }) }).where("id", "=", job.id).execute();
    const { choices } = await looksFor(db, world_id!);
    expect(choices.map((c) => c.source)).toEqual([`draft: ${PUBLISHED.austen.name}`]);
  });
});

describe("a real stage, resumed", () => {
  it("pays for each chapter once, names the one it could not read, and reads only that one again", async () => {
    vi.stubEnv("OPENAI_API_KEY", "key-for-a-model-that-is-never-called");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    try {
      const { job, workId } = await newJob(5);
      const ctx: StageContext = { db, worldId: await createWorldFor(db, workId), jobId: job.id, log: () => {}, keep: async () => {} };
      const relationships = STAGE_DEFS.find((d) => d.name === "relationships")!;
      let providerDown = true;
      vi.mocked(generateText).mockImplementation((async (options: { prompt: string }) => {
        if (providerDown && options.prompt.includes("Paragraph 3 of")) throw new Error("provider down");
        return { ...answer(), text: '{"interactions":[]}', output: { notes: "", interactions: [] } };
      }) as unknown as typeof generateText);

      expect(await relationships.run(ctx)).toEqual({ unread: ['"Two"'] });
      const paid = vi.mocked(generateText).mock.calls.length;
      expect(paid).toBe(4);

      providerDown = false;
      expect(await relationships.run(ctx)).toEqual({ unread: [] });
      expect(vi.mocked(generateText).mock.calls.length).toBe(paid + 1);
      expect(await relationships.run(ctx)).toEqual({ unread: [] });
      expect(vi.mocked(generateText).mock.calls.length).toBe(paid + 1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
