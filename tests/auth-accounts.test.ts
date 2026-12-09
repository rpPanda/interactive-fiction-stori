import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAuth, type Auth } from "@/src/auth/server";
import { createReservedUser, resetPassword } from "@/src/auth/users";
import { createTestDb } from "./test-db";
import { call, signIn, signUp } from "./auth-helpers";

const PASSWORD = "a long enough password";
const saved = { OWNER_EMAIL: process.env.OWNER_EMAIL, SITE_KEY_ALLOWLIST: process.env.SITE_KEY_ALLOWLIST, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL };

let auth: Auth;
let testDb: Awaited<ReturnType<typeof createTestDb>>;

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

describe("accounts", () => {
  it("signs up, signs in, shows the session, and signs out for good", async () => {
    const up = await signUp(auth, { email: "Reader@Example.com", password: PASSWORD, name: "Reader" });
    expect(up.status).toBe(200);
    expect(up.body.user.email).toBe("reader@example.com");

    const inn = await signIn(auth, "reader@example.com", PASSWORD);
    expect(inn.status).toBe(200);

    const seen = await call(auth, "/get-session", { cookie: inn.cookie });
    expect(seen.body.user).toMatchObject({ email: "reader@example.com", name: "Reader", role: "user" });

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

  it("keeps role out of a visitor's hands", async () => {
    const up = await signUp(auth, { email: "sneaky@example.com", password: PASSWORD, name: "Sneaky", role: "admin" });
    const row = await testDb.db.selectFrom("auth_user").select("role").where("email", "=", "sneaky@example.com").executeTakeFirst();
    expect(up.body.user.role).toBe("user");
    expect(row?.role).toBe("user");
  });

  it("refuses sign-up for a reserved address, and lets a script make that account", async () => {
    process.env.OWNER_EMAIL = "Owner@Example.com";
    process.env.SITE_KEY_ALLOWLIST = "friend@example.com, other@example.com";

    for (const email of ["owner@example.com", "OWNER@example.com", "friend@example.com"]) {
      const up = await signUp(auth, { email, password: PASSWORD, name: "Taker" });
      expect(up.status).toBeGreaterThanOrEqual(400);
      expect(up.body.message).toBe("That address is reserved. Ask the owner to set it up.");
    }
    expect(await testDb.db.selectFrom("auth_user").select("id").where("email", "in", ["owner@example.com", "friend@example.com"]).execute()).toHaveLength(0);

    await createReservedUser({ email: "Owner@Example.com", password: PASSWORD, role: "admin" }, auth);
    const inn = await signIn(auth, "owner@example.com", PASSWORD);
    expect(inn.status).toBe(200);
    expect((await call(auth, "/get-session", { cookie: inn.cookie })).body.user.role).toBe("admin");
    await expect(createReservedUser({ email: "owner@example.com", password: PASSWORD, role: "user" }, auth)).rejects.toThrow(/already/);
  });

  it("resets a password and signs the account out everywhere", async () => {
    const inn = await signIn(auth, "owner@example.com", PASSWORD);
    await resetPassword({ email: "owner@example.com", password: "a brand new password" }, auth);

    expect((await call(auth, "/get-session", { cookie: inn.cookie })).body).toBeNull();
    expect((await signIn(auth, "owner@example.com", PASSWORD)).status).toBe(401);
    expect((await signIn(auth, "owner@example.com", "a brand new password")).status).toBe(200);
  });
});
