import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const stubs = vi.hoisted(() => ({
  send: vi.fn(),
  after: [] as Array<() => unknown>,
  cloudflareHasEmailBinding: true,
}));

vi.mock("@/src/cloudflare/env", () => ({
  cloudflareEnv: () =>
    stubs.cloudflareHasEmailBinding ? { EMAIL: { send: stubs.send } } : {},
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (callback: () => unknown) => {
      stubs.after.push(callback);
    },
  };
});

import { handleAuthRequest } from "@/app/api/auth/[...all]/route";
import { getAuth, type Auth } from "@/src/auth/server";
import { createTestDb } from "./test-db";

const ORIGIN = "http://localhost:3000";
const RESET_MESSAGE = "If there’s an account for that address, we’ll send a reset link.";
const OLD_PASSWORD = "a long enough password";
const NEW_PASSWORD = "another long enough password";
const saved = {
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  BETTER_AUTH_IP_HEADER: process.env.BETTER_AUTH_IP_HEADER,
  MAIL_FROM: process.env.MAIL_FROM,
};

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let auth: Auth;
let ipSequence = 1;
const activeLogSpies: Array<{ mockRestore: () => void }> = [];

type CallOptions = {
  body?: unknown;
  method?: string;
  ip?: string;
  origin?: string | null;
  referer?: string;
  cookie?: string;
};

async function call(path: string, options: CallOptions = {}) {
  const url = path.startsWith("http")
    ? new URL(path)
    : new URL(path.startsWith("/api/auth") ? path : `/api/auth${path}`, ORIGIN);
  const headers = new Headers();
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.origin !== null) headers.set("origin", options.origin ?? ORIGIN);
  if (options.referer) headers.set("referer", options.referer);
  if (options.cookie) headers.set("cookie", options.cookie);
  headers.set("cf-connecting-ip", options.ip ?? `10.11.${Math.floor(ipSequence / 250)}.${ipSequence++ % 250}`);

  const response = await handleAuthRequest(
    new Request(url, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    }),
    auth,
    testDb.db,
  );
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Redirect bodies are not JSON.
  }
  const sessionCookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .filter((line) => line.includes("session_token") && !line.endsWith("="))
    .join("; ");
  return { status: response.status, body, text, headers: response.headers, cookie: sessionCookie };
}

async function createAccount(email: string) {
  const response = await call("/sign-up/email", {
    body: { email, password: OLD_PASSWORD, name: "Reader" },
  });
  expect(response.status).toBe(200);
  return response;
}

async function runAfter() {
  const callbacks = stubs.after.splice(0);
  await Promise.all(callbacks.map((callback) => callback()));
}

function messageURL(): URL {
  const message = stubs.send.mock.calls.at(-1)?.[0] as { text?: string } | undefined;
  const match = message?.text?.match(/^Reset your ifstori password: (.+)$/m);
  if (!match) throw new Error("Stub did not receive the reset message.");
  return new URL(match[1]);
}

function captureLogs() {
  const calls: unknown[] = [];
  const spies = (["debug", "info", "warn", "error", "log"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args) => {
      calls.push(args);
    }),
  );
  activeLogSpies.push(...spies);
  return {
    calls,
    restore: () => {
      spies.forEach((spy) => spy.mockRestore());
      activeLogSpies.length = 0;
    },
  };
}

beforeAll(async () => {
  process.env.BETTER_AUTH_URL = ORIGIN;
  process.env.BETTER_AUTH_IP_HEADER = "cf-connecting-ip";
  process.env.MAIL_FROM = "no-reply@ifstori.website";
  testDb = await createTestDb();
  auth = getAuth(testDb.db);
});

beforeEach(() => {
  stubs.send.mockReset().mockResolvedValue({ messageId: "stubbed-message" });
  stubs.after.length = 0;
});

