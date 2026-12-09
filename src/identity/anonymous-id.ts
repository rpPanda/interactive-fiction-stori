// The anonymous reader's id and cookie name, apart from src/identity/reader.ts so the auth hooks can use them
// without importing the session code (which imports the auth instance).
export const READER_COOKIE = "eoo_reader";
const ANONYMOUS_ID = /^anon_[0-9a-f]{32}$/;

/** The id when it is one this server made, else null. */
export const validAnonymousId = (value: string | null | undefined): string | null => (value && ANONYMOUS_ID.test(value) ? value : null);

/** The anonymous id in a `Cookie` request header, strictly: exactly one eoo_reader cookie, holding a well-formed id. */
export function anonymousIdFromCookieHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  const values = header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${READER_COOKIE}=`))
    .map((part) => part.slice(READER_COOKIE.length + 1));
  return values.length === 1 ? validAnonymousId(values[0]) : null;
}
