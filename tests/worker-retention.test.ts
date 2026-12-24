import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: { destroy: vi.fn(async () => {}) },
  applyPrivacyRetention: vi.fn(),
  openNextFetch: vi.fn(),
  handleImageRequest: vi.fn(),
  runWithCloudflareRequestContext: vi.fn(),
}));
vi.mock("../.open-next/worker.js", () => ({ default: { fetch: mocks.openNextFetch } }));
vi.mock("../.open-next/cloudflare/images.js", () => ({ handleImageRequest: mocks.handleImageRequest }));
vi.mock("../.open-next/cloudflare/init.js", () => ({ runWithCloudflareRequestContext: mocks.runWithCloudflareRequestContext }));
vi.mock("@/src/db", () => ({ createDb: () => mocks.db }));
vi.mock("@/src/privacy/retention", () => ({ applyPrivacyRetention: mocks.applyPrivacyRetention }));

import worker from "@/cloudflare/worker";

type Env = Parameters<typeof worker.fetch>[1];

const HYPERDRIVE_URL = "postgres://hyperdrive.test/eoo";
const env = { HYPERDRIVE: { connectionString: HYPERDRIVE_URL }, WORK_SECRET: "s3cret" } as unknown as Env;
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

    await worker.scheduled({ cron: "0 7 * * mon" }, env);

    expect(process.env.DATABASE_URL).toBe(HYPERDRIVE_URL);
    expect(mocks.applyPrivacyRetention).toHaveBeenCalledTimes(1);
    expect(mocks.applyPrivacyRetention).toHaveBeenCalledWith(mocks.db);
    expect(log).toHaveBeenCalledWith("privacy retention", { milestonesPruned: 2, modelCallsScrubbed: 3 });
    expect(mocks.db.destroy).toHaveBeenCalledTimes(1);
  });

  it("rethrows a failed cleanup, logs only a generic line, and still closes the database", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.applyPrivacyRetention.mockRejectedValueOnce(new Error("update failed for model_call row"));

    await expect(worker.scheduled({ cron: "0 7 * * mon" }, env)).rejects.toThrow("update failed for model_call row");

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
