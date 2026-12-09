// Server code only. The signed-in user for this request, as Better Auth reads it from its own session table.
import { headers } from "next/headers";
import { getAuth } from "./server";

export type SessionUser = { id: string; email: string; name: string; role: "user" | "admin" };

/** Never reads the cookie itself: Better Auth checks the signed token against a live session row. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, email, name, role } = session.user;
  return { id, email, name, role: role === "admin" ? "admin" : "user" };
}
