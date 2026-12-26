import { randomBytes, randomUUID } from "node:crypto";
import { Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APICallError } from "ai";
import { z } from "zod";
import { PUBLISHED } from "@/lib/published-looks";
import { setAnchor } from "@/src/builder/anchor/run";
import { draftProfile } from "@/src/builder/profile/run";
import { runSurvey } from "@/src/builder/survey/run";
import { buildIsRunnable, carryOn, estimateBuild, estimateForWork, ingestUpload, jobProgress, resumeIfIdle, runJob, spentOnWorld, startBuild, stopHere, tryAgain } from "@/src/builder/job";
import { createWorldFor, STAGE_DEFS, type StageContext, type StageDef, type StageResult } from "@/src/builder/job/stages";
import type { StageName } from "@/src/builder/job/names";
import { LeaseLost } from "@/src/builder/job/types";
import type { Db } from "@/src/db";
import { BuildBudget, BuildHalt, BUILD_MAX_OUTPUT_TOKENS, withBudget } from "@/src/llm/budget";
import { callStructured, type PromptModule } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { looksFor } from "@/src/viewer/look";
import { saveReaderKey } from "@/src/keys/store";
import { loadOperations } from "@/src/world/log";
import { replay } from "@/src/world/reducer";
import { createTestDb } from "./test-db";
import { bindingAnswer, candidateOf, holmesKit } from "./kit-author-fixture";

