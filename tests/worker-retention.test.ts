import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const db = { destroy: vi.fn(async () => {}) };
  return {
    db,
    createDb: vi.fn(() => db),
    applyPrivacyRetention: vi.fn(),
    reconcileWork: vi.fn(),
    purgeQueuedMemoryArtFiles: vi.fn(),
    openNextFetch: vi.fn(),
    handleImageRequest: vi.fn(),
    runWithCloudflareRequestContext: vi.fn(),
  };
});
vi.mock("../.open-next/worker.js", () => ({ default: { fetch: mocks.openNextFetch } }));
vi.mock("../.open-next/cloudflare/images.js", () => ({ handleImageRequest: mocks.handleImageRequest }));
vi.mock("../.open-next/cloudflare/init.js", () => ({ runWithCloudflareRequestContext: mocks.runWithCloudflareRequestContext }));
vi.mock("@/src/db", () => ({ createDb: mocks.createDb }));
vi.mock("@/src/privacy/retention", () => ({ applyPrivacyRetention: mocks.applyPrivacyRetention }));
vi.mock("@/src/work/reconcile", () => ({ reconcileWork: mocks.reconcileWork }));
vi.mock("@/src/art/memory-store", () => ({ purgeQueuedMemoryArtFiles: mocks.purgeQueuedMemoryArtFiles }));

import worker from "@/cloudflare/worker";

type Env = Parameters<typeof worker.fetch>[1];

const HYPERDRIVE_URL = "postgres://hyperdrive.test/eoo";
const env = { HYPERDRIVE: { connectionString: HYPERDRIVE_URL }, WORK_SECRET: "s3cret", WORK: { send: vi.fn() } } as unknown as Env;
const ctx = { waitUntil: vi.fn() };

describe("the Worker's weekly privacy retention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DATABASE_URL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("runs the retention once on the Hyperdrive database, logs only counts, then closes it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    mocks.applyPrivacyRetention.mockResolvedValueOnce({ milestonesPruned: 2, modelCallsScrubbed: 3 });

    await worker.scheduled({ cron: "0 7 * * mon" }, env, ctx);

    expect(process.env.DATABASE_URL).toBe(HYPERDRIVE_URL);
    expect(mocks.applyPrivacyRetention).toHaveBeenCalledTimes(1);
    expect(mocks.applyPrivacyRetention).toHaveBeenCalledWith(mocks.db);
    expect(log).toHaveBeenCalledWith("privacy retention", { milestonesPruned: 2, modelCallsScrubbed: 3 });
    expect(mocks.db.destroy).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileWork).not.toHaveBeenCalled();
    expect(mocks.runWithCloudflareRequestContext).not.toHaveBeenCalled();
  });

  it("rethrows a failed cleanup, logs only a generic line, and still closes the database", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.applyPrivacyRetention.mockRejectedValueOnce(new Error("update failed for model_call row"));

    await expect(worker.scheduled({ cron: "0 7 * * mon" }, env, ctx)).rejects.toThrow("update failed for model_call row");

    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledWith("privacy retention failed");
    expect(mocks.db.destroy).toHaveBeenCalledTimes(1);
  });

  it("keeps fetch and queue free of cleanup, and queue still acks or retries each message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.openNextFetch.mockResolvedValueOnce(new Response("page"));
    await worker.fetch(new Request("https://ifstori.website/"), env, ctx);

    mocks.openNextFetch.mockResolvedValueOnce(new Response(null, { status: 200 }));
    mocks.openNextFetch.mockResolvedValueOnce(new Response("busy", { status: 500 }));
    const done = { body: { kind: "write" }, ack: vi.fn(), retry: vi.fn() };
    const again = { body: { kind: "write" }, ack: vi.fn(), retry: vi.fn() };
    await worker.queue({ messages: [done, again] }, env, ctx);

    expect(done.ack).toHaveBeenCalledTimes(1);
    expect(again.retry).toHaveBeenCalledTimes(1);
    expect(mocks.applyPrivacyRetention).not.toHaveBeenCalled();
    expect(mocks.db.destroy).not.toHaveBeenCalled();
  });

  it("routes a versioned story-art image through the Worker image optimizer", async () => {
    mocks.runWithCloudflareRequestContext.mockImplementation((_request, _env, _ctx, run) => run());
    mocks.handleImageRequest.mockResolvedValueOnce(new Response("optimized"));

    const response = await worker.fetch(
      new Request(`https://ifstori.website/_next/image?url=${encodeURIComponent("/story-art/v1/cover.webp")}&w=640&q=75`),
      env,
      ctx,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=14400, must-revalidate");
    expect(mocks.handleImageRequest).toHaveBeenCalledOnce();
    expect(mocks.openNextFetch).not.toHaveBeenCalled();
  });
});

describe("the Worker's recovery tick", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runWithCloudflareRequestContext.mockImplementation((_request, _env, _ctx, run) => run());
  });

  it("sends the owed work inside OpenNext's request context, with the Hyperdrive database, and never runs the retention", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const counts = { write: 1, ask: 0, author: 0, build: 0 };
    mocks.reconcileWork.mockResolvedValueOnce(counts);
    mocks.purgeQueuedMemoryArtFiles.mockResolvedValueOnce({ removed: 0, failed: 0 });

    await worker.scheduled({ cron: "*/10 * * * *" }, env, ctx);

    expect(mocks.runWithCloudflareRequestContext).toHaveBeenCalledOnce();
    expect(mocks.reconcileWork).toHaveBeenCalledWith(mocks.db, env.WORK);
    expect(log).toHaveBeenCalledWith("work recovery", counts);
    expect(mocks.purgeQueuedMemoryArtFiles).toHaveBeenCalledWith(mocks.db);
    expect(log).toHaveBeenCalledWith("private memory art cleanup", { removed: 0, failed: 0 });
    expect(mocks.db.destroy).toHaveBeenCalledTimes(1);
    expect(mocks.applyPrivacyRetention).not.toHaveBeenCalled();
  });

  it("runs private memory cleanup before rethrowing a reconcile failure", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const cleanupLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const reconcileError = new Error("work recovery failed");
    mocks.reconcileWork.mockRejectedValueOnce(reconcileError);
    mocks.purgeQueuedMemoryArtFiles.mockResolvedValueOnce({ removed: 2, failed: 1 });

    await expect(worker.scheduled({ cron: "*/10 * * * *" }, env, ctx)).rejects.toBe(reconcileError);

    expect(errorLog).toHaveBeenCalledWith("work recovery failed");
    expect(mocks.purgeQueuedMemoryArtFiles).toHaveBeenCalledWith(mocks.db);
    expect(cleanupLog).toHaveBeenCalledWith("private memory art cleanup", { removed: 2, failed: 1 });
    expect(mocks.db.destroy).toHaveBeenCalledTimes(1);
  });

  it("does nothing at all on a cron it does not know", async () => {
    await worker.scheduled({ cron: "*/5 * * * *" }, env, ctx);

    expect(mocks.runWithCloudflareRequestContext).not.toHaveBeenCalled();
    expect(mocks.createDb).not.toHaveBeenCalled();
    expect(mocks.reconcileWork).not.toHaveBeenCalled();
    expect(mocks.applyPrivacyRetention).not.toHaveBeenCalled();
  });
});
