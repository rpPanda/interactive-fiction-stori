import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { cloudflareEnv, authorizeSuperadmin, rows } = vi.hoisted(() => ({
  cloudflareEnv: vi.fn(),
  authorizeSuperadmin: vi.fn(),
  rows: [] as { run_id: string; attempt: string; step: number; done: boolean; at: number }[],
}));
vi.mock("@/src/cloudflare/env", () => ({ cloudflareEnv }));
vi.mock("@/src/auth/access", () => ({ authorizeSuperadmin }));
vi.mock("@/src/builder/job", () => ({ buildIsIdle: vi.fn(), resumeIfIdle: vi.fn(), runJob: vi.fn() }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => void work() }));
// The story database is a recorder: what the spike writes, with the time it was written.
const recorder = {
  insertInto: () => ({ values: (row: Record<string, unknown>) => ({ execute: async () => void rows.push({ ...(row as (typeof rows)[number]), at: Date.now() }) }) }),
};
vi.mock("@/src/story/service", () => ({ writeOn: vi.fn(), refillPool: vi.fn(), askBudgetBlock: vi.fn(), planAsked: vi.fn(), storyDb: () => recorder }));
vi.mock("@/src/plates/draw", () => ({ drawPlatesForTitle: vi.fn() }));
vi.mock("@/src/story/ask", () => ({ askedTitle: vi.fn(), runAskWork: (_db: unknown, askKey: string, plan: (askKey: string) => unknown) => plan(askKey) }));

import { POST as startSpike } from "@/app/internal/spike/route";
import { POST as runWorkRoute } from "@/app/internal/work/route";
import type { Db } from "@/src/db";
import { describeRun, summarize } from "@/src/spike/report";
import { beatsInto, runWallclockSpike, SPIKE_KIND } from "@/src/spike/wallclock";
import { createTestDb } from "./test-db";

const post = (path: string, secret: string | null, body: unknown) =>
  new Request(`http://localhost${path}`, { method: "POST", headers: secret ? { "x-work-secret": secret } : {}, body: JSON.stringify(body) });

describe("who may start the queue spike", () => {
  const send = vi.fn();
  beforeEach(() => {
    for (const mock of [cloudflareEnv, authorizeSuperadmin, send]) mock.mockReset();
    cloudflareEnv.mockReturnValue({ WORK_SECRET: "s3cret", WORK: { send } });
    send.mockResolvedValue(undefined);
  });

  it("refuses a reader, an author, a visitor and a wrong secret, and queues nothing", async () => {
    authorizeSuperadmin.mockResolvedValue({ ok: false, reason: "not_found", message: "Not found" });
    for (const secret of [null, "wrong"]) expect((await startSpike(post("/internal/spike", secret, { minutes: 1 }))).status).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });

  it("queues the spike for whoever holds the work secret, or the superadmin, and for no length past 15 minutes", async () => {
    authorizeSuperadmin.mockResolvedValue({ ok: false });
    const byScript = await startSpike(post("/internal/spike", "s3cret", { minutes: 12, stepSeconds: 20 }));
    expect(byScript.status).toBe(200);
    const { runId } = (await byScript.json()) as { runId: string };
    expect(send).toHaveBeenCalledWith({ kind: SPIKE_KIND, runId, minutes: 12, stepSeconds: 20 });

    authorizeSuperadmin.mockResolvedValue({ ok: true });
    expect((await startSpike(post("/internal/spike", null, {}))).status).toBe(200);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ kind: SPIKE_KIND, minutes: 10 }));

    send.mockClear();
    expect((await startSpike(post("/internal/spike", "s3cret", { minutes: 16 }))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("the spike's heartbeats", () => {
  beforeEach(() => {
    rows.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("writes one a step, spaced by the step, from the queue message to the last one marked done", async () => {
    cloudflareEnv.mockReturnValue({ WORK_SECRET: "s3cret" });
    const runId = randomUUID();
    const delivered = runWorkRoute(post("/internal/work", "s3cret", { kind: SPIKE_KIND, runId, minutes: 2, stepSeconds: 30 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(rows.map((r) => r.step)).toEqual([0]);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(rows.map((r) => r.step)).toEqual([0, 1, 2, 3]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await delivered).status).toBe(204);

    expect(rows.map((r) => r.step)).toEqual([0, 1, 2, 3, 4]);
    expect(rows.map((r) => r.done)).toEqual([false, false, false, false, true]);
    expect(rows.every((r) => r.run_id === runId && r.attempt === rows[0].attempt)).toBe(true);
    expect(rows.map((r) => (r.at - rows[0].at) / 1000)).toEqual([0, 30, 60, 90, 120]);
  });

  it("makes a last short step of what is left, and a failed write does not stop the wait", async () => {
    const written: number[] = [];
    const record = vi.fn(async (beat: { step: number }) => {
      if (beat.step === 1) throw new Error("connection lost");
      written.push(beat.step);
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    const { steps } = await runWallclockSpike({ kind: SPIKE_KIND, runId: randomUUID(), minutes: 1.25, stepSeconds: 30 }, record, wait);
    expect(steps).toBe(3);
    expect(waits).toEqual([30_000, 30_000, 15_000]);
    expect(written).toEqual([0, 2, 3]);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});

describe("the spike's rows and report", () => {
  it("are stored in queue_spike_beat and read back as how long each attempt was held", async () => {
    vi.useRealTimers();
    const { db, drop } = await createTestDb();
    try {
      const runId = randomUUID();
      await runWallclockSpike({ kind: SPIKE_KIND, runId, minutes: 1, stepSeconds: 30 }, beatsInto(db as Db), async () => {});
      const stored = await db.selectFrom("queue_spike_beat").selectAll().where("run_id", "=", runId).orderBy("step").execute();
      expect(stored.map((r) => [r.step, r.done, r.requested_ms, r.step_ms])).toEqual([
        [0, false, 60_000, 30_000],
        [1, false, 60_000, 30_000],
        [2, true, 60_000, 30_000],
      ]);

      // A second attempt of the same run that never finished: the consumer was cut off after three beats.
      const later = new Date(stored[0].beat_at.getTime() + 600_000);
      const attempt = randomUUID();
      const cut = Array.from({ length: 3 }, (_, i) => ({ ...stored[i], attempt, done: false, beat_at: new Date(later.getTime() + i * 30_000) }));
      const run = summarize([...stored, ...cut])[0];
      expect(run.attempts.map((a) => [a.beats, a.finished, a.heldMs])).toEqual([
        [3, true, stored[2].beat_at.getTime() - stored[0].beat_at.getTime()],
        [3, false, 60_000],
      ]);
      expect(describeRun(run).join("\n")).toMatch(/ended on its own[\s\S]*cut off after 1\.0 min to 1\.5 min/);
    } finally {
      await drop();
    }
  });
});
