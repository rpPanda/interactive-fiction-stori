// Server code only. Who is reading: a signed-in user, or an anonymous visitor told apart by a cookie only this server sets.
import { cookies } from "next/headers";
import { getSessionUser } from "@/src/auth/session";
import { READER_COOKIE, validAnonymousId } from "./anonymous-id";
import type { Db } from "@/src/db";
import { viewerDb } from "@/src/viewer/queries";

export type Reader = {
  id: string;
  kind: "anonymous" | "user";
  isOwner: boolean;
  canBuildOnSiteKeys: boolean;
};

export { READER_COOKIE };
const ONE_YEAR = 60 * 60 * 24 * 365;

function newAnonymousId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `anon_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The anonymous id in the cookie, or null when there is none or it is not one this server made. */
export async function anonymousReaderId(): Promise<string | null> {
  return validAnonymousId((await cookies()).get(READER_COOKIE)?.value);
}

/** For after a sign-in has taken over the anonymous reader's things. Only legal in a server action or route handler. */
export async function clearAnonymousReader(): Promise<void> {
  (await cookies()).delete(READER_COOKIE);
}

/** The rights of a reader id, read from the account row on every call: admin is the owner, site_keys may use the site's keys. */
export async function readerFlags(db: Db, readerId: string): Promise<{ isOwner: boolean; canBuildOnSiteKeys: boolean }> {
  const none = { isOwner: false, canBuildOnSiteKeys: false };
  if (readerId.startsWith("anon_")) return none;
  const row = await db.selectFrom("auth_user").select(["role", "site_keys"]).where("id", "=", readerId).executeTakeFirst();
  if (!row) return none;
  const isOwner = row.role === "admin";
  return { isOwner, canBuildOnSiteKeys: isOwner || row.site_keys };
}

/**
 * A signed-in user wins over any anonymous cookie. With `create`, a visitor with neither gets a new anonymous id, which
 * can be set only in a server action or route handler; called while rendering, it returns null instead of throwing.
 */
export async function currentReader(options: { create?: boolean } = {}): Promise<Reader | null> {
  const user = await getSessionUser();
  if (user) {
    return { id: user.id, kind: "user", ...(await readerFlags(viewerDb(), user.id)) };
  }

  const anonymous = { kind: "anonymous", isOwner: false, canBuildOnSiteKeys: false } as const;
  const existing = await anonymousReaderId();
  if (existing) return { id: existing, ...anonymous };
  if (!options.create) return null;

  const id = newAnonymousId();
  try {
    (await cookies()).set(READER_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? false,
      path: "/",
      maxAge: ONE_YEAR,
    });
  } catch {
    return null;
  }
  return { id, ...anonymous };
}