// The provider is never reached: generateText answers with a usage that costs what the test says.
vi.mock("ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("ai")>()), generateText: vi.fn() }));
const { generateText } = await import("ai");

/** What a call costs when it uses the whole output ceiling a build call is held to (40,000 tokens) and 100 in. */
const CALL_USD = 0.02001;
const answer = () => ({
  text: '{"ok":true}',
  finishReason: "stop",
  output: { ok: true },
  usage: {
    inputTokens: 100,
    inputTokenDetails: { noCacheTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: 40_000,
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
    expect(book.stages).toHaveLength(9);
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

describe("starting twice", () => {
  it("makes one job when two starts arrive at once", async () => {
    const { job, workId } = await newJob();
    const starts = await Promise.all(Array.from({ length: 8 }, () => startBuild(db, { workId, rights: "wrote_it" })));
    expect(new Set(starts.map((j) => j.id))).toEqual(new Set([job.id]));
    const second = await ingestUpload(db, { file: { name: "c.md", content: `# Other\n\n## One\n\n${para(1)}\n\n## Two\n\n${para(2)}\n` }, title: "Other", author: null, rights: "wrote_it" });
    if (!second.ok) throw new Error(second.message);
    const raced = await Promise.all(Array.from({ length: 8 }, () => startBuild(db, { workId: second.work.id, rights: "wrote_it" })));
    expect(new Set(raced.map((j) => j.id)).size).toBe(1);
    expect(await db.selectFrom("build_job").select("id").where("work_id", "=", second.work.id).execute()).toHaveLength(1);
  });

  it("starting a stopped or failed build goes on with it, keeping what it read", async () => {
    const { job, workId } = await newJob(1);
    await stopHere(db, job.id);
    expect(await startBuild(db, { workId, capUsd: 3, rights: "wrote_it" })).toMatchObject({ id: job.id, status: "queued", capUsd: 3 });

    const log: string[] = [];
    await runJob(db, job.id, {
      stages: stubs(log, {
        frame: async () => {
          throw new Error("boom");
        },
      }),
    });
    expect(await row(job.id)).toMatchObject({ status: "failed" });
    expect(await startBuild(db, { workId, rights: "wrote_it" })).toMatchObject({ id: job.id, status: "queued" });
    const progress = (await row(job.id)).progress as Record<string, { state: string; attempts: number }>;
    expect(progress.frame).toMatchObject({ state: "to_come", attempts: 0 });
    expect(progress.survey.state).toBe("done");
  });
});

describe("one runner at a time", () => {
  it("stops a runner whose lease was taken over, without a write of its own after", async () => {
    const { job } = await newJob();
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    let started: () => void = () => {};
    const running = new Promise<void>((resolve) => (started = resolve));
    const first: string[] = [];
    const second: string[] = [];
    const slow = runJob(db, job.id, {
      stages: stubs(first, {
        survey: async () => {
          started();
          await gate;
        },
      }),
    });
    await running;
    await db.updateTable("build_job").set({ lease_until: sql<Date>`now() - interval '1 minute'` }).where("id", "=", job.id).execute();
    await runJob(db, job.id, { stages: stubs(second) });
    expect(second).toHaveLength(9);
    const after = await row(job.id);
    expect(after.status).toBe("done");

    open();
    await slow;
    expect(first).toEqual(["survey"]);
    expect(await row(job.id)).toMatchObject({ status: "done", progress: after.progress, stage: after.stage });
  });

  it("refuses a model call from a runner that lost the job", async () => {
    const { job } = await newJob(5);
    let stolen: () => Promise<unknown> = async () => {};
    await runJob(db, job.id, {
      stages: stubs([], {
        survey: async (ctx) => {
          await db.updateTable("build_job").set({ report: sql`report || '{"leaseToken": "someone-else"}'::jsonb` }).where("id", "=", job.id).execute();
          stolen = () => ask(ctx.db, 1);
          await stolen();
        },
      }),
    });
    expect(vi.mocked(generateText)).not.toHaveBeenCalled();
  });
});

describe("a stage's commit from a runner that was replaced", () => {
  it("is refused once the replacement holds the job, the replacement's profile stands once, and the stale call's cost is kept", async () => {
    vi.stubEnv("OPENAI_API_KEY", "key-for-a-model-that-is-never-called");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    try {
      const { job } = await newJob(5);
      const profile = STAGE_DEFS.find((d) => d.name === "profile")!;
      const stages = stubs([]).map((d) => (d.name === "profile" ? profile : d));
      const reply = (output: unknown) => ({ ...answer(), text: JSON.stringify(output), output });
      const observed = reply({ observations: [{ topic: "setting", device: "", note: "A harbour town.", paragraphs: [1] }] });
      const profiled = (text: string) => reply({ profile: [{ key: "setting", text, evidence: ["w1.1"] }], voice: [], devices: [] });
      let reached: () => void = () => {};
      const inCombine = new Promise<void>((resolve) => (reached = resolve));
      let open: () => void = () => {};
      const gate = new Promise<void>((resolve) => (open = resolve));
      let combines = 0;
      vi.mocked(generateText).mockImplementation((async (options: { system: string }) => {
        if (!options.system.includes("write a world's profile")) return observed;
        combines += 1;
        if (combines > 1) return profiled("A fresh town.");
        reached();
        await gate;
        return profiled("A stale town.");
      }) as unknown as typeof generateText);

      const stale = runJob(db, job.id, { stages });
      await inCombine;
      await db.updateTable("build_job").set({ lease_until: sql<Date>`now() - interval '1 minute'` }).where("id", "=", job.id).execute();
      await runJob(db, job.id, { stages });
      open();
      await stale;

      const { world_id } = await row(job.id);
      expect(await row(job.id)).toMatchObject({ status: "done" });
      const { profile: kept } = await db.selectFrom("world_profile").select("profile").where("world_id", "=", world_id!).executeTakeFirstOrThrow();
      expect(kept).toMatchObject({ setting: { text: "A fresh town." } });
      const committed = await db.selectFrom("operation").select("payload").where("world_id", "=", world_id!).where("kind", "=", "world.profile.set").execute();
      expect(committed.map((o) => (o.payload as { text: string }).text)).toEqual(["A fresh town."]);
      const calls = await db.selectFrom("model_call").innerJoin("builder_run", "builder_run.id", "model_call.run_id").select("model_call.id").where("builder_run.world_id", "=", world_id!).where("model_call.unit", "=", "combine").execute();
      expect(calls).toHaveLength(2);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("a stage that fails right after its commit", () => {
  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "key-for-a-model-that-is-never-called");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const reply = (output: unknown) => ({ ...answer(), text: JSON.stringify(output), output });

  it("is not made again by its rerun, so each device of the profile is written once", async () => {
    const { job } = await newJob(5);
    const profile = STAGE_DEFS.find((d) => d.name === "profile")!;
    const stages = stubs([]).map((d) => (d.name === "profile" ? profile : d));
    const observed = reply({ observations: [{ topic: "setting", device: "", note: "A harbour town.", paragraphs: [1] }] });
    const combined = reply({ profile: [], voice: [], devices: [{ name: "The ledger", text: "A ledger of debts, kept by hand.", evidence: ["w1.1"] }] });
    vi.mocked(generateText).mockImplementation((async (options: { system: string }) => (options.system.includes("write a world's profile") ? combined : observed)) as unknown as typeof generateText);
    let died = false;
    // Fails the stage once, right after its commit: the anchor line is logged after the profile's writes.
    const log = (message: string) => {
      if (!died && message.includes("anchor")) {
        died = true;
        throw new Error("the process died");
      }
    };
    await runJob(db, job.id, { stages, log });

    const { world_id, status } = await row(job.id);
    expect(status).toBe("done");
    const devices = await db.selectFrom("operation").select("id").where("world_id", "=", world_id!).where("kind", "=", "world.device.set").execute();
    expect(devices).toHaveLength(1);
  });

  it("is not made again by its rerun, so its proposal is written once", async () => {
    const upload = await ingestUpload(db, { file: { name: "ferry.md", content: `# Ferry\n\n## One\n\nMara Quell kept the ferry. ${para(1)}\n\n${para(2)}\n` }, title: "Ferry", author: null, rights: "wrote_it" });
    if (!upload.ok) throw new Error(upload.message);
    const job = await startBuild(db, { workId: upload.work.id, capUsd: 5, rights: "wrote_it" });
    const survey = STAGE_DEFS.find((d) => d.name === "survey")!;
    const stages = stubs([]).map((d) => (d.name === "survey" ? survey : d));
    const registry = reply({ notes: "", entities: [{ kind: "character", name: "Mara Quell", aliases: [], description: "Keeps the ferry.", importance: "major" }] });
    vi.mocked(generateText).mockImplementation((async (options: { system: string }) => (options.system.includes("You build the entity registry") ? registry : answer())) as unknown as typeof generateText);
    let died = false;
    // Fails the stage once, right after its commit: the survey logs what it appended.
    const log = (message: string) => {
      if (!died && message.startsWith("appended")) {
        died = true;
        throw new Error("the process died");
      }
    };
    await runJob(db, job.id, { stages, log });

    const { world_id, status } = await row(job.id);
    expect(status).toBe("done");
    const proposals = await db.selectFrom("proposal").select("id").where("world_id", "=", world_id!).where("stage", "=", "survey").execute();
    expect(proposals).toHaveLength(1);
  });
});

/** A book with speech and narration enough for a cadence and a prose anchor: one chapter of a hundred paragraphs. */
async function longBook(): Promise<string> {
  books += 1;
  const narration = "The lamps burned low over the desk while the rain ran down the glass and the ink dried on the page. ";
  const paragraphs = Array.from({ length: 100 }, (_, i) => `“Item ${i + 1} is on the list, Mr. Hurd,” said the clerk, “and the ledger says so twice.” ${narration.repeat(2)}`);
  const upload = await ingestUpload(db, { file: { name: "long.md", content: `# Book ${books}\n\n## One\n\n${paragraphs.join("\n\n")}\n` }, title: `Book ${books}`, author: null, rights: "wrote_it" });
  if (!upload.ok) throw new Error(upload.message);
  return upload.work.id;
}

const anchorOps = (worldId: string) =>
  db.selectFrom("operation").select("id").where("world_id", "=", worldId).where("kind", "=", "world.voice.set").where(sql`payload->>'aspect'`, "=", "anchor").execute();

describe("the prose anchor", () => {
  it("is not written by a runner that lost the job, and is written once however often it is set", async () => {
    const worldId = await createWorldFor(db, await longBook());
    await expect(setAnchor(db, worldId, async () => {
      throw new LeaseLost();
    })).rejects.toBeInstanceOf(LeaseLost);
    expect(await anchorOps(worldId)).toHaveLength(0);
    expect(await setAnchor(db, worldId)).toMatchObject({ set: true, changed: true });
    expect(await setAnchor(db, worldId)).toMatchObject({ set: true, changed: false });
    expect(await anchorOps(worldId)).toHaveLength(1);
  });
});

describe("a build that reaches its time allowance", () => {
  it("yields before the next stage, and the next run goes on under the same cap", async () => {
    const { job } = await newJob(0.09);
    let ms = 0;
    const now = () => ms;
    const first: string[] = [];
    await runJob(db, job.id, {
      now,
      yieldAfterSeconds: 600,
      stages: stubs(first, {
        survey: async (ctx) => {
          await ask(ctx.db, 1);
          ms = 601_000;
        },
      }),
    });
    expect(first).toEqual(["survey"]);
    const queued = await row(job.id);
    expect(queued).toMatchObject({ status: "queued", lease_until: null, error: null });
    expect((queued.progress as Record<string, { state: string; attempts: number }>).survey).toMatchObject({ state: "done", attempts: 1 });

    // The next run has a clock of its own, but the spend it starts from is the book's: the cap admits the calls an unbroken run would.
    ms = 0;
    const second: string[] = [];
    await runJob(db, job.id, {
      now,
      stages: stubs(second, {
        profile: async (ctx) => {
          for (let n = 2; n < 7; n++) await ask(ctx.db, n);
        },
      }),
    });
    expect(second).toEqual(["profile"]);
    expect(await row(job.id)).toMatchObject({ status: "paused", cap_usd: "0.09" });
    expect(vi.mocked(generateText)).toHaveBeenCalledTimes(3);
  });
});

describe("an unexpected error", () => {
  const broken = {
    log: (message: string) => {
      if (message.includes(" failed")) throw new Error("the log is down");
    },
  };
  const failing = () => stubs([], { frame: async () => {
    throw new Error("boom");
  } });
  const counted = async (id: string) => ((await row(id)).report as { consecutiveErrors?: number }).consecutiveErrors;

  it("leaves the job queued and counted and rethrows; the third in a row fails it; a run that returns starts the count again", async () => {
    const { job } = await newJob();
    await expect(runJob(db, job.id, { stages: failing(), ...broken })).rejects.toThrow("the log is down");
    expect(await row(job.id)).toMatchObject({ status: "queued", lease_until: null });
    expect(await counted(job.id)).toBe(1);
    await expect(runJob(db, job.id, { stages: failing(), ...broken })).rejects.toThrow("the log is down");
    await runJob(db, job.id, { stages: failing(), ...broken });
    expect(await row(job.id)).toMatchObject({ status: "failed", lease_until: null });
    expect(await counted(job.id)).toBe(3);

    const other = (await newJob()).job;
    await expect(runJob(db, other.id, { stages: failing(), ...broken })).rejects.toThrow("the log is down");
    await runJob(db, other.id, { stages: stubs([]) });
    expect(await row(other.id)).toMatchObject({ status: "done" });
    expect(await counted(other.id)).toBeUndefined();
  });
});

describe("recovery's view of a build", () => {
  it("runs a build only while it is idle and has money left under its cap", async () => {
    const { job } = await newJob(0.09);
    expect(await buildIsRunnable(db, job.id)).toBe(true);
    await db.updateTable("build_job").set({ status: "running", lease_until: sql<Date>`clock_timestamp() + interval '1 minute'` }).where("id", "=", job.id).execute();
    expect(await buildIsRunnable(db, job.id)).toBe(false);

    await db.updateTable("build_job").set({ status: "queued", lease_until: null }).where("id", "=", job.id).execute();
    await runJob(db, job.id, {
      stages: stubs([], {
        survey: async (ctx) => {
          for (let n = 0; n < 6; n++) await ask(ctx.db, n);
        },
      }),
    });
    expect(await row(job.id)).toMatchObject({ status: "paused" });
    expect(await buildIsRunnable(db, job.id)).toBe(false);

    await db.updateTable("build_job").set({ status: "queued", cap_usd: "0.50" }).where("id", "=", job.id).execute();
    expect(await buildIsRunnable(db, job.id)).toBe(true);
  });
});

describe("a world is kept only while its job's lease is held", () => {
  it("makes no world when the lease is refused in the transaction that makes it", async () => {
    const { workId } = await newJob();
    await expect(createWorldFor(db, workId, async () => {
      throw new Error("the job was taken over");
    })).rejects.toThrow("taken over");
    expect(await db.selectFrom("world_source").select("world_id").where("work_id", "=", workId).execute()).toEqual([]);
  });
});

describe("carrying on", () => {
  it("applies only the offer that was made for the state and cap the build is in, once", async () => {
    const { job } = await newJob(1);
    await db.updateTable("build_job").set({ status: "paused", error: "Paused with $0.90 spent of the $1.00 you set for this book. Everything read so far is kept." }).where("id", "=", job.id).execute();
    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 0.5, toCapUsd: 3 })).toBeNull();
    expect((await row(job.id)).cap_usd).toBe("1.00");
    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 1, toCapUsd: 2.5 })).toMatchObject({ status: "queued", capUsd: 2.5 });
    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 1, toCapUsd: 2.5 })).toBeNull();
    await db.updateTable("build_job").set({ status: "paused" }).where("id", "=", job.id).execute();
    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 1, toCapUsd: 2.5 })).toBeNull();
    expect((await row(job.id)).cap_usd).toBe("2.50");
    await expect(carryOn(db, job.id, { status: "paused", fromCapUsd: 2.5, toCapUsd: 1 })).rejects.toThrow(/new limit/);
  });

  it("never restarts a build the author stopped because of a paused offer shown before", async () => {
    const { job } = await newJob(1);
    await db.updateTable("build_job").set({ status: "paused" }).where("id", "=", job.id).execute();
    await stopHere(db, job.id);
    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 1, toCapUsd: 2 })).toBeNull();
    expect(await row(job.id)).toMatchObject({ status: "stopped", cap_usd: "1.00" });
    expect(await carryOn(db, job.id, { status: "stopped", fromCapUsd: 1, toCapUsd: 2 })).toMatchObject({ status: "queued", capUsd: 2 });
  });
});

