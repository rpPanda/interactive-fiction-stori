import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "kysely";
import { getAuth, type Auth } from "@/src/auth/server";
import { anonymousIdFromCookieHeader } from "@/src/identity/anonymous-id";
import { createTestDb } from "./test-db";
import { ORIGIN } from "./auth-helpers";

// The BYOK mover is a stub in this branch; a spy stands in so the test sees how the sign-in hook calls it.
const mover = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/src/keys/store", () => ({
  hasReaderKey: async () => false,
  moveReaderKeys: (...args: unknown[]) => mover.fn(...args),
}));

const PASSWORD = "a long enough password";
const ANON = `anon_${"a".repeat(32)}`;
const saved = { BETTER_AUTH_URL: process.env.BETTER_AUTH_URL };

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let auth: Auth;
let hits = 0;

/** A request to Better Auth with the raw Set-Cookie lines, which the shared helper drops when a cookie is cleared. */
async function request(path: string, body: unknown, cookie?: string) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": `10.9.${Math.floor(++hits / 250)}.${hits % 250}`, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }),
  );
  const text = await response.text();
  const setCookies = response.headers.getSetCookie();
  const session = setCookies.map((line) => line.split(";")[0]).filter((pair) => !pair.endsWith("=") && pair.includes("session_token")).join("; ");
  return { status: response.status, body: text ? JSON.parse(text) : null, setCookies, session };
}

const readerCookie = (r: { setCookies: string[] }) => r.setCookies.find((line) => line.startsWith("eoo_reader="));
let n = 0;
const signUp = (cookie?: string) => request("/sign-up/email", { email: `reader${++n}@example.com`, password: PASSWORD, name: "Reader" }, cookie);

beforeAll(async () => {
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  testDb = await createTestDb();
  auth = getAuth(testDb.db);
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

beforeEach(() => {
  mover.fn.mockReset();
  mover.fn.mockResolvedValue(undefined);
});

describe("the anonymous cookie parser", () => {
  it("takes exactly one well-formed eoo_reader cookie", () => {
    expect(anonymousIdFromCookieHeader(`a=b; eoo_reader=${ANON}; c=d`)).toBe(ANON);
    for (const bad of [null, "", "eoo_reader=anon_123", `eoo_reader=${ANON}x`, `eoo_reader=${ANON}; eoo_reader=${ANON}`, `xeoo_reader=${ANON}`, `eoo_reader=user_${"a".repeat(32)}`]) {
      expect(anonymousIdFromCookieHeader(bad)).toBeNull();
    }
  });
});

describe("the anonymous reader's server rows move at sign-up and sign-in", () => {
  it("moves once inside one transaction at sign-up, clears the cookie, and does not run again without the cookie", async () => {
    const up = await signUp(`eoo_reader=${ANON}`);
    expect(up.status).toBe(200);
    expect(mover.fn).toHaveBeenCalledTimes(1);
    const [trx, from, to] = mover.fn.mock.calls[0];
    expect(trx.isTransaction).toBe(true);
    expect([from, to]).toEqual([ANON, up.body.user.id]);

    const cleared = readerCookie(up);
    expect(cleared).toMatch(/Max-Age=0/i);
    expect(cleared).toMatch(/Path=\//);
    expect(cleared).toMatch(/HttpOnly/i);
    expect(cleared).toMatch(/SameSite=Lax/i);

    // The browser dropped it, so the next sign-in carries no cookie.
    const email = up.body.user.email;
    const again = await request("/sign-in/email", { email, password: PASSWORD });
    expect(again.status).toBe(200);
    expect(mover.fn).toHaveBeenCalledTimes(1);
    expect(readerCookie(again)).toBeUndefined();
  });

  it("moves at sign-in too, with the account's id, and a failed sign-in moves nothing", async () => {
    const up = await signUp();
    expect(mover.fn).not.toHaveBeenCalled();
    const email = up.body.user.email;

    expect((await request("/sign-in/email", { email, password: "not the password" }, `eoo_reader=${ANON}`)).status).toBe(401);
    expect(mover.fn).not.toHaveBeenCalled();

    const inn = await request("/sign-in/email", { email, password: PASSWORD }, `eoo_reader=${ANON}`);
    expect(inn.status).toBe(200);
    expect(mover.fn).toHaveBeenCalledTimes(1);
    expect(mover.fn.mock.calls[0].slice(1)).toEqual([ANON, up.body.user.id]);
    expect(readerCookie(inn)).toMatch(/Max-Age=0/i);
  });

  it("does nothing for a cookie that is not an anonymous id of ours", async () => {
    for (const bad of ["eoo_reader=anon_123", `eoo_reader=user_${"a".repeat(32)}`, `eoo_reader=${ANON}; eoo_reader=${ANON}`]) {
      const up = await signUp(bad);
      expect(up.status).toBe(200);
      expect(readerCookie(up)).toBeUndefined();
    }
    expect(mover.fn).not.toHaveBeenCalled();
  });

  it("signs in anyway and keeps the cookie when the move fails, rolling back what the mover had written", async () => {
    const inn = await signUp();
    const userId: string = inn.body.user.id;
    mover.fn.mockImplementation(async (trx: typeof testDb.db, _from: string, to: string) => {
      await trx.insertInto("reader_store").values({ user_id: to, key: "eoo:current", value: "half-moved" }).execute();
      throw new Error("master key changed");
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const again = await request("/sign-in/email", { email: inn.body.user.email, password: PASSWORD }, `eoo_reader=${ANON}`);
    expect(again.status).toBe(200);
    expect(again.session).toContain("session_token");
    expect(readerCookie(again)).toBeUndefined();
    expect(mover.fn).toHaveBeenCalledTimes(1);
    expect(await testDb.db.selectFrom("reader_store").select(sql<string>`count(*)`.as("n")).where("user_id", "=", userId).executeTakeFirstOrThrow()).toEqual({ n: "0" });

    // Only the account id and the outcome are logged, never the cookie's id or the error's words.
    const lines = JSON.stringify(logged.mock.calls);
    expect(lines).toContain(userId);
    expect(lines).not.toContain(ANON);
    expect(lines).not.toContain("master key");
    logged.mockRestore();

    // A later sign-in with the cookie retries.
    mover.fn.mockReset();
    mover.fn.mockResolvedValue(undefined);
    const retry = await request("/sign-in/email", { email: inn.body.user.email, password: PASSWORD }, `eoo_reader=${ANON}`);
    expect(mover.fn).toHaveBeenCalledTimes(1);
    expect(readerCookie(retry)).toMatch(/Max-Age=0/i);
  });
});