afterEach(() => {
  activeLogSpies.forEach((spy) => spy.mockRestore());
  activeLogSpies.length = 0;
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

describe("password reset", () => {
  it("returns the same status and copy for known and unknown addresses, without waiting for delivery", async () => {
    await createAccount("registered@example.com");
    const unknown = await call("/request-password-reset", {
      body: { email: "not-registered@example.com" },
      ip: "10.30.0.1",
    });
    const known = await call("/request-password-reset", {
      body: { email: "registered@example.com" },
      ip: "10.30.0.2",
    });

    expect(unknown.status).toBe(200);
    expect(known.status).toBe(200);
    expect(known.text).toBe(unknown.text);
    expect(known.body).toEqual({ status: true, message: RESET_MESSAGE });
    expect(stubs.after).toHaveLength(1);
    expect(stubs.send).not.toHaveBeenCalled();
    await runAfter();
    expect(stubs.send).toHaveBeenCalledTimes(1);
  });

  it("keeps the response identical when a deferred send fails or reaches its deadline", async () => {
    await createAccount("delivery@example.com");
    const logs = captureLogs();
    const unknown = await call("/request-password-reset", {
      body: { email: "missing@example.com" },
      ip: "10.31.0.1",
    });

    stubs.send.mockRejectedValueOnce(new Error("provider detail containing private data"));
    const failed = await call("/request-password-reset", {
      body: { email: "delivery@example.com" },
      ip: "10.31.0.2",
    });
    expect(failed.text).toBe(unknown.text);
    await expect(runAfter()).resolves.toBeUndefined();
    const failedURL = messageURL();

    stubs.send.mockImplementationOnce(() => new Promise(() => {}));
    const timedOut = await call("/request-password-reset", {
      body: { email: "delivery@example.com" },
      ip: "10.31.0.3",
    });
    expect(timedOut.text).toBe(unknown.text);

    vi.useFakeTimers();
    const sending = runAfter();
    const timeoutURL = messageURL();
    await vi.advanceTimersByTimeAsync(10_001);
    await expect(sending).resolves.toBeUndefined();
    vi.useRealTimers();

    expect(JSON.stringify(logs.calls)).not.toContain("delivery@example.com");
    expect(JSON.stringify(logs.calls)).not.toContain(failedURL.href);
    expect(JSON.stringify(logs.calls)).not.toContain(timeoutURL.href);
    expect(JSON.stringify(logs.calls)).not.toContain("provider detail");
    logs.restore();
  });

  it("keeps response timing close across twenty interleaved known and unknown requests", async () => {
    await createAccount("timing@example.com");
    stubs.send.mockClear();
    stubs.send.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ messageId: "delayed-stub" }), 20);
        }),
    );

    const differences: number[] = [];
    let delivered = 0;
    for (let index = 0; index < 20; index += 1) {
      const pair = index % 2 === 0 ? ["unknown", "known"] : ["known", "unknown"];
      const elapsed: Record<string, number> = {};

      for (const kind of pair) {
        const start = performance.now();
        const response = await call("/request-password-reset", {
          body: { email: kind === "known" ? "timing@example.com" : "missing-timing@example.com" },
          ip: `10.35.0.${index * 2 + (kind === pair[0] ? 1 : 2)}`,
        });
        elapsed[kind] = performance.now() - start;
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ status: true, message: RESET_MESSAGE });
      }

      expect(stubs.send).not.toHaveBeenCalled();
      expect(stubs.after).toHaveLength(1);
      differences.push(Math.abs(elapsed.known - elapsed.unknown));
      await runAfter();
      expect(stubs.send).toHaveBeenCalledTimes(1);
      delivered += stubs.send.mock.calls.length;
      stubs.send.mockClear();
    }

    differences.sort((left, right) => left - right);
    const medianDifference = (differences[9] + differences[10]) / 2;
    expect(medianDifference).toBeLessThanOrEqual(250);
    expect(delivered).toBe(20);
  });

  it("pins hostile callback fields and preview destinations to the trusted reset page", async () => {
    await createAccount("redirect@example.com");
    const logs = captureLogs();
    const hostile = "https://attacker.example/collect?reset=private";
    const requested = await call(
      `/request-password-reset/?callbackURL=${encodeURIComponent(hostile)}&errorCallbackURL=${encodeURIComponent(hostile)}`,
      {
        body: {
          email: "redirect@example.com",
          redirectTo: hostile,
          callbackURL: hostile,
          errorCallbackURL: hostile,
          newUserCallbackURL: hostile,
        },
        ip: "10.32.0.1",
      },
    );
    expect(requested.status).toBe(200);
    await runAfter();
    const mail = stubs.send.mock.calls[0][0] as { html: string; text: string; to: string; from: string; subject: string };
    const link = messageURL();
    expect(link.origin).toBe(ORIGIN);
    expect(link.searchParams.get("callbackURL")).toBe(`${ORIGIN}/sign-in/reset-password`);
    expect(mail.to).toBe("redirect@example.com");
    expect(mail.from).toBe("no-reply@ifstori.website");
    expect(mail.subject).toBe("Reset your ifstori password");
    expect(mail.text.match(/https?:\/\/\S+/g)).toHaveLength(1);
    expect(mail.html.match(/href=/g)).toHaveLength(1);
    expect(mail.text).toContain("If you didn’t request this, ignore this email.");

    const hostilePreview = new URL(link);
    hostilePreview.pathname += "/";
    hostilePreview.searchParams.set("callbackURL", hostile);
    hostilePreview.searchParams.set("errorCallbackURL", hostile);
    const preview = await call(hostilePreview.href, { ip: "10.32.0.2" });
    const location = new URL(preview.headers.get("location") ?? "");
    expect(preview.status).toBe(302);
    expect(location.origin).toBe(ORIGIN);
    expect(location.pathname).toBe("/sign-in/reset-password");
    expect(location.searchParams.get("token")).toBe(link.pathname.split("/").at(-1));
    expect(location.search).not.toContain("attacker");

    const signedIn = await call("/sign-in/email", {
      body: { email: "redirect@example.com", password: OLD_PASSWORD },
      ip: "10.32.0.3",
    });
    const hostileReferer = await call("/request-password-reset", {
      body: { email: "redirect@example.com", redirectTo: hostile },
      origin: null,
      referer: hostile,
      cookie: signedIn.cookie,
      ip: "10.32.0.4",
    });
    expect(hostileReferer.status).toBe(403);

    const captured = JSON.stringify(logs.calls);
    expect(captured).not.toContain(hostile);
    expect(captured).not.toContain("redirect@example.com");
    expect(captured).not.toContain(link.href);
    expect(captured).not.toContain(link.pathname.split("/").at(-1));
    expect(captured).toContain("Authentication origin or callback rejected");
    logs.restore();
  });

  it("does not consume a token on preview, rejects reuse, and revokes sessions for protected operations", async () => {
    await createAccount("replay@example.com");
    const signedIn = await call("/sign-in/email", {
      body: { email: "replay@example.com", password: OLD_PASSWORD },
      ip: "10.33.0.1",
    });
    expect(signedIn.status).toBe(200);

    const requested = await call("/request-password-reset", {
      body: { email: "replay@example.com" },
      ip: "10.33.0.2",
    });
    expect(requested.body).toEqual({ status: true, message: RESET_MESSAGE });
    await runAfter();
    const link = messageURL();
    const token = link.pathname.split("/").at(-1);
    if (!token) throw new Error("Reset link did not include a token.");

    const preview = await call(link.href, { ip: "10.33.0.3" });
    expect(preview.status).toBe(302);
    expect(new URL(preview.headers.get("location") ?? "").searchParams.get("token")).toBe(token);

    const reset = await call("/reset-password", {
      body: { newPassword: NEW_PASSWORD, token, callbackURL: "https://attacker.example/" },
      ip: "10.33.0.4",
    });
    expect(reset.status).toBe(200);

    const staleProtectedOperation = await call("/change-password", {
      body: { currentPassword: OLD_PASSWORD, newPassword: "yet another long password" },
      cookie: signedIn.cookie,
      ip: "10.33.0.5",
    });
    expect(staleProtectedOperation.status).toBe(401);

    const replay = await call("/reset-password", {
      body: { newPassword: "a third long enough password", token },
      ip: "10.33.0.6",
    });
    expect(replay.status).toBe(400);
    expect((await call("/sign-in/email", {
      body: { email: "replay@example.com", password: NEW_PASSWORD },
      ip: "10.33.0.7",
    })).status).toBe(200);
    // Receiving a reset link proves nothing about the address: it is not the verification the ready email needs.
    const account = await testDb.db.selectFrom("auth_user").select("email_verified").where("email", "=", "replay@example.com").executeTakeFirstOrThrow();
    expect(account.email_verified).toBe(false);
  });

  it("rejects an expired token on preview and reset POST", async () => {
    await createAccount("expired@example.com");
    await call("/request-password-reset", {
      body: { email: "expired@example.com" },
      ip: "10.33.1.1",
    });
    await runAfter();
    const link = messageURL();
    const token = link.pathname.split("/").at(-1);
    if (!token) throw new Error("Reset link did not include a token.");

    await testDb.db
      .updateTable("auth_verification")
      .set({ expires_at: new Date(Date.now() - 1_000) })
      .where("identifier", "=", `reset-password:${token}`)
      .executeTakeFirst();

    const preview = await call(link.href, { ip: "10.33.1.2" });
    expect(preview.status).toBe(302);
    const destination = new URL(preview.headers.get("location") ?? "");
    expect(destination.pathname).toBe("/sign-in/reset-password");
    expect(destination.searchParams.get("error")).toBe("INVALID_TOKEN");

    const reset = await call("/reset-password", {
      body: { newPassword: NEW_PASSWORD, token },
      ip: "10.33.1.3",
    });
    expect(reset.status).toBe(400);
  });

  it("limits requests and reset POSTs per IP, and shares a token-free preview bucket", async () => {
    const requestIP = "10.34.0.1";
    for (let index = 0; index < 3; index += 1) {
      expect((await call("/request-password-reset", {
        body: { email: "unknown-limit@example.com" },
        ip: requestIP,
      })).status).toBe(200);
    }
    expect((await call("/request-password-reset", {
      body: { email: "unknown-limit@example.com" },
      ip: requestIP,
    })).status).toBe(429);

    const resetIP = "10.34.0.2";
    for (let index = 0; index < 5; index += 1) {
      expect((await call("/reset-password", {
        body: { newPassword: NEW_PASSWORD, token: `invalid-token-${index}` },
        ip: resetIP,
      })).status).toBe(400);
    }
    expect((await call("/reset-password", {
      body: { newPassword: NEW_PASSWORD, token: "another-invalid-token" },
      ip: resetIP,
    })).status).toBe(429);

    const previewIP = "10.34.0.3";
    await call(`/reset-password/${"a".repeat(24)}?callbackURL=${encodeURIComponent(ORIGIN)}`, {
      method: "GET",
      ip: previewIP,
    });
    await call(`/reset-password/${"b".repeat(24)}?callbackURL=${encodeURIComponent(ORIGIN)}`, {
      method: "GET",
      ip: previewIP,
    });
    const previewRows = await testDb.db
      .selectFrom("auth_rate_limit")
      .select(["key", "count"])
      .where("key", "like", "password-reset-preview:%")
      .execute();
    expect(previewRows).toContainEqual({ key: `password-reset-preview:${previewIP}`, count: 2 });
    expect(JSON.stringify(previewRows)).not.toContain("aaaaaaaa");
    expect(JSON.stringify(previewRows)).not.toContain("bbbbbbbb");
  });

  it("disables reset request, reset POST, and preview when mail configuration is missing", async () => {
    await createAccount("configuration-gate@example.com");
    const verificationRows = await testDb.db.selectFrom("auth_verification").select("id").execute();
    const mailFrom = process.env.MAIL_FROM;
    const cloudflareHasEmailBinding = stubs.cloudflareHasEmailBinding;
    const token = "c".repeat(24);

    const expectRoutesUnavailable = async (ipRange: number) => {
      const responses = await Promise.all([
        call("/request-password-reset", {
          body: { email: "configuration-gate@example.com" },
          ip: `10.36.${ipRange}.1`,
        }),
        call("/reset-password", {
          body: { newPassword: NEW_PASSWORD, token },
          ip: `10.36.${ipRange}.2`,
        }),
        call(`/reset-password/${token}?callbackURL=${encodeURIComponent(ORIGIN)}`, {
          method: "GET",
          ip: `10.36.${ipRange}.3`,
        }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([404, 404, 404]);
      expect(await testDb.db.selectFrom("auth_verification").select("id").execute()).toEqual(verificationRows);
      expect(stubs.after).toHaveLength(0);
      expect(stubs.send).not.toHaveBeenCalled();
    };

    try {
      delete process.env.MAIL_FROM;
      await expectRoutesUnavailable(0);

      process.env.MAIL_FROM = mailFrom;
      stubs.cloudflareHasEmailBinding = false;
      await expectRoutesUnavailable(1);
    } finally {
      if (mailFrom === undefined) delete process.env.MAIL_FROM;
      else process.env.MAIL_FROM = mailFrom;
      stubs.cloudflareHasEmailBinding = cloudflareHasEmailBinding;
    }
  });
});
