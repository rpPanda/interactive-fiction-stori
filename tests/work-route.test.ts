import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { cloudflareEnv, runWork, buildIsIdle, resumeIfIdle, runJob, drawPlates } = vi.hoisted(() => ({
  cloudflareEnv: vi.fn(),
  runWork: vi.fn(),
  buildIsIdle: vi.fn(),
  resumeIfIdle: vi.fn(),
  runJob: vi.fn(),
  drawPlates: vi.fn(),
}));
vi.mock("@/src/cloudflare/env", () => ({ cloudflareEnv }));
vi.mock("@/src/builder/job", () => ({ buildIsIdle, resumeIfIdle, runJob }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => void work() }));
vi.mock("@/src/story/service", () => ({ writeOn: runWork, refillPool: runWork, planAsked: runWork, storyDb: () => ({}) }));
vi.mock("@/src/plates/draw", () => ({ drawPlatesForTitle: vi.fn(), drawPlates }));
vi.mock("@/src/story/ask", () => ({ askedTitle: vi.fn() }));

import { POST } from "@/app/internal/work/route";
import { startBuildRunner } from "@/src/work";

const call = (secret: string | null, body: unknown) =>
  POST(new Request("http://localhost/internal/work", { method: "POST", headers: secret ? { "x-work-secret": secret } : {}, body: JSON.stringify(body) }));

describe("the internal work route", () => {
  const storyId = randomUUID();
  beforeEach(() => {
    cloudflareEnv.mockReset();
    runWork.mockReset();
  });

  it("does not exist off Cloudflare, without a secret configured, or with the wrong one", async () => {
    cloudflareEnv.mockReturnValue(null);
    expect((await call("s3cret", { kind: "write", storyId })).status).toBe(404);
    cloudflareEnv.mockReturnValue({});
    expect((await call("s3cret", { kind: "write", storyId })).status).toBe(404);
    cloudflareEnv.mockReturnValue({ WORK_SECRET: "s3cret" });
    expect((await call("wrong", { kind: "write", storyId })).status).toBe(404);
    expect((await call(null, { kind: "write", storyId })).status).toBe(404);
    expect(runWork).not.toHaveBeenCalled();
  });

  it("refuses work that is not valid, and runs work that is", async () => {
    cloudflareEnv.mockReturnValue({ WORK_SECRET: "s3cret" });
    expect((await call("s3cret", { kind: "write", storyId: "nope" })).status).toBe(400);
    expect(runWork).not.toHaveBeenCalled();
    const ok = await call("s3cret", { kind: "write", storyId });
    expect(ok.status).toBe(204);
    expect(runWork).toHaveBeenCalledWith(storyId);
  });

  it("queues cover pictures after a refill and runs the picture job for that world", async () => {
    const worldId = randomUUID();
    const send = vi.fn().mockResolvedValue(undefined);
    cloudflareEnv.mockReturnValue({ WORK_SECRET: "s3cret", WORK: { send } });
    drawPlates.mockResolvedValue({ failed: [], unmatched: [], noLook: [], stoppedBy: null });
    expect((await call("s3cret", { kind: "refill", worldId, genre: "romance" })).status).toBe(204);
    expect(send).toHaveBeenCalledWith({ kind: "plates", worldId });
    expect((await call("s3cret", { kind: "plates", worldId })).status).toBe(204);
    expect(drawPlates).toHaveBeenCalledWith(expect.anything(), { worldId, limit: 5 });
  });
});

describe("a book's build as queued work", () => {
  const jobId = randomUUID();
  const send = vi.fn();
  beforeEach(() => {
    for (const mock of [cloudflareEnv, buildIsIdle, resumeIfIdle, runJob, send]) mock.mockReset();
    runJob.mockResolvedValue(undefined);
  });

  it("is run to its end by the route, with the runner's own failure kept from the queue", async () => {
    cloudflareEnv.mockReturnValue({ WORK_SECRET: "s3cret" });
    expect((await call("s3cret", { kind: "build", jobId })).status).toBe(204);
    expect(runJob).toHaveBeenCalledWith(expect.anything(), jobId);
    runJob.mockRejectedValue(new Error("the provider went away"));
    expect((await call("s3cret", { kind: "build", jobId })).status).toBe(204);
    expect((await call("s3cret", { kind: "build", jobId: "nope" })).status).toBe(400);
  });

  it("goes to the queue on Cloudflare, and only while nothing holds the build; here it runs in this process", async () => {
    cloudflareEnv.mockReturnValue({ WORK: { send } });
    buildIsIdle.mockResolvedValue(false);
    await startBuildRunner({} as never, jobId);
    expect(send).not.toHaveBeenCalled();
    buildIsIdle.mockResolvedValue(true);
    send.mockResolvedValue(undefined);
    await startBuildRunner({} as never, jobId);
    expect(send).toHaveBeenCalledWith({ kind: "build", jobId });
    expect(resumeIfIdle).not.toHaveBeenCalled();

    cloudflareEnv.mockReturnValue(null);
    await startBuildRunner({} as never, jobId);
    expect(resumeIfIdle).toHaveBeenCalledOnce();
  });
});
