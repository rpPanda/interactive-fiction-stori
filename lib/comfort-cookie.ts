// The reader's comfort (night and text size) is kept in the browser and the library, which the server cannot read. A cookie
// carries a copy of each, so the first paint is already the reader's own: a reader who chose day on a dark device never
// sees the device's ground before the page is hydrated. The browser's own copy stays the truth; the cookie only
// follows it. Plain functions, no DOM beyond `document.cookie` in the writers: the server reads with `comfortOf` and `storyOfCookie`.
//
// A third cookie names the story the reader has open in each title, so the server can paint the kit that story pinned (the one
// its world's log recorded when it began) at once, instead of the newest kit until the browser says which story it is.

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

export const STORY_COOKIE = "eoo-story";

/** The titles whose stories the cookie names: the latest few, so it stays small. */
const STORIES_KEPT = 4;
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pairsOf = (value: string | undefined) =>
  (value ?? "").split("|").flatMap((pair) => {
    const at = pair.lastIndexOf(":");
    const [slug, id] = [pair.slice(0, at), pair.slice(at + 1)];
    return at > 0 && SLUG.test(slug) && UUID.test(id) ? [{ slug, id }] : [];
  });

/** The story the cookie names for a title, or null: only a well-formed story id is ever returned. */
export function storyOfCookie(read: (name: string) => string | undefined, slug: string): string | null {
  return pairsOf(read(STORY_COOKIE)).find((p) => p.slug === slug)?.id ?? null;
}

/** The cookie's value once a title's story is named (first, as the latest) or, with none, forgotten. */
export function withStory(value: string | undefined, slug: string, storyId: string | null): string {
  const others = pairsOf(value).filter((p) => p.slug !== slug);
  const named = storyId && SLUG.test(slug) && UUID.test(storyId) ? [{ slug, id: storyId }] : [];
  return [...named, ...others].slice(0, STORIES_KEPT).map((p) => `${p.slug}:${p.id}`).join("|");
}

/** Keeps the story the reader has open in a title in a cookie (or forgets it, with null), for the next first paint. */
export function writeStoryCookie(slug: string, storyId: string | null) {
  try {
    const now = document.cookie.split("; ").find((c) => c.startsWith(`${STORY_COOKIE}=`))?.slice(STORY_COOKIE.length + 1);
    const next = withStory(now, slug, storyId);
    if (next === (now ?? "")) return;
    document.cookie = `${STORY_COOKIE}=${next}; path=/; max-age=${next ? YEAR : 0}; samesite=lax`;
  } catch {
    // Nothing kept: the first paint wears the newest kit until the page says which story it is, as it did before.
  }
}

/**
 * Run in the page's static shell, which is made before any request and so cannot read cookies: it sets the shell's light from the
 * night cookie before the shell is painted, so a reader who chose day on a dark device (or night on a light one) never sees the
 * device's ground first. A constant with nothing built into it, so a content-security policy can allow it by its hash; it sits after
 * the element it sets, which it finds as the script's previous sibling.
 */
export const SHELL_SCRIPT = `(function(){var s=document.currentScript,m=s&&s.previousElementSibling,c=document.cookie.match(/(?:^|; )${NIGHT_COOKIE}=(day|night)/);if(m&&c)m.setAttribute("data-mode",c[1])})()`;
