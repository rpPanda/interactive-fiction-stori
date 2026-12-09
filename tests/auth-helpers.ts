import type { Auth } from "@/src/auth/server";

export const ORIGIN = "http://localhost:3000";

/** Calls Better Auth's request handler the way the route does. `cookie` is the "name=value" string a browser would send. */
let clients = 0;

/** Each call comes from a new address unless `ip` is given, so the sign-in limit does not trip across tests. */
export async function call(auth: Auth, path: string, init: { body?: unknown; cookie?: string; method?: string; ip?: string } = {}) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": init.ip ?? `10.0.${Math.floor(++clients / 250)}.${clients % 250}`, ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .filter((pair) => !pair.endsWith("="))
    .join("; ");
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie };
}

export const signUp = (auth: Auth, body: Record<string, unknown>) => call(auth, "/sign-up/email", { body });
export const signIn = (auth: Auth, email: string, password: string) => call(auth, "/sign-in/email", { body: { email, password } });
