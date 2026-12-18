// Server code only. The signed-in user for this request, as Better Auth reads it from its own session table.
import { headers } from "next/headers";
import { roleOf, type Role } from "./roles";
import { getAuth } from "./server";

export type SessionUser = { id: string; email: string; emailVerified: boolean; name: string; role: Role; siteKeys: boolean };

/**
 * Never reads the cookie itself: Better Auth checks the signed token against a live session row. The rights come from
 * the user row it joins to that session on every request, so a change by script takes effect at once.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  // Headers first: it ends a build-time prerender (a dynamic API) before getAuth() reads the secret, which the build does not have.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { id, email, emailVerified, name, role, siteKeys } = session.user;
  return { id, email, emailVerified: emailVerified === true, name, role: roleOf(role), siteKeys: siteKeys === true };
}