describe("runJob", () => {
  it("makes the world and runs the stages in order", async () => {
    const { job, workId } = await newJob();
    const log: string[] = [];
    await runJob(db, job.id, { stages: stubs(log) });
    expect(log).toEqual(["survey", "profile", "relationships", "frame", "facts", "chronology", "derive", "speech", "looks"]);
    const done = await row(job.id);
    expect(done).toMatchObject({ status: "done", error: null, lease_until: null });
    expect(done.finished_at).not.toBeNull();
    const source = await db.selectFrom("world_source").select("work_id").where("world_id", "=", done.world_id!).executeTakeFirst();
    expect(source?.work_id).toBe(workId);
    const view = await jobProgress(db, job.id);
    expect(view?.stages.map((s) => s.view)).toEqual(Array(9).fill("done"));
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
    expect(log).toEqual(["profile", "relationships", "frame", "facts", "chronology", "derive", "speech", "looks"]);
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
    expect(log).toEqual(["survey", "profile", "relationships", "frame", "looks", "frame", "facts", "chronology", "derive", "speech"]);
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
  it("never starts a call it cannot afford, pauses the job, and goes on when it is raised", async () => {
    const { job } = await newJob(0.09);
    let made = 0;
    const log: string[] = [];
    const stages = stubs(log, {
      survey: async (ctx) => {
        for (; made < 6; made++) await ask(ctx.db, made);
      },
    });
    await runJob(db, job.id, { stages });
    expect(made).toBe(3);
    expect(vi.mocked(generateText)).toHaveBeenCalledTimes(3);
    const paused = await row(job.id);
    expect(paused).toMatchObject({ status: "paused", lease_until: null, cap_usd: "0.09" });
    expect(paused.error).toMatch(/^Paused with \$0\.06 spent of the \$0\.09 you set for this book\. .* Everything read so far is kept\.$/);
    expect(log).toEqual(["survey"]);

    const view = await jobProgress(db, job.id);
    expect(view?.spentUsd).toBeCloseTo(3 * CALL_USD, 4);
    expect(view?.spentUsd).toBeLessThanOrEqual(0.09);
    expect(view?.stages[0]).toMatchObject({ view: "now", state: "to_come" });

    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 0.09, toCapUsd: 0.5 })).toMatchObject({ status: "queued", capUsd: 0.5, error: null });
    await runJob(db, job.id, { stages });
    expect(await row(job.id)).toMatchObject({ status: "done" });
    expect(made).toBe(6);
    expect((await jobProgress(db, job.id))?.spentUsd).toBeCloseTo(6 * CALL_USD, 4);

    // A job finished before a stage was added has no record of it: nothing is shown as still to come.
    await db.updateTable("build_job").set({ progress: sql`progress - 'speech'` }).where("id", "=", job.id).execute();
    const finished = await jobProgress(db, job.id);
    expect(finished?.stages.find((s) => s.stage === "speech")).toMatchObject({ view: "done", moreUsd: 0 });
  });

  it("says a pause came short of the cap: what is spent, the cap, and why", async () => {
    const { job } = await newJob(0.2);
    let made = 0;
    const stages = stubs([], {
      survey: async (ctx) => {
        for (; made < 12; made++) await ask(ctx.db, made);
      },
    });
    await runJob(db, job.id, { stages });
    const paused = await row(job.id);
    expect(made).toBe(9);
    expect(paused).toMatchObject({ status: "paused" });
    expect(paused.error).toContain("Paused with $0.18 spent of the $0.20 you set for this book.");
    expect(paused.error).toContain("holds money back for each call it has running");
    expect(paused.error).not.toContain("reached");
  });

  it("reserves at least a token for every byte of a request, however it tokenises", async () => {
    const reserved: number[] = [];
    const budget = new BuildBudget({ check: async () => ({ spentUsd: 0, capUsd: 100, stopped: false }) });
    const admit = budget.admit.bind(budget);
    budget.admit = (usd) => {
      reserved.push(usd);
      return admit(usd);
    };
    const punctuation: PromptModule<{ n: number }, { ok: boolean }> = { ...prompt, render: () => "!?;:,.()[]{}<>/\\|@#$%^&*-_=+~`".repeat(400) };
    const expensive = { ...choice, model: "claude-sonnet-5-5" };
    await withBudget(budget, () => callStructured({ db, stage: "survey", tier: "strong", choice: expensive, noRetry: true }, punctuation, { n: 1 }));
    await db.deleteFrom("model_call").where("run_id", "is", null).execute();
    const bytes = Buffer.byteLength(punctuation.system) + Buffer.byteLength(punctuation.render({ n: 1 })) + Buffer.byteLength(JSON.stringify(z.toJSONSchema(punctuation.schema)));
    // $2 a million input tokens at a token a byte, and the ceiling's output at $10 a million.
    expect(reserved[0]).toBeGreaterThanOrEqual((bytes * 2 + BUILD_MAX_OUTPUT_TOKENS * 10) / 1e6);
    expect(Math.round(reserved[0] * 100)).toBeCloseTo(reserved[0] * 100, 6);
  });

  it("holds every call to an output ceiling, so its cost has a ceiling to reserve against", async () => {
    const { job } = await newJob(5);
    await runJob(db, job.id, { stages: stubs([], { survey: (ctx) => ask(ctx.db, 1).then(() => undefined) }) });
    const options = vi.mocked(generateText).mock.calls[0][0] as unknown as { providerOptions: { openai: { max_completion_tokens: number } } };
    expect(options.providerOptions.openai.max_completion_tokens).toBe(BUILD_MAX_OUTPUT_TOKENS);
  });

  it("refuses a model whose price is not known rather than guess what it costs", async () => {
    const { job } = await newJob(5);
    let error = "";
    await runJob(db, job.id, {
      stages: stubs([], {
        survey: async (ctx) => {
          await callStructured({ db: ctx.db, stage: "survey", tier: "strong", choice: { ...choice, model: "a-model-with-no-price" }, noRetry: true }, prompt, { n: 1 }).catch((e: Error) => {
            error = e.message;
          });
        },
      }),
    });
    expect(error).toMatch(/no price is known for a-model-with-no-price/i);
    expect(vi.mocked(generateText)).not.toHaveBeenCalled();
  });

  it("charges an attempt that may have been billed but reported no usage, and not one the provider turned away", async () => {
    const { job } = await newJob(5);
    vi.mocked(generateText).mockImplementation((async (options: { prompt: string }) => {
      if (options.prompt.includes("Question 1")) throw new Error("socket hang up");
      throw new APICallError({ message: "rate limited", url: "https://provider.test", requestBodyValues: {}, statusCode: 429 });
    }) as unknown as typeof generateText);
    await runJob(db, job.id, {
      stages: stubs([], {
        survey: async (ctx) => {
          await ask(ctx.db, 1);
          await ask(ctx.db, 2);
        },
      }),
    });
    const { world_id } = await row(job.id);
    const calls = await db.selectFrom("model_call").innerJoin("builder_run", "builder_run.id", "model_call.run_id").select(["model_call.request", "model_call.cost_usd"]).where("builder_run.world_id", "=", world_id!).execute();
    const cost = (n: number) => calls.find((c) => (c.request as { prompt: string }).prompt === `Question ${n}`)?.cost_usd;
    expect(Number(cost(1))).toBeGreaterThan(0.019);
    expect(Number(cost(2))).toBe(0);
    expect(await spentOnWorld(db, world_id!)).toBeCloseTo(Number(cost(1)), 6);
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
    expect(await carryOn(db, job.id, { status: "stopped", fromCapUsd: 5, toCapUsd: 5 })).toMatchObject({ status: "queued" });
  });
});

