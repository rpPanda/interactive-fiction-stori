import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "./test-db";
import { signIn } from "./auth-helpers";

// A request's cookies, standing in for next/headers; `renderOnly` makes writes fail the way they do while rendering.
const request = vi.hoisted(() => ({ jar: new Map<string, string>(), renderOnly: false }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (request.jar.has(name) ? { name, value: request.jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      if (request.renderOnly) throw new Error("Cookies can only be modified in a Server Action or Route Handler.");
      request.jar.set(name, value);
    },
    delete: (name: string) => void request.jar.delete(name),
  }),
  headers: async () => new Headers({ cookie: [...request.jar].map(([name, value]) => `${name}=${value}`).join("; ") }),
}));

const PASSWORD = "a long enough password";
const saved = { BETTER_AUTH_URL: process.env.BETTER_AUTH_URL, SITE_KEY_ALLOWLIST: process.env.SITE_KEY_ALLOWLIST, DATABASE_URL: process.env.DATABASE_URL };

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let currentReader: typeof import("@/src/identity/reader").currentReader;
let anonymousReaderId: typeof import("@/src/identity/reader").anonymousReaderId;
let signInAs: (email: string, role: "user" | "admin") => Promise<void>;

beforeAll(async () => {
  testDb = await createTestDb();
  process.env.DATABASE_URL = testDb.url;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.SITE_KEY_ALLOWLIST = "Friend@Example.com";
  const { getAuth } = await import("@/src/auth/server");
  const { createReservedUser } = await import("@/src/auth/users");
  ({ currentReader, anonymousReaderId } = await import("@/src/identity/reader"));
  signInAs = async (email, role) => {
    await createReservedUser({ email, password: PASSWORD, role });
    const inn = await signIn(getAuth(), email, PASSWORD);
    for (const pair of inn.cookie.split("; ")) request.jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  };
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

beforeEach(() => {
  request.jar.clear();
  request.renderOnly = false;
});

describe("the current reader", () => {
  it("is nobody until asked to make an anonymous reader, and ignores a cookie that is not one of ours", async () => {
    expect(await currentReader()).toBeNull();
    for (const bad of ["anon_123", "anon_" + "G".repeat(32), "user_" + "a".repeat(32), "anon_" + "a".repeat(33)]) {
      request.jar.set("eoo_reader", bad);
      expect(await currentReader()).toBeNull();
      expect(await anonymousReaderId()).toBeNull();
    }

    request.jar.clear();
    const made = await currentReader({ create: true });
    expect(made).toMatchObject({ kind: "anonymous", isOwner: false, canBuildOnSiteKeys: false });
    expect(made?.id).toMatch(/^anon_[0-9a-f]{32}$/);
    expect(request.jar.get("eoo_reader")).toBe(made?.id);
    expect(await currentReader()).toEqual(made);
  });

  it("returns null instead of throwing when a cookie cannot be set while rendering", async () => {
    request.renderOnly = true;
    expect(await currentReader({ create: true })).toBeNull();
  });

  it("puts a signed-in user ahead of the anonymous cookie, and reads the owner and the allowlist from the account", async () => {
    request.jar.set("eoo_reader", "anon_" + "a".repeat(32));

    await signInAs("plain@example.com", "user");
    const plain = await currentReader({ create: true });
    expect(plain).toMatchObject({ kind: "user", isOwner: false, canBuildOnSiteKeys: false });
    expect(plain?.id).not.toMatch(/^anon_/);
    expect(await anonymousReaderId()).toBe("anon_" + "a".repeat(32));

    request.jar.clear();
    await signInAs("friend@example.com", "user");
    expect(await currentReader()).toMatchObject({ kind: "user", isOwner: false, canBuildOnSiteKeys: true });

    request.jar.clear();
    await signInAs("boss@example.com", "admin");
    expect(await currentReader()).toMatchObject({ kind: "user", isOwner: true, canBuildOnSiteKeys: true });
  });

  it("does not trust a forged session cookie", async () => {
    request.jar.set("better-auth.session_token", "forged.token");
    expect(await currentReader()).toBeNull();
  });
});
