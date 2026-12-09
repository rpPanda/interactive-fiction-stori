// The site sign-in gate in proxy.ts: with SITE_SIGNIN_REQUIRED on, a request needs a session that exists, not merely a cookie.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { getAuth } from "@/src/auth/server";
import { createTestDb } from "./test-db";
import { signIn, signUp } from "./auth-helpers";

const PASSWORD = "a long enough password";
const saved = { DATABASE_URL: process.env.DATABASE_URL, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL, SITE_SIGNIN_REQUIRED: process.env.SITE_SIGNIN_REQUIRED, WORLD_EDITING: process.env.WORLD_EDITING };

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let cookie: string;

const request = (path: string, init: { method?: string; cookie?: string } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, { method: init.method, headers: init.cookie ? { cookie: init.cookie } : {} });

/** What the proxy did: let the request through, sent it to sign in (with where to), refused it, or answered 404. */
async function outcome(req: NextRequest) {
  const response = await proxy(req);
  if (response.headers.get("x-middleware-rewrite")) return { kind: "rewrite", status: response.status };
  if (response.headers.get("x-middleware-next")) return { kind: "next" };
  const location = response.headers.get("location");
  return location ? { kind: "redirect", to: new URL(location).pathname + new URL(location).search } : { kind: "refused", status: response.status };
}

beforeAll(async () => {
  testDb = await createTestDb();
  process.env.DATABASE_URL = testDb.url;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.WORLD_EDITING = "on";
  const auth = getAuth();
  await signUp(auth, { email: "reader@example.com", password: PASSWORD, name: "Reader" });
  cookie = (await signIn(auth, "reader@example.com", PASSWORD)).cookie;
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

describe("with the sign-in gate on", () => {
  beforeAll(() => void (process.env.SITE_SIGNIN_REQUIRED = "on"));

  it("sends a page request without a session to sign in, and back to where it was going", async () => {
    expect(await outcome(request("/worlds"))).toEqual({ kind: "redirect", to: "/sign-in?next=%2Fworlds" });
    expect(await outcome(request("/t/some-title?x=1&_rsc=abc"))).toEqual({ kind: "redirect", to: "/sign-in?next=%2Ft%2Fsome-title%3Fx%3D1" });
    expect(await outcome(request("/"))).toEqual({ kind: "redirect", to: "/sign-in?next=%2F" });
  });

  it("answers a server action, or any write, without a session with 401, not a page", async () => {
    expect(await outcome(request("/worlds", { method: "POST" }))).toEqual({ kind: "refused", status: 401 });
  });

  it("lets through the sign-in pages, the auth API, and the worker route", async () => {
    for (const open of ["/sign-in", "/sign-up", "/sign-in/", "/api/auth/get-session", "/internal/work"]) {
      expect(await outcome(request(open)), open).toEqual({ kind: "next" });
    }
    // The prefix is a path segment, not a string prefix.
    expect((await outcome(request("/sign-in-now"))).kind).toBe("redirect");
    expect((await outcome(request("/internalx"))).kind).toBe("redirect");
  });

  it("lets a request through that carries a session, and checks the session is real", async () => {
    expect(await outcome(request("/worlds", { cookie }))).toEqual({ kind: "next" });
    expect((await outcome(request("/worlds", { cookie: "better-auth.session_token=forged.token" }))).kind).toBe("redirect");
    expect((await outcome(request("/worlds", { cookie: "other=1" }))).kind).toBe("redirect");

    await testDb.db.deleteFrom("auth_session").execute();
    expect((await outcome(request("/worlds", { cookie }))).kind).toBe("redirect");
  });

  it("still answers 404 for the author's pages when editing is off, as before", async () => {
    process.env.WORLD_EDITING = "off";
    expect(await outcome(request("/worlds/new"))).toEqual({ kind: "rewrite", status: 404 });
    expect(await outcome(request("/worlds/reading/x"))).toEqual({ kind: "rewrite", status: 404 });
    process.env.WORLD_EDITING = "on";
    expect((await outcome(request("/worlds/new"))).kind).toBe("redirect");
  });
});

describe("with the sign-in gate off", () => {
  beforeAll(() => void delete process.env.SITE_SIGNIN_REQUIRED);

  it("lets everything through, signed in or not", async () => {
    expect(await outcome(request("/worlds"))).toEqual({ kind: "next" });
    expect(await outcome(request("/t/some-title"))).toEqual({ kind: "next" });
    expect(await outcome(request("/worlds", { method: "POST" }))).toEqual({ kind: "next" });
  });

  it("still keeps the author's pages for where editing is on", async () => {
    process.env.WORLD_EDITING = "off";
    expect(await outcome(request("/worlds/new/x"))).toEqual({ kind: "rewrite", status: 404 });
    expect((await outcome(request("/worlds/new/x"))).kind).toBe("rewrite");
    process.env.WORLD_EDITING = "on";
    expect(await outcome(request("/worlds/new/x"))).toEqual({ kind: "next" });
  });
});
