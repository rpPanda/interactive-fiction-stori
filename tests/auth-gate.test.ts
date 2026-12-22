// The site sign-in gate in proxy.ts: with SITE_SIGNIN_REQUIRED on, a request needs a session cookie with Better Auth's genuine signature.
import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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

/** Better Auth's cookie signature: base64 of HMAC-SHA256 over the token. */
async function sign(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)))));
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
    expect(await outcome(request("/t/some-title/read?x=1&_rsc=abc"))).toEqual({ kind: "redirect", to: "/sign-in?next=%2Ft%2Fsome-title%2Fread%3Fx%3D1" });
  });

  it("answers a server action, or any write, without a session with 401, not a page", async () => {
    expect(await outcome(request("/worlds", { method: "POST" }))).toEqual({ kind: "refused", status: 401 });
  });

  it("admits only GET and HEAD on one edition address, with no-store, not a subtree or a write", async () => {
    const address = "A".repeat(22);
    for (const method of ["GET", "HEAD"]) {
      const response = await proxy(request(`/e/${address}`, { method }));
      expect(response.headers.get("x-middleware-next"), method).toBe("1");
      expect(response.headers.get("cache-control"), method).toBe("private, no-store");
    }
    expect(await outcome(request(`/e/${address}`, { method: "POST" }))).toEqual({ kind: "refused", status: 401 });
    expect((await outcome(request(`/e/${address}/first`))).kind).toBe("redirect");
    expect((await outcome(request("/e/"))).kind).toBe("redirect");
  });

  it("lets through the sign-in pages, the invitation page, the auth API, and the worker route", async () => {
    for (const open of ["/sign-in", "/sign-up", "/sign-in/", "/invite/a-token", "/api/auth/get-session", "/internal/work"]) {
      expect(await outcome(request(open)), open).toEqual({ kind: "next" });
    }
    // The prefix is a path segment, not a string prefix.
    expect((await outcome(request("/sign-in-now"))).kind).toBe("redirect");
    expect((await outcome(request("/internalx"))).kind).toBe("redirect");
  });

  it("lets a search engine read robots.txt and sitemap.xml by GET or HEAD, at exactly those paths", async () => {
    for (const path of ["/robots.txt", "/sitemap.xml"]) {
      for (const method of ["GET", "HEAD"]) expect(await outcome(request(path, { method })), `${method} ${path}`).toEqual({ kind: "next" });
    }
    expect((await outcome(request("/robots.txt-x"))).kind).toBe("redirect");
    expect((await outcome(request("/sitemap.xml/x"))).kind).toBe("redirect");
    expect(await outcome(request("/sitemap.xml", { method: "POST" }))).toEqual({ kind: "refused", status: 401 });
  });

  it("lets a visitor with no session read the privacy notice by GET or HEAD, at exactly that path", async () => {
    for (const method of ["GET", "HEAD"]) expect(await outcome(request("/privacy", { method })), method).toEqual({ kind: "next" });
    expect((await outcome(request("/privacy/x"))).kind).toBe("redirect");
    expect((await outcome(request("/privacy-x"))).kind).toBe("redirect");
    expect(await outcome(request("/privacy", { method: "POST" }))).toEqual({ kind: "refused", status: 401 });
  });

  it("lets a request through that carries a genuinely signed session cookie", async () => {
    expect(await outcome(request("/worlds", { cookie }))).toEqual({ kind: "next" });
    expect(await outcome(request("/worlds", { cookie, method: "POST" }))).toEqual({ kind: "next" });
  });

  it("refuses forged, other-secret, unsigned and garbled cookies: a redirect for a page, 401 for a write", async () => {
    const value = decodeURIComponent(cookie.split("=").slice(1).join("="));
    const token = value.slice(0, value.lastIndexOf("."));
    const genuineSignature = value.slice(value.lastIndexOf(".") + 1);
    const bad = {
      forged: "better-auth.session_token=forged.token",
      "forged signature": `better-auth.session_token=${encodeURIComponent(`${token}.${"A".repeat(43)}=`)}`,
      "other secret": `better-auth.session_token=${encodeURIComponent(`${token}.${await sign(token, "some other secret, 32 characters long")}`)}`,
      "another token, genuine signature": `better-auth.session_token=${encodeURIComponent(`${token}x.${genuineSignature}`)}`,
      unsigned: `better-auth.session_token=${token}`,
      garbled: "better-auth.session_token=%E0%A4%A",
      empty: "better-auth.session_token=",
      "no cookie of the name": "other=1",
    };
    for (const [name, value] of Object.entries(bad)) {
      expect((await outcome(request("/worlds", { cookie: value }))).kind, name).toBe("redirect");
      expect(await outcome(request("/worlds", { cookie: value, method: "POST" })), name).toEqual({ kind: "refused", status: 401 });
    }
  });

  it("accepts the same cookie under the https name, and refuses it with the secret unset in production", async () => {
    expect((await outcome(request("/worlds", { cookie: `__Secure-${cookie}` }))).kind).toBe("next");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    try {
      expect((await outcome(request("/worlds", { cookie }))).kind).toBe("redirect");
    } finally {
      vi.unstubAllEnvs();
    }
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

// On Cloudflare Workers (OpenNext) the bundled proxy is wrapped as `await (await Promise.resolve().then(() => __toESM(require_middleware()))).default`.
// If proxy.ts imports anything that touches pg or Better Auth, Turbopack makes it an async module (it awaits an external import
// of pg), and that wrapper fails every request with "Promise.prototype.then called on incompatible receiver". Keep it import-free.
describe("proxy.ts on Workers", () => {
  const root = path.resolve(__dirname, "..");
  const FORBIDDEN = [/^pg(\/|$)/, /^kysely(\/|$)/, /^better-auth(\/|$)/, /^@\/src\/db(\/|$)/, /^@\/src\/auth\/server$/, /^@\/src\/auth\/session$/];

  function importsOf(file: string): string[] {
    const source = readFileSync(file, "utf8");
    return [...source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  }

  function resolveLocal(from: string, spec: string): string | null {
    const base = spec.startsWith("@/") ? path.join(root, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
    if (!base) return null;
    return [".ts", ".tsx", "/index.ts", ""].map((ext) => base + ext).find((candidate) => /\.tsx?$/.test(candidate) && readExists(candidate)) ?? null;
  }

  const readExists = (file: string) => {
    try {
      readFileSync(file);
      return true;
    } catch {
      return false;
    }
  };

  it("imports, directly or through its own files, nothing that touches pg, kysely, Better Auth or the database", () => {
    const seen = new Set<string>();
    const found: string[] = [];
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const spec of importsOf(file)) {
        if (FORBIDDEN.some((pattern) => pattern.test(spec))) found.push(`${path.relative(root, file)} imports ${spec}`);
        const local = resolveLocal(file, spec);
        if (local) visit(local);
      }
    };
    visit(path.join(root, "proxy.ts"));
    expect(found).toEqual([]);
    expect(seen.size).toBeGreaterThan(3);
  });
});
