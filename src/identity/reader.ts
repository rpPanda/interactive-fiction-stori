// Server code only. Who is reading: a signed-in user, or an anonymous visitor told apart by a cookie only this server sets.
import { cookies } from "next/headers";
import { onSiteKeyAllowlist } from "@/src/auth/emails";
import { getSessionUser } from "@/src/auth/session";

export type Reader = {
  id: string;
  kind: "anonymous" | "user";
  isOwner: boolean;
  canBuildOnSiteKeys: boolean;
};

export const READER_COOKIE = "eoo_reader";
const ANONYMOUS_ID = /^anon_[0-9a-f]{32}$/;
const ONE_YEAR = 60 * 60 * 24 * 365;

function newAnonymousId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `anon_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The anonymous id in the cookie, or null when there is none or it is not one this server made. */
export async function anonymousReaderId(): Promise<string | null> {
  const value = (await cookies()).get(READER_COOKIE)?.value;
  return value && ANONYMOUS_ID.test(value) ? value : null;
}

/** For after a sign-in has taken over the anonymous reader's things. Only legal in a server action or route handler. */
export async function clearAnonymousReader(): Promise<void> {
  (await cookies()).delete(READER_COOKIE);
}

/**
 * A signed-in user wins over any anonymous cookie. With `create`, a visitor with neither gets a new anonymous id, which
 * can be set only in a server action or route handler; called while rendering, it returns null instead of throwing.
 */
export async function currentReader(options: { create?: boolean } = {}): Promise<Reader | null> {
  const user = await getSessionUser();
  if (user) {
    const isOwner = user.role === "admin";
    return { id: user.id, kind: "user", isOwner, canBuildOnSiteKeys: isOwner || onSiteKeyAllowlist(user.email) };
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
