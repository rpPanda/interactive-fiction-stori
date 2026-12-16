import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({ record: vi.fn() }));

vi.mock("@/app/t/[slug]/read/record-milestone", () => ({
  recordOwnedReadingMilestone: mocked.record,
}));

import { POST } from "@/app/api/reading-milestone/route";

const STORY_ID = "019b1234-5678-7abc-8def-0123456789ab";
const savedAuthUrl = process.env.BETTER_AUTH_URL;
const savedTrustedOrigins = process.env.BETTER_AUTH_TRUSTED_ORIGINS;

function request(
  body: string,
  headers: Record<string, string> = { origin: "https://reader.example", "content-type": "application/json" },
) {
  return new Request("https://reader.example/api/reading-milestone", {
    method: "POST",
    headers,
    body,
  });
}

beforeEach(() => {
  delete process.env.BETTER_AUTH_URL;
  delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;
  mocked.record.mockReset().mockResolvedValue(true);
});

afterAll(() => {
  if (savedAuthUrl === undefined) delete process.env.BETTER_AUTH_URL;
  else process.env.BETTER_AUTH_URL = savedAuthUrl;
  if (savedTrustedOrigins === undefined) delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;
  else process.env.BETTER_AUTH_TRUSTED_ORIGINS = savedTrustedOrigins;
});

describe("reading milestone route", () => {
  it.each([
    ["page view", { storyId: STORY_ID, kind: "page_seen", chapter: 1 }],
    ["finish", { storyId: STORY_ID, kind: "finished", chapter: 0 }],
    ["feedback", { storyId: STORY_ID, kind: "feedback", chapter: 0, answer: "yes" }],
  ])("records allowed client event: %s", async (_name, payload) => {
    const response = await POST(request(JSON.stringify(payload)));

    expect(response.status).toBe(204);
    expect(mocked.record).toHaveBeenCalledWith(payload);
  });

  it.each([
    ["started", { storyId: STORY_ID, kind: "started", chapter: 0 }],
    ["chosen", { storyId: STORY_ID, kind: "chosen", chapter: 1 }],
  ])("does not accept client %s events", async (_name, payload) => {
    const response = await POST(request(JSON.stringify(payload)));

    expect(response.status).toBe(204);
    expect(mocked.record).not.toHaveBeenCalled();
  });

  it("accepts origins configured with Better Auth's trusted-origin environment variable", async () => {
    process.env.BETTER_AUTH_TRUSTED_ORIGINS = "https://trusted.example, https://other.example/path";
    const response = await POST(
      request(JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 }), {
        origin: "https://trusted.example",
        "content-type": "application/json",
      }),
    );

    expect(response.status).toBe(204);
    expect(mocked.record).toHaveBeenCalledOnce();
  });

  it("accepts the origin configured as Better Auth's base URL", async () => {
    process.env.BETTER_AUTH_URL = "https://auth.example/app";
    const response = await POST(
      request(JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 }), {
        origin: "https://auth.example",
        "content-type": "application/json",
      }),
    );

    expect(response.status).toBe(204);
    expect(mocked.record).toHaveBeenCalledOnce();
  });

  it("does not disclose owner or story refusal", async () => {
    mocked.record.mockResolvedValueOnce(false);
    const response = await POST(request(JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 })));

    expect(response.status).toBe(204);
  });

  it("does not let a failed telemetry sink affect the request", async () => {
    mocked.record.mockRejectedValueOnce(new Error("sink unavailable"));
    const response = await POST(request(JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 })));

    expect(response.status).toBe(204);
  });

  it.each([
    {
      name: "wrong content type",
      body: JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 }),
      headers: { origin: "https://reader.example", "content-type": "text/plain" },
      status: 400,
    },
    { name: "body over 512 bytes", body: "x".repeat(513), status: 400 },
    {
      name: "untrusted origin",
      body: JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 }),
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      status: 403,
    },
  ])("rejects $name", async ({ body, headers, status }) => {
    const response = await POST(request(body, headers));

    expect(response.status).toBe(status);
    expect(mocked.record).not.toHaveBeenCalled();
  });

  it("rejects a missing Origin header", async () => {
    const response = await POST(
      new Request("https://reader.example/api/reading-milestone", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ storyId: STORY_ID, kind: "finished", chapter: 0 }),
      }),
    );

    expect(response.status).toBe(403);
    expect(mocked.record).not.toHaveBeenCalled();
  });

  it("answers the same empty 404 when the store refuses a reader's answer", async () => {
    mocked.record.mockResolvedValueOnce(false);
    const response = await POST(request(JSON.stringify({ storyId: STORY_ID, kind: "feedback", chapter: 0, answer: "no" })));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it("answers a retryable 503 with no body when storing a reader's answer fails", async () => {
    mocked.record.mockRejectedValueOnce(new Error("storage unavailable"));
    const response = await POST(request(JSON.stringify({ storyId: STORY_ID, kind: "feedback", chapter: 0, answer: "maybe" })));

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
  });

  it("answers the same 404 for an answer it cannot read, and stores nothing", async () => {
    const response = await POST(request(JSON.stringify({ storyId: STORY_ID, kind: "feedback", chapter: 0, answer: "perhaps" })));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(mocked.record).not.toHaveBeenCalled();
  });

  it.each([
    ["a refused page view", () => mocked.record.mockResolvedValueOnce(false)],
    ["a page view whose storage fails", () => mocked.record.mockRejectedValueOnce(new Error("storage unavailable"))],
  ])("keeps the passive page view best-effort: 204 for %s", async (_name, arrange) => {
    arrange();
    const response = await POST(request(JSON.stringify({ storyId: STORY_ID, kind: "page_seen", chapter: 1 })));

    expect(response.status).toBe(204);
  });
});
