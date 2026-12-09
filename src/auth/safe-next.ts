// Safe in client components and in proxy: no server-only imports.

/** The one place a `next` or `callbackURL` from a request becomes a path on this site. Anything else is "/". */
export function safeNext(raw: string | null | undefined): string {
  if (typeof raw !== "string" || raw.length > 512 || !raw.startsWith("/")) return "/";
  if (raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  // A raw control character or backslash, or one hidden as %0d, %0a, %5c and the like.
  if (/[\u0000-\u001f\u007f\\]/.test(raw) || /%(?:[01][0-9a-f]|7f|5c)/i.test(raw)) return "/";
  let url: URL;
  try {
    url = new URL(raw, "http://x.invalid");
  } catch {
    return "/";
  }
  if (url.origin !== "http://x.invalid") return "/";
  // "/.//evil.com" resolves to a path that begins "//", which a browser reads as another site.
  if (url.pathname.startsWith("//")) return "/";
  return url.pathname + url.search + url.hash;
}

/** Where to go once signed in: `next`, but never back to the sign-in pages themselves. */
export function landingAfterSignIn(raw: string | null | undefined): string {
  const path = safeNext(raw);
  return /^\/sign-(?:in|up)(?:[/?#]|$)/.test(path) ? "/" : path;
}
