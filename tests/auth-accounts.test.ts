import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAuth, SIGNUP_CLOSED_MESSAGE, type Auth } from "@/src/auth/server";
import { createUser, resetPassword } from "@/src/auth/users";
import { createTestDb } from "./test-db";
import { call, signIn, signUp } from "./auth-helpers";

const PASSWORD = "a long enough password";
const saved = { BETTER_AUTH_URL: process.env.BETTER_AUTH_URL, SIGNUP: process.env.SIGNUP };

let auth: Auth;
let testDb: Awaited<ReturnType<typeof createTestDb>>;

const rights = (email: string) => testDb.db.selectFrom("auth_user").select(["role", "site_keys"]).where("email", "=", email).executeTakeFirst();

beforeAll(async () => {
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  delete process.env.SIGNUP;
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

describe("accounts", () => {
  it("signs up, signs in, shows the session, and signs out for good", async () => {
    const up = await signUp(auth, { email: "Reader@Example.com", password: PASSWORD, name: "Reader" });
    expect(up.status).toBe(200);
    expect(up.body.user.email).toBe("reader@example.com");

    const inn = await signIn(auth, "reader@example.com", PASSWORD);
    expect(inn.status).toBe(200);

    const seen = await call(auth, "/get-session", { cookie: inn.cookie });
    expect(seen.body.user).toMatchObject({ email: "reader@example.com", name: "Reader", role: "reader", siteKeys: false });

    expect((await call(auth, "/sign-out", { body: {}, cookie: inn.cookie })).status).toBe(200);
    expect((await call(auth, "/get-session", { cookie: inn.cookie })).body).toBeNull();
  });

  it("refuses a wrong password and a second account for the same address in any case", async () => {
    expect((await signIn(auth, "reader@example.com", "not the password")).status).toBe(401);
    const again = await signUp(auth, { email: "READER@example.com", password: PASSWORD, name: "Again" });
    expect(again.status).toBeGreaterThanOrEqual(400);
    const rows = await testDb.db.selectFrom("auth_user").select("id").execute();
    expect(rows).toHaveLength(1);
  });

  it("grants nothing at sign-up, whatever the address or the body says", async () => {
    // The address of an owner, and a body that asks for rights: neither changes what the new account may do.
    const owner = await signUp(auth, { email: "owner@example.com", password: PASSWORD, name: "Owner" });
    expect(owner.status).toBe(200);
    expect(await rights("owner@example.com")).toEqual({ role: "reader", site_keys: false });

    const sneaky = await signUp(auth, { email: "sneaky@example.com", password: PASSWORD, name: "Sneaky", role: "superadmin", siteKeys: true, site_keys: true });
    expect(sneaky.body.user).toMatchObject({ role: "reader", siteKeys: false });
    expect(await rights("sneaky@example.com")).toEqual({ role: "reader", site_keys: false });
  });

  it("makes an account with rights by script, and refuses a second one for the address", async () => {
    await createUser({ email: "Boss@Example.com", password: PASSWORD, role: "superadmin" }, auth);
    await createUser({ email: "friend@example.com", password: PASSWORD, siteKeys: true }, auth);
    expect(await rights("boss@example.com")).toEqual({ role: "superadmin", site_keys: false });
    expect(await rights("friend@example.com")).toEqual({ role: "reader", site_keys: true });

    const inn = await signIn(auth, "boss@example.com", PASSWORD);
    expect(inn.status).toBe(200);
    expect((await call(auth, "/get-session", { cookie: inn.cookie })).body.user.role).toBe("superadmin");
    await expect(createUser({ email: "boss@example.com", password: PASSWORD }, auth)).rejects.toThrow(/already/);
  });

  it("closes web sign-up with SIGNUP=off while the script still makes accounts", async () => {
    process.env.SIGNUP = "off";
    try {
      const up = await signUp(auth, { email: "late@example.com", password: PASSWORD, name: "Late" });
      expect(up.status).toBe(403);
      expect(up.body.message).toBe(SIGNUP_CLOSED_MESSAGE);
      expect(await rights("late@example.com")).toBeUndefined();

      await createUser({ email: "late@example.com", password: PASSWORD }, auth);
      expect((await signIn(auth, "late@example.com", PASSWORD)).status).toBe(200);
    } finally {
      delete process.env.SIGNUP;
    }
  });

  it("resets a password and signs the account out everywhere", async () => {
    const inn = await signIn(auth, "boss@example.com", PASSWORD);
    await resetPassword({ email: "boss@example.com", password: "a brand new password" }, auth);

    expect((await call(auth, "/get-session", { cookie: inn.cookie })).body).toBeNull();
    expect((await signIn(auth, "boss@example.com", PASSWORD)).status).toBe(401);
    expect((await signIn(auth, "boss@example.com", "a brand new password")).status).toBe(200);
  });

  it("signs every other session out on a password change, even when the caller does not ask", async () => {
    await signUp(auth, { email: "changer@example.com", password: PASSWORD, name: "Changer" });
    const here = await signIn(auth, "changer@example.com", PASSWORD);
    const there = await signIn(auth, "changer@example.com", PASSWORD);

    const changed = await call(auth, "/change-password", { body: { currentPassword: PASSWORD, newPassword: "another long password" }, cookie: here.cookie });
    expect(changed.status).toBe(200);
    expect((await call(auth, "/get-session", { cookie: there.cookie })).body).toBeNull();
    expect((await call(auth, "/get-session", { cookie: changed.cookie || here.cookie })).body?.user.email).toBe("changer@example.com");
  });
});
