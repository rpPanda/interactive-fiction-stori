// Server code only. Accounts are kept by Better Auth over this app's own Postgres (db/migrations/0012_auth.sql).
// Workers: Better Auth runs on the Workers runtime; the one cost is password hashing. On Node it uses node:crypto scrypt
// off the main thread, but on Workers it falls back to pure-JS scrypt (N=16384, r=16), about 100 ms of CPU a sign-in,
// which needs the paid plan's CPU limit. Hashes are identical either way, so scripts on Node can set passwords.
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { createDb, type Db } from "@/src/db";
import { READER_COOKIE, anonymousIdFromCookieHeader } from "@/src/identity/anonymous-id";
import { claimAnonymous } from "@/src/identity/merge";
import { DEV_SECRET } from "./dev-secret";
import { passwordResetConfigured, passwordResetTransport, sendPasswordResetEmail } from "./mail";
import { signupOpen } from "./site";

export const SIGNUP_CLOSED_MESSAGE = "Sign-up is closed. Email hello@ifstori.website to ask for an account.";

const globalForAuth = globalThis as unknown as { authDb?: Db; auth?: Auth };
const forDb = new WeakMap<Db, Auth>();

function safeAuthLog(level: "debug" | "info" | "warn" | "error", message: string, ...args: unknown[]) {
  if (/^If it's a valid URL|^Invalid (?:origin|callbackURL|redirectURL|errorCallbackURL|newUserCallbackURL):/i.test(message)) {
    if (level === "error") console.error("Authentication origin or callback rejected");
    return;
  }
  // Better Auth logs unknown reset accounts differently from known ones.
  if (/reset password/i.test(message)) return;
  console[level](message, ...args);
}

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
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      requireEmailVerification: false,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      ...(passwordResetConfigured()
        ? {
            sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
              const transport = passwordResetTransport();
              if (!transport) return;
              try {
                after(() => sendPasswordResetEmail(transport, user.email, url));
              } catch {
                // Delivery is best-effort; a scheduling failure must not disclose account existence.
              }
            },
          }
        : {}),
    },
    socialProviders: google,
    user: {
      modelName: "auth_user",
      fields: { emailVerified: "email_verified", createdAt: "created_at", updatedAt: "updated_at" },
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "reader", input: false, fieldName: "role" },
        siteKeys: { type: "boolean", required: false, defaultValue: false, input: false, fieldName: "site_keys" },
      },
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
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 600, max: 3 },
        "/request-password-reset": { window: 60, max: 3 },
        "/reset-password": { window: 60, max: 5 },
        "/reset-password/*": false,
      },
    },
    logger: { log: safeAuthLog },
    advanced: {
      // Read once per isolate, the check of the tables fetches the whole catalogue (38 KB). Migrations own them, and development and tests keep it.
      database: { validateSchema: process.env.NODE_ENV !== "production" },
      disableOriginCheck: false,
      useSecureCookies: baseURL?.startsWith("https://") ?? false,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      ...(ipHeader ? { ipAddress: { ipAddressHeaders: [ipHeader] } } : {}),
    },
    databaseHooks: {
      user: {
        create: {
          // A request (sign-up, Google) has an endpoint context; createUser, called from a script, has none.
          before: async (_user, context) => {
            if (context && !signupOpen()) throw new APIError("FORBIDDEN", { message: SIGNUP_CLOSED_MESSAGE });
          },
        },
      },
    },
    hooks: {
      // A password change signs every other session out, whatever the caller sent.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/change-password") return;
        return { context: { body: { ...(ctx.body as Record<string, unknown> | undefined), revokeOtherSessions: true } } };
      }),
      // docs/AUTH.md section 4A: a new session with a valid anonymous cookie takes the anonymous reader's server rows.
      after: createAuthMiddleware(async (ctx) => {
        const signedIn = ctx.path === "/sign-in/email" || ctx.path === "/sign-up/email" || ctx.path?.startsWith("/callback/");
        const session = ctx.context.newSession;
        if (!signedIn || !session) return;
        const anonId = anonymousIdFromCookieHeader(ctx.headers?.get("cookie"));
        if (!anonId) return;
        if ((await claimAnonymous(db, anonId, session.user.id)) === "moved") {
          ctx.setCookie(READER_COOKIE, "", { maxAge: 0, path: "/", httpOnly: true, sameSite: "lax", secure: baseURL?.startsWith("https://") ?? false });
        }
      }),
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
  return (globalForAuth.auth ??= buildAuth(getAuthDatabase()));
}

/** The database used by the HTTP auth route, shared with its configured Better Auth instance. */
export function getAuthDatabase(): Db {
  globalForAuth.authDb ??= createDb();
  return globalForAuth.authDb;
}
