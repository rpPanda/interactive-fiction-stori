import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Mail is a stub: nothing here sends a message.
const mail = vi.hoisted(() => ({ send: vi.fn(), binding: true }));
vi.mock("@/src/cloudflare/env", () => ({ cloudflareEnv: () => (mail.binding ? { EMAIL: { send: mail.send } } : {}) }));

import { parseEmailVerificationInput, requestEmailVerification, verifyEmailToken } from "@/src/auth/verification";
import { createTestDb } from "./test-db";

const saved = { MAIL_FROM: process.env.MAIL_FROM, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL };
let testDb: Awaited<ReturnType<typeof createTestDb>>;

const account = async (verified = false) => {
  const id = randomUUID();
  await testDb.db.insertInto("auth_user").values({ id, name: "Reader", email: `v-${id.slice(0, 8)}@example.com`, email_verified: verified }).execute();
  return id;
};
const verified = async (id: string) => (await testDb.db.selectFrom("auth_user").select("email_verified").where("id", "=", id).executeTakeFirstOrThrow()).email_verified;
/** The link of the last message sent: its user and token. */
const lastLink = () => {
  const text = (mail.send.mock.calls.at(-1)?.[0] as { text: string }).text;
  const url = new URL(text.match(/https?:\/\/\S+/)![0]);
  return { path: url.pathname, user: url.searchParams.get("user"), token: url.searchParams.get("token") };
};

beforeAll(async () => {
  process.env.MAIL_FROM = "no-reply@ifstori.website";
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  testDb = await createTestDb();
});
afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});
beforeEach(() => {
  mail.send.mockReset().mockResolvedValue({ messageId: "stubbed" });
  mail.binding = true;
});

describe("on-demand email verification", () => {
  it("mails a link that verifies the address once, and not again on replay", async () => {
    const id = await account();
    expect(await requestEmailVerification(testDb.db, id)).toBe("sent");
    const { path, user, token } = lastLink();
    expect(path).toBe("/email/verify");
    expect(user).toBe(id);
    // Nothing is verified by sending, only by using the link.
    expect(await verified(id)).toBe(false);

    expect(await verifyEmailToken(testDb.db, user, token)).toBe(true);
    expect(await verified(id)).toBe(true);
    expect(await verifyEmailToken(testDb.db, user, token)).toBe(false);
  });

  it("refuses a token that is wrong, for another account, expired, or issued for an address since changed", async () => {
    const [a, b] = [await account(), await account()];
    await requestEmailVerification(testDb.db, a);
    const first = lastLink();
    expect(await verifyEmailToken(testDb.db, b, first.token)).toBe(false);
    expect(await verifyEmailToken(testDb.db, first.user, "x".repeat(43))).toBe(false);
    expect(await verifyEmailToken(testDb.db, first.user, "short")).toBe(false);
    expect(await verifyEmailToken(testDb.db, { $ne: 1 }, first.token)).toBe(false);

    await testDb.db.updateTable("auth_verification").set({ expires_at: new Date(Date.now() - 1000) }).where("identifier", "=", `ifstori-email-verification:${a}`).execute();
    expect(await verifyEmailToken(testDb.db, first.user, first.token)).toBe(false);

    await requestEmailVerification(testDb.db, b);
    const second = lastLink();
    await testDb.db.updateTable("auth_user").set({ email: `moved-${randomUUID().slice(0, 8)}@example.com` }).where("id", "=", b).execute();
    expect(await verifyEmailToken(testDb.db, second.user, second.token)).toBe(false);
    expect(await verified(b)).toBe(false);
  });

  it("allows three requests in ten minutes, then waits, and sends nothing to a verified or missing account", async () => {
    const id = await account();
    for (let i = 0; i < 3; i++) expect(await requestEmailVerification(testDb.db, id)).toBe("sent");
    expect(await requestEmailVerification(testDb.db, id)).toBe("rate-limited");
    expect(mail.send).toHaveBeenCalledTimes(3);

    mail.send.mockClear();
    expect(await requestEmailVerification(testDb.db, await account(true))).toBe("verified");
    expect(await requestEmailVerification(testDb.db, "no-such-account")).toBe("missing");
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("reports a provider failure without throwing, and is unavailable without mail configured", async () => {
    const id = await account();
    mail.send.mockRejectedValue(new Error("provider detail"));
    expect(await requestEmailVerification(testDb.db, id)).toBe("failed");

    mail.binding = false;
    expect(await requestEmailVerification(testDb.db, await account())).toBe("unavailable");
  });

  it("reads the link's query only when both parts have the expected shape", () => {
    expect(parseEmailVerificationInput("abc", "a".repeat(43))).toEqual({ userId: "abc", token: "a".repeat(43) });
    for (const bad of [[null, "a".repeat(43)], ["abc", null], ["", "a".repeat(43)], ["abc", "a".repeat(42)], ["abc", "a".repeat(42) + "/"]] as const) {
      expect(parseEmailVerificationInput(bad[0], bad[1])).toBeNull();
    }
  });
});
