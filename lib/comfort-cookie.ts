// The reader's comfort (night and text size) is kept in the browser and the library, which the server cannot read. A cookie
// carries a copy of each, so the first paint is already the reader's own: a reader who chose day on a dark device never
// sees the device's ground before the page is hydrated. The browser's own copy stays the truth; the cookie only
// follows it. Plain functions, no DOM beyond `document.cookie` in `writeComfortCookie`: the server reads with `comfortOf`.

import type { NightChoice } from "./edition";
import type { TextStep } from "./reading-kit";

export const NIGHT_COOKIE = "eoo-night";
export const TEXT_COOKIE = "eoo-text";

const YEAR = 60 * 60 * 24 * 365;

/** What the server read of the reader's comfort from their cookies: "auto" and "standard" where nothing is chosen. */
export function comfortOf(read: (name: string) => string | undefined): { night: NightChoice; step: TextStep } {
  const night = read(NIGHT_COOKIE);
  const step = read(TEXT_COOKIE);
  return { night: night === "day" || night === "night" ? night : "auto", step: step === "small" || step === "large" ? step : "standard" };
}

/** Keeps a copy of a comfort setting in a cookie; the default ("auto", "standard") removes it. */
export function writeComfortCookie(name: typeof NIGHT_COOKIE | typeof TEXT_COOKIE, value: NightChoice | TextStep) {
  const plain = value === "auto" || value === "standard";
  try {
    document.cookie = `${name}=${plain ? "" : value}; path=/; max-age=${plain ? 0 : YEAR}; samesite=lax`;
  } catch {
    // Nothing kept: the first paint follows the device until the page is hydrated, as it did before.
  }
}
