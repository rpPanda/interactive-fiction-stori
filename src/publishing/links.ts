// The share keys a browser holds, in the eoo_links cookie: keys joined by ".", each 22 characters of base64url. Server only.
// Only the /s/[key] route handler writes it; everything else reads it, and every key is checked again when read.
import { cookies } from "next/headers";
import { SHARE_KEY } from "./visibility";

export const LINKS_COOKIE = "eoo_links";
export const MAX_LINK_KEYS = 20;
const ONE_YEAR = 60 * 60 * 24 * 365;

/** The valid keys in a cookie's value, in order, without repeats; the newest MAX_LINK_KEYS if there are more. */
export function parseLinkKeys(value: string | undefined): string[] {
  const keys = (value ?? "").split(".").filter((key) => SHARE_KEY.test(key));
  return [...new Set(keys)].slice(-MAX_LINK_KEYS);
}

export async function readLinkKeys(): Promise<string[]> {
  return parseLinkKeys((await cookies()).get(LINKS_COOKIE)?.value);
}

/** Adds a key, newest last, dropping the oldest past the limit. Only legal in a route handler or server action. */
export async function rememberLinkKey(key: string): Promise<void> {
  const store = await cookies();
  const keys = [...parseLinkKeys(store.get(LINKS_COOKIE)?.value).filter((held) => held !== key), key].slice(-MAX_LINK_KEYS);
  store.set(LINKS_COOKIE, keys.join("."), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? false,
    path: "/",
    maxAge: ONE_YEAR,
  });
}
