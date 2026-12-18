import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { appURL, emailTransport, sendTextEmail } from "./mail";

const IDENTIFIER = (userId: string) => `ifstori-email-verification:${userId}`;
const RATE_KEY = (userId: string) => `ifstori:email-verification:${userId}`;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_REQUESTS = 3;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const TOKEN_LIFETIME_MS = 60 * 60 * 1000;

const tokenHash = (userId: string, email: string, token: string) =>
  createHash("sha256").update(`${userId}\0${email}\0${token}`).digest("hex");

type Issued = { status: "issued"; email: string; token: string } | { status: "verified" | "missing" | "rate-limited" };

async function issueEmailVerification(db: Db, userId: string): Promise<Issued> {
  return db.transaction().execute(async (trx) => {
    const user = await trx
      .selectFrom("auth_user")
      .select(["email", "email_verified"])
      .where("id", "=", userId)
      .forUpdate()
      .executeTakeFirst();
    if (!user) return { status: "missing" };
    if (user.email_verified) return { status: "verified" };

    const limited = await sql<{ key: string }>`
      insert into auth_rate_limit (id, key, count, last_request)
      values (
        ${randomUUID()},
        ${RATE_KEY(userId)},
        1,
        floor(extract(epoch from clock_timestamp()) * 1000)::bigint
      )
      on conflict (key) do update set
        count = case
          when auth_rate_limit.last_request <= excluded.last_request - ${RATE_WINDOW_MS} then 1
          else auth_rate_limit.count + 1
        end,
        last_request = excluded.last_request
      where auth_rate_limit.last_request <= excluded.last_request - ${RATE_WINDOW_MS}
         or auth_rate_limit.count < ${MAX_REQUESTS}
      returning key
    `.execute(trx);
    if (!limited.rows.length) return { status: "rate-limited" };

    const token = randomBytes(32).toString("base64url");
    const identifier = IDENTIFIER(userId);
    await trx
      .deleteFrom("auth_verification")
      .where("identifier", "=", identifier)
      .where("expires_at", "<=", sql<Date>`now()`)
      .execute();
    await trx
      .insertInto("auth_verification")
      .values({
        id: randomUUID(),
        identifier,
        value: tokenHash(userId, user.email, token),
        expires_at: sql<Date>`now() + ${TOKEN_LIFETIME_MS} * interval '1 millisecond'`,
      })
      .execute();
    return { status: "issued", email: user.email, token };
  });
}

/** Sends a user-requested, one-use email-verification link. */
export async function requestEmailVerification(db: Db, userId: string): Promise<Issued["status"] | "sent" | "failed" | "unavailable"> {
  const transport = emailTransport();
  const link = appURL("/email/verify");
  if (!transport || !link) return "unavailable";

  const issued = await issueEmailVerification(db, userId);
  if (issued.status !== "issued") return issued.status;

  link.searchParams.set("user", userId);
  link.searchParams.set("token", issued.token);
  const sent = await sendTextEmail(
    transport,
    issued.email,
    "Verify your ifstori email",
    `Verify the email address on your ifstori account: ${link}\n\nThis link expires in one hour. If you didn’t request it, ignore this email.`,
  );
  return sent ? "sent" : "failed";
}

/** Consume a matching, unexpired token once. The digest binds the token to the address at issuance. */
export async function verifyEmailToken(db: Db, rawUserId: unknown, rawToken: unknown): Promise<boolean> {
  const input = parseEmailVerificationInput(rawUserId, rawToken);
  if (!input) return false;
  const { userId, token } = input;

  return db.transaction().execute(async (trx) => {
    const user = await trx
      .selectFrom("auth_user")
      .select(["email", "email_verified"])
      .where("id", "=", userId)
      .forUpdate()
      .executeTakeFirst();
    if (!user) return false;

    const used = await trx
      .deleteFrom("auth_verification")
      .where("identifier", "=", IDENTIFIER(userId))
      .where("value", "=", tokenHash(userId, user.email, token))
      .where("expires_at", ">", sql<Date>`now()`)
      .returning("id")
      .executeTakeFirst();
    if (!used) return false;

    if (!user.email_verified) {
      await trx
        .updateTable("auth_user")
        .set({ email_verified: true, updated_at: sql<Date>`now()` })
        .where("id", "=", userId)
        .where("email_verified", "=", false)
        .execute();
    }
    return true;
  });
}

export function parseEmailVerificationInput(userId: unknown, token: unknown): { userId: string; token: string } | null {
  return typeof userId === "string" &&
    userId.length > 0 &&
    userId.length <= 128 &&
    typeof token === "string" &&
    TOKEN_PATTERN.test(token)
    ? { userId, token }
    : null;
}
