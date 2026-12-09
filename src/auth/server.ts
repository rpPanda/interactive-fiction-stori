// Server code only. Accounts are kept by Better Auth over this app's own Postgres (db/migrations/0012_auth.sql).
// Workers: Better Auth runs on the Workers runtime; the one cost is password hashing. On Node it uses node:crypto scrypt
// off the main thread, but on Workers it falls back to pure-JS scrypt (N=16384, r=16), about 100 ms of CPU a sign-in,
// which needs the paid plan's CPU limit. Hashes are identical either way, so scripts on Node can set passwords.
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { createDb, type Db } from "@/src/db";
import { isReservedEmail } from "./emails";

const DEV_SECRET = "dev-only-secret-never-use-this-in-production";
export const RESERVED_MESSAGE = "That address is reserved. Ask the owner to set it up.";

const globalForAuth = globalThis as unknown as { authDb?: Db; auth?: Auth };
const forDb = new WeakMap<Db, Auth>();

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET;
  if (process.env.NODE_ENV !== "production") return value || DEV_SECRET;
  if (!value || value.length < 32) throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters in production.");
  return value;
}

function buildAuth(db: Db) {
  const baseURL = process.env.BETTER_AUTH_URL || undefined;
  const origins = [baseURL, ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((item) => item.trim())].filter(
    (origin): origin is string => Boolean(origin),
  );
  const google =
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
      : {};
  const ipHeader = process.env.BETTER_AUTH_IP_HEADER;

  return betterAuth({
    database: { db, type: "postgres", transaction: true },
    baseURL,
    secret: secret(),
    trustedOrigins: origins,
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128, requireEmailVerification: false },
    socialProviders: google,
    user: {
      modelName: "auth_user",
      fields: { emailVerified: "email_verified", createdAt: "created_at", updatedAt: "updated_at" },
      additionalFields: { role: { type: "string", required: false, defaultValue: "user", input: false, fieldName: "role" } },
    },
    session: {
      modelName: "auth_session",
      fields: { userId: "user_id", expiresAt: "expires_at", ipAddress: "ip_address", userAgent: "user_agent", createdAt: "created_at", updatedAt: "updated_at" },
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      // Off, so a revoked session stops working at once instead of when a cached cookie runs out.
      cookieCache: { enabled: false },
    },
    account: {
      modelName: "auth_account",
      fields: {
        userId: "user_id",
        accountId: "account_id",
        providerId: "provider_id",
        accessToken: "access_token",
        refreshToken: "refresh_token",
        idToken: "id_token",
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    verification: {
      modelName: "auth_verification",
      fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at" },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "auth_rate_limit",
      fields: { lastRequest: "last_request" },
      window: 60,
      max: 100,
      customRules: { "/sign-in/email": { window: 60, max: 5 }, "/sign-up/email": { window: 600, max: 3 } },
    },
    advanced: {
      useSecureCookies: baseURL?.startsWith("https://") ?? false,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      ...(ipHeader ? { ipAddress: { ipAddressHeaders: [ipHeader] } } : {}),
    },
    databaseHooks: {
      user: {
        create: {
          // A request (sign-up, Google) has an endpoint context; createReservedUser, called from a script, has none.
          before: async (user, context) => {
            if (context && isReservedEmail(user.email)) throw new APIError("BAD_REQUEST", { message: RESERVED_MESSAGE });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof buildAuth>;

/**
 * The Better Auth instance for this process, built on first use so a build that never touches accounts needs no secret.
 * Pass a database to get an instance over it instead (tests, scripts that own a connection).
 */
export function getAuth(db?: Db): Auth {
  if (db) {
    let auth = forDb.get(db);
    if (!auth) forDb.set(db, (auth = buildAuth(db)));
    return auth;
  }
  globalForAuth.authDb ??= createDb();
  return (globalForAuth.auth ??= buildAuth(globalForAuth.authDb));
}