describe("who pays for a build", () => {
  const KEY_GONE = "Your own key was removed or can no longer be read. Add it again in Settings to carry on.";
  const SITE_NOT_OPEN = "Building on the site's keys is not open to this account. Add your own key in Settings to carry on.";
  const NOT_AUTHOR = "Building a world is for authors, and this account is no longer one.";

  // A build runs for an author; these are the accounts the jobs below were started by.
  beforeAll(async () => {
    for (const id of ["reader-gone", "reader-own", "reader-other"]) {
      await db.insertInto("auth_user").values({ id, name: id, email: `${id}@example.com`, role: "author", site_keys: false }).execute();
    }
  });

  it("pauses, rather than falling back to the site's keys, when the reader's own key is gone, and going on never changes who pays", async () => {
    const { job } = await newJob(5);
    await db.updateTable("build_job").set({ key_owner: "reader-gone", reader_id: "reader-gone" }).where("id", "=", job.id).execute();
    const log: string[] = [];
    await runJob(db, job.id, { stages: stubs(log) });
    expect(log).toEqual([]);
    expect(await row(job.id)).toMatchObject({ status: "paused", error: KEY_GONE, lease_until: null, key_owner: "reader-gone" });
    expect(vi.mocked(generateText)).not.toHaveBeenCalled();

    expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 5, toCapUsd: 6 })).toMatchObject({ status: "queued" });
    expect(await row(job.id)).toMatchObject({ key_owner: "reader-gone" });
  });

  it("lets a paused or failed site-paid build go on the key of the reader it was started for, one way only", async () => {
    vi.stubEnv("KEY_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    try {
      const settings = { preset: "balanced" as const, models: { strong: "m-strong", prose: "m-prose", small: "m-small" }, capUsd: null };
      await saveReaderKey(db, "reader-own", { provider: "anthropic", apiKey: "sk-ant-api03-ABCDEFGHIJKLMNOP-WXYZ", ...settings });
      await saveReaderKey(db, "reader-other", { provider: "anthropic", apiKey: "sk-ant-api03-ABCDEFGHIJKLMNOP-WXYZ", ...settings });
      const { job } = await newJob(5);
      await db.updateTable("build_job").set({ status: "paused", reader_id: "reader-own", error: SITE_NOT_OPEN }).where("id", "=", job.id).execute();

      expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 5, toCapUsd: 6 }, "reader-other")).toMatchObject({ status: "queued" });
      expect(await row(job.id)).toMatchObject({ key_owner: null });
      await db.updateTable("build_job").set({ status: "paused" }).where("id", "=", job.id).execute();
      expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 6, toCapUsd: 7 }, "reader-nokey")).toMatchObject({ status: "queued" });
      expect(await row(job.id)).toMatchObject({ key_owner: null });

      await db.updateTable("build_job").set({ status: "paused" }).where("id", "=", job.id).execute();
      expect(await carryOn(db, job.id, { status: "paused", fromCapUsd: 7, toCapUsd: 8 }, "reader-own")).toMatchObject({ status: "queued" });
      expect(await row(job.id)).toMatchObject({ key_owner: "reader-own" });

      // An owner is never changed, by another reader's key or by none, and a failed job is switched the same way.
      await db.updateTable("build_job").set({ status: "failed" }).where("id", "=", job.id).execute();
      expect(await tryAgain(db, job.id, "reader-other")).toMatchObject({ status: "queued" });
      expect(await row(job.id)).toMatchObject({ key_owner: "reader-own" });
      await db.updateTable("build_job").set({ status: "failed", key_owner: "reader-other", reader_id: "reader-other" }).where("id", "=", job.id).execute();
      expect(await tryAgain(db, job.id, "reader-own")).toMatchObject({ status: "queued" });
      expect(await row(job.id)).toMatchObject({ key_owner: "reader-other" });

      const failed = (await newJob(5)).job;
      await db.updateTable("build_job").set({ status: "failed", reader_id: "reader-own" }).where("id", "=", failed.id).execute();
      expect(await tryAgain(db, failed.id, "reader-own")).toMatchObject({ status: "queued" });
      expect(await row(failed.id)).toMatchObject({ key_owner: "reader-own" });
    } finally {
      vi.unstubAllEnvs();
      await db.deleteFrom("reader_key").execute();
    }
  });

  it("pauses a site-paid build that the reader who started it may no longer run on the site's keys, and lets the owner and legacy jobs through", async () => {
    const { job } = await newJob(5);
    await db.updateTable("build_job").set({ reader_id: "reader-x" }).where("id", "=", job.id).execute();
    await runJob(db, job.id, { stages: stubs([]) });
    expect(await row(job.id)).toMatchObject({ status: "paused", error: NOT_AUTHOR, key_owner: null });

    await db.insertInto("auth_user").values({ id: "reader-x", name: "Owner", email: "reader-x@example.com", role: "author", site_keys: false }).execute();
    try {
      await db.updateTable("build_job").set({ status: "queued" }).where("id", "=", job.id).execute();
      await runJob(db, job.id, { stages: stubs([]) });
      expect(await row(job.id)).toMatchObject({ status: "paused", error: SITE_NOT_OPEN });

      // Made a reader again, the account's build pauses whoever pays; a superadmin goes through.
      await db.updateTable("auth_user").set({ role: "reader" }).where("id", "=", "reader-x").execute();
      await db.updateTable("build_job").set({ status: "queued" }).where("id", "=", job.id).execute();
      await runJob(db, job.id, { stages: stubs([]) });
      expect(await row(job.id)).toMatchObject({ status: "paused", error: NOT_AUTHOR });

      await db.updateTable("auth_user").set({ role: "superadmin" }).where("id", "=", "reader-x").execute();
      await db.updateTable("build_job").set({ status: "queued" }).where("id", "=", job.id).execute();
      await runJob(db, job.id, { stages: stubs([]) });
      expect(await row(job.id)).toMatchObject({ status: "done" });
    } finally {
      await db.deleteFrom("auth_user").where("id", "=", "reader-x").execute();
    }

    const legacy = (await newJob(5)).job;
    expect(await row(legacy.id)).toMatchObject({ reader_id: null, key_owner: null });
    await runJob(db, legacy.id, { stages: stubs([]) });
    expect(await row(legacy.id)).toMatchObject({ status: "done" });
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

      expect(await relationships.run(ctx)).toMatchObject({ unread: ['"Two"'] });
      const paid = vi.mocked(generateText).mock.calls.length;
      expect(paid).toBe(4);

      providerDown = false;
      expect(await relationships.run(ctx)).toMatchObject({ unread: [] });
      expect(vi.mocked(generateText).mock.calls.length).toBe(paid + 1);
      expect(await relationships.run(ctx)).toMatchObject({ unread: [] });
      expect(vi.mocked(generateText).mock.calls.length).toBe(paid + 1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("a survey or profile cut off mid-run goes on from what it recorded", () => {
  const ENV = () => {
    vi.stubEnv("OPENAI_API_KEY", "key-for-a-model-that-is-never-called");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
  };
  const reply = (output: unknown) => ({ ...answer(), text: JSON.stringify(output), output });
  const stage = (name: StageName) => STAGE_DEFS.find((d) => d.name === name)!;
  // Two books in one world, so a stage has a window to record before it is cut off and one left to call.
  const twoBooks = async () => {
    const { job, workId } = await newJob(5);
    const worldId = await createWorldFor(db, workId);
    const second = await ingestUpload(db, { file: { name: "second.md", content: `# Second ${books}\n\n## One\n\n${para(5)}\n\n## Two\n\n${para(6)}\n` }, title: `Second ${books}`, author: null, rights: "wrote_it" });
    if (!second.ok) throw new Error(second.message);
    await db.insertInto("world_source").values({ world_id: worldId, work_id: second.work.id, publication_order: 2, in_world_order: 2 }).execute();
    await db.updateTable("build_job").set({ world_id: worldId }).where("id", "=", job.id).execute();
    return { worldId, firstWork: workId, ctx: { db, worldId, jobId: job.id, log: () => {}, keep: async () => {} } satisfies StageContext };
  };
  // Dies on the first window it hears of: that window's call is recorded, and the run ends before its report.
  const dieAfterFirstWindow = () => {
    let seen = 0;
    return (message: string) => {
      if (message.startsWith("  window") && ++seen === 1) throw new Error("the process died");
    };
  };
  const callsOf = async (worldId: string, stageName: string) =>
    Number((await db.selectFrom("model_call").innerJoin("builder_run", "builder_run.id", "model_call.run_id").select((eb) => eb.fn.countAll<string>().as("n")).where("builder_run.world_id", "=", worldId).where("model_call.stage", "=", stageName).where("model_call.error", "is", null).executeTakeFirstOrThrow()).n);
  const windowsOf = async (worldId: string, stageName: string) =>
    ((await db.selectFrom("builder_run").select("report").where("world_id", "=", worldId).where("stage", "=", stageName).where("report", "is not", null).orderBy("created_at", "desc").executeTakeFirstOrThrow()).report as { windows: number }).windows;

  it("a survey cut off after one window calls the model for the rest only, and completes", async () => {
    ENV();
    try {
      const { worldId, ctx } = await twoBooks();
      vi.mocked(generateText).mockImplementation((async () => reply({ notes: "", entities: [] })) as unknown as typeof generateText);
      await expect(runSurvey(db, { worldId, concurrency: 1, log: dieAfterFirstWindow() })).rejects.toThrow("the process died");
      const cutOff = vi.mocked(generateText).mock.calls.length;
      expect(cutOff).toBe(1);

      await stage("survey").run(ctx);
      const windows = await windowsOf(worldId, "survey");
      expect(windows).toBeGreaterThan(1);
      expect(vi.mocked(generateText).mock.calls.length - cutOff).toBe(windows - 1);
      expect(await callsOf(worldId, "survey")).toBe(windows);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("a survey window whose text changed since the cut is called again, not taken from the cut run", async () => {
    ENV();
    try {
      const { worldId, firstWork, ctx } = await twoBooks();
      vi.mocked(generateText).mockImplementation((async () => reply({ notes: "", entities: [] })) as unknown as typeof generateText);
      await expect(runSurvey(db, { worldId, concurrency: 1, log: dieAfterFirstWindow() })).rejects.toThrow("the process died");
      const cutOff = vi.mocked(generateText).mock.calls.length;
      await db.updateTable("block").set({ text: sql`text || ' Revised.'` }).where("work_id", "=", firstWork).where("kind", "=", "paragraph").execute();

      await stage("survey").run(ctx);
      expect(vi.mocked(generateText).mock.calls.length - cutOff).toBe(await windowsOf(worldId, "survey"));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("a profile cut off after one window reads the rest and drafts its combine, calling the model for those only", async () => {
    ENV();
    try {
      const { worldId, ctx } = await twoBooks();
      const observed = reply({ observations: [{ topic: "setting", device: "", note: "A harbour town.", paragraphs: [1] }] });
      const combined = reply({ profile: [], voice: [], devices: [{ name: "The ledger", text: "A ledger of debts, kept by hand.", evidence: ["w1.1"] }] });
      vi.mocked(generateText).mockImplementation((async (options: { system: string }) => (options.system.includes("write a world's profile") ? combined : observed)) as unknown as typeof generateText);
      await expect(draftProfile(db, { worldId, concurrency: 1, log: dieAfterFirstWindow() })).rejects.toThrow("the process died");
      const cutOff = vi.mocked(generateText).mock.calls.length;
      expect(cutOff).toBe(1);

      await stage("profile").run(ctx);
      const windows = await windowsOf(worldId, "profile");
      expect(windows).toBeGreaterThan(1);
      expect(vi.mocked(generateText).mock.calls.length - cutOff).toBe(windows);
      expect(await callsOf(worldId, "profile")).toBe(windows + 1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("the budget's own bookkeeping", () => {
  it("counts a call that finishes between another's snapshot and its use on one side or the other", async () => {
    let spent = 0;
    let snapshots = 0;
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const budget = new BuildBudget({
      check: async () => {
        const spentUsd = spent;
        if (++snapshots === 2) await gate;
        return { spentUsd, capUsd: 2, stopped: false };
      },
    });
    const releaseFirst = await budget.admit(1.2);
    const second = budget.admit(1.2);
    await vi.waitFor(() => expect(snapshots).toBe(2));
    // The first call ends: its row is recorded, then it lets go of its reservation, while the second's snapshot is in hand.
    spent = 1.2;
    releaseFirst();
    open();
    await expect(second).rejects.toBeInstanceOf(BuildHalt);
  });
});

describe("what a stage has done is what it recorded, not what rows exist", () => {
  const ENV = () => {
    vi.stubEnv("OPENAI_API_KEY", "key-for-a-model-that-is-never-called");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
  };
  const stageCtx = async (capUsd = 5) => {
    const { job, workId } = await newJob(capUsd);
    const worldId = await createWorldFor(db, workId);
    await db.updateTable("build_job").set({ world_id: worldId }).where("id", "=", job.id).execute();
    return { job, worldId, ctx: { db, worldId, jobId: job.id, log: () => {}, keep: async () => {} } satisfies StageContext };
  };
  const stage = (name: StageName) => STAGE_DEFS.find((d) => d.name === name)!;

  it("reads the book again for a survey that never finished, even when an entity is already there", async () => {
    ENV();
    try {
      const { job, worldId } = await stageCtx();
      await db.insertInto("entity").values({ id: randomUUID(), world_id: worldId, kind: "character", name: "Left behind", description: "", mention_count: 0, status: "active" }).execute();
      vi.mocked(generateText).mockImplementation((async () => ({ ...answer(), text: "{}", output: { notes: "", entities: [] } })) as unknown as typeof generateText);
      await runJob(db, job.id, { stages: [stage("survey"), ...stubs([]).slice(1)] });
      expect(vi.mocked(generateText)).toHaveBeenCalled();
      expect(await row(job.id)).toMatchObject({ status: "done" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("goes on counting a part unread when one of its calls failed, though it has proposals, after a retry", async () => {
    ENV();
    try {
      const { ctx } = await stageCtx();
      vi.mocked(generateText).mockImplementation((async (options: { system: string; prompt: string }) => {
        const knowledge = options.system.includes("who learns, reveals or conceals");
        if (knowledge && options.prompt.includes("Paragraph 3 of")) throw new Error("provider down");
        const event = { summary: "Something happens.", participants: ["nobody"], place: "", told: "now", paragraphs: [1], quote: "Paragraph" };
        return { ...answer(), text: "{}", output: knowledge ? { notes: "", knowledge: [] } : { notes: "", events: [event], facts: [] } };
      }) as unknown as typeof generateText);
      expect(await stage("facts").run(ctx)).toMatchObject({ unread: ['"Two"'], changed: true });
      const proposed = await db.selectFrom("proposal").select("unit").where("world_id", "=", ctx.worldId).execute();
      expect(proposed.some((p) => p.unit.startsWith("Two") || p.unit.includes("/2#"))).toBe(true);
      // The retry has nothing to extract (every part has proposals), and still says what was not read.
      expect(await stage("facts").run(ctx)).toMatchObject({ unread: ['"Two"'], changed: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("counts a part read when its calls succeeded and found nothing", async () => {
    ENV();
    try {
      const { ctx } = await stageCtx();
      vi.mocked(generateText).mockImplementation((async () => ({ ...answer(), text: "{}", output: { interactions: [] } })) as unknown as typeof generateText);
      expect(await stage("relationships").run(ctx)).toEqual({ unread: [], changed: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    {
      stage: "frame" as StageName,
      model: (options: { system: string }) =>
        options.system.includes("You read one window of a book at a time")
          ? { observations: [{ topic: "rule", note: "Magic costs blood.", paragraphs: [1] }] }
          : { links: [], rules: [{ text: "Magic costs blood.", binding: "lore", evidence: ["w1.1"] }] },
      count: async (worldId: string) => Object.keys(replay(await loadOperations(db, worldId)).rules).length,
    },
    {
      stage: "facts" as StageName,
      model: (options: { system: string }) =>
        options.system.includes("who learns, reveals or conceals")
          ? { notes: "", knowledge: [] }
          : { notes: "", events: [{ summary: "Something happens.", participants: ["nobody"], place: "", told: "now", paragraphs: [1], quote: "Paragraph" }], facts: [] },
      count: async (worldId: string) => (await db.selectFrom("proposal").selectAll().where("world_id", "=", worldId).execute()).length,
    },
  ])("the $stage stage, rerun after its report write failed, resolves and makes what one clean run makes", async ({ stage: name, model, count }) => {
    ENV();
    try {
      vi.mocked(generateText).mockImplementation((async (options: { system: string }) => ({ ...answer(), text: "{}", output: model(options) })) as unknown as typeof generateText);
      const clean = await stageCtx();
      await stage(name).run(clean.ctx);
      const once = await count(clean.ctx.worldId);
      expect(once).toBeGreaterThan(0);

      const { ctx } = await stageCtx();
      // The stage's last write is its report. This one fails once, after the stage's rules or proposals are written.
      const updateTable = Kysely.prototype.updateTable;
      let failOnce = true;
      const failing = vi.spyOn(Kysely.prototype, "updateTable").mockImplementation(function (this: unknown, table: string) {
        if (failOnce && table === "builder_run") {
          failOnce = false;
          throw new Error("the report could not be written");
        }
        return updateTable.call(this, table);
      } as never);
      try {
        await expect(stage(name).run(ctx)).rejects.toThrow("the report could not be written");
      } finally {
        failing.mockRestore();
      }
      await stage(name).run(ctx);
      expect(await count(ctx.worldId)).toBe(once);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reads again the stages after one that gained records on a retry", async () => {
    const { job } = await newJob();
    const log: string[] = [];
    let tries = 0;
    await runJob(db, job.id, {
      stages: stubs(log, {
        relationships: async () => (++tries === 1 ? { unread: ["chapter 2"] } : { unread: [], changed: true }),
      }),
    });
    expect(log).toEqual(["survey", "profile", "relationships", "frame", "facts", "chronology", "derive", "speech", "looks", "relationships", "derive", "speech"]);
    expect(await row(job.id)).toMatchObject({ status: "done", error: null });
  });

  it("asks again for looks after an attempt that gave none, and reuses the calls of one that was interrupted", async () => {
    ENV();
    try {
      const { ctx, worldId } = await stageCtx();
      await db.insertInto("world_profile").values({ world_id: worldId, profile: JSON.stringify({ setting: { text: "A harbour town.", passages: [] } }), voice: "{}", devices: "{}" }).execute();
      const look = candidateOf(holmesKit(), "Proof");
      let candidate: typeof look = { ...look, heading: { ...look.heading, weight: 900 } };
      const drafting = (options: { system: string }) => options.system.includes("Draft exactly three");
      vi.mocked(generateText).mockImplementation((async (options: { system: string }) => ({ ...answer(), text: "{}", output: options.system.startsWith("You are a trade binder") ? bindingAnswer() : drafting(options) ? { candidates: [candidate, candidate, candidate] } : candidate })) as unknown as typeof generateText);
      const looks = STAGE_DEFS.find((d) => d.name === "looks")!;
      await expect(looks.run(ctx)).rejects.toThrow(/none of the drafted looks passed/);

      // Try again: the first attempt finished with nothing usable, so its answers are not given back.
      candidate = look;
      const kept: unknown[] = [];
      await looks.run({ ...ctx, keep: async (_key, value) => void kept.push(value) });
      expect(kept).toHaveLength(1);

      // An attempt that was cut off before it finished is picked up from its stored answers.
      await db.updateTable("builder_run").set({ report: null }).where("world_id", "=", worldId).where("stage", "=", "look.draft").execute();
      const before = vi.mocked(generateText).mock.calls.length;
      await looks.run(ctx);
      expect(vi.mocked(generateText).mock.calls.length).toBe(before);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
