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

/**
 * A sign-in from the first chapter returns to the back cover with `?open=1`, and the book opens there once. Reads that flag off an
 * address: whether the book opens now for this reader, and the address without the flag, so a reload or Back does not repeat it.
 */
export function arrivalOf(href: string, signedIn: boolean): { href: string; open: boolean } | null {
  const url = new URL(href, "http://x.invalid");
  if (url.searchParams.get("open") !== "1") return null;
  url.searchParams.delete("open");
  return { href: url.pathname + url.search + url.hash, open: signedIn };
}
