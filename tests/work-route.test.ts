import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { cloudflareEnv, runWork } = vi.hoisted(() => ({ cloudflareEnv: vi.fn(), runWork: vi.fn() }));
vi.mock("@/src/cloudflare/env", () => ({ cloudflareEnv }));
vi.mock("@/src/story/service", () => ({ writeOn: runWork, refillPool: runWork, planAsked: runWork, storyDb: () => ({}) }));
vi.mock("@/src/plates/draw", () => ({ drawPlatesForTitle: vi.fn() }));
vi.mock("@/src/story/ask", () => ({ askedTitle: vi.fn() }));

import { POST } from "@/app/internal/work/route";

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
});
