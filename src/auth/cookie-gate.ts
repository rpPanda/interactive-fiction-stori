// No imports, Web APIs only: proxy.ts uses this, and the proxy must not pull in pg, kysely or Better Auth.
// On Cloudflare Workers (OpenNext) such an import makes the bundled proxy a Turbopack async module, and OpenNext's
// middleware handler then fails every request with "Promise.prototype.then called on incompatible receiver".

const SESSION_COOKIE = "better-auth.session_token";

/**
 * Whether the request carries Better Auth's session cookie with a genuine signature. This checks the signature only, not the
 * database: a session revoked on the server still passes until its cookie expires. Pages, actions and the account pages do
 * the full session check.
 *
 * The format is better-call's signCookieValue: encodeURIComponent(`${token}.${base64(HMAC-SHA256(token, secret))}`), under the
 * name `better-auth.session_token`, or `__Secure-better-auth.session_token` over https. Fails closed on anything else.
 */
export async function hasSignedSession(cookies: { name: string; value: string }[], secret: string | undefined): Promise<boolean> {
  if (!secret) return false;
  const cookie = cookies.find((item) => item.name === SESSION_COOKIE || item.name === `__Secure-${SESSION_COOKIE}`);
  if (!cookie) return false;
  try {
    // Better Auth decodes once; a value already decoded by the framework has no "%" left, so decoding again is harmless.
    const value = decodeURIComponent(cookie.value);
    const dot = value.lastIndexOf(".");
    if (dot < 1) return false;
    const signature = value.slice(dot + 1);
    if (signature.length !== 44 || !signature.endsWith("=")) return false;
    const bytes = Uint8Array.from(atob(signature), (char) => char.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(value.slice(0, dot)));
  } catch {
    return false;
  }
}
