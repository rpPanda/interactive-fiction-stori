// The shared passphrase in front of the site while it has no accounts. Server code only; Web Crypto, so it runs in Node and in Workers.

export const PASS_COOKIE = "site_pass";
export const PASS_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** The gate is up only where the server has a passphrase; read per call, never when the module loads. */
export const gatePassphrase = () => process.env.SITE_PASSPHRASE || undefined;

/** What the cookie holds: a keyed hash of a fixed label, so the passphrase itself is never stored in the browser. */
export async function passToken(passphrase: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(passphrase), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode("edition-of-one site pass"));
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Whether a cookie value is the token of the server's passphrase; false when the server has none. */
export async function validPass(cookieValue: string | undefined): Promise<boolean> {
  const passphrase = gatePassphrase();
  if (!passphrase || !cookieValue) return false;
  const expected = await passToken(passphrase);
  if (cookieValue.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= cookieValue.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

/** Where to go after entering: a path on this site, else the front page. Anything a browser could read as another host is refused. */
export function nextPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return "/";
  if (next === "/enter" || next.startsWith("/enter?")) return "/";
  return next;
}
