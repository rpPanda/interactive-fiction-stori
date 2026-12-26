// What the world page decides from data, apart from drawing it.

import { CastSettings, SeatId } from "@/src/story/cast-policy";
import { NarrationTerms, type Length } from "@/src/story/terms";

/** A planned title is said to be "taking longer" once it has run this long since it was asked for; each length has its own limit. These are the page's own limits, not a promised wait. */
export const SLOW_AFTER_MS = 5 * 60 * 1000;
const SLOW_AFTER_BY_LENGTH: Record<Length, number> = { short: SLOW_AFTER_MS, medium: 15 * 60 * 1000, novel: 20 * 60 * 1000 };
export const POLL_MS = 4000;
/** Each poll that finds the title still planned waits twice as long as the last, up to this. */
export const POLL_MAX_MS = 30_000;

export type AskPhase = "planning" | "slow" | "ready" | "failed";

/** What a link to a world page may ask for on opening (`?ask=`): another title of the usual length, or one of the long or "after" kinds. */
export type StartAsk = "short" | "medium" | "novel" | "after";

/** The ask a `?ask=` parameter names, or null when it names none. */
export function startAskOf(value: string | string[] | undefined): StartAsk | null {
  return value === "short" || value === "medium" || value === "novel" || value === "after" ? value : null;
}

/** The cast and way in a link to a world page asks for on opening (`?cast=` as JSON, `?seat=`): what does not fit what the settings take is left out, so a damaged link asks for the plain title. */
export function startCastOf(cast: string | string[] | undefined, seat: string | string[] | undefined): { cast?: CastSettings; seat?: string } {
  let parsed: ReturnType<typeof CastSettings.safeParse> | null = null;
  try {
    parsed = typeof cast === "string" ? CastSettings.safeParse(JSON.parse(cast)) : null;
  } catch {}
  const place = SeatId.safeParse(seat);
  return { ...(parsed?.success ? { cast: parsed.data } : {}), ...(place.success ? { seat: place.data } : {}) };
}

/** The genre and the way of telling a link to a world page asks for on opening (`?genre=`, `?narration=` as JSON): a damaged link asks for the plain title. The engine checks the genre against what the world offers. */
export function startExtrasOf(genre: string | string[] | undefined, narration: string | string[] | undefined): { genre?: string; narration?: NarrationTerms } {
  let parsed: ReturnType<typeof NarrationTerms.safeParse> | null = null;
  try {
    parsed = typeof narration === "string" ? NarrationTerms.safeParse(JSON.parse(narration)) : null;
  } catch {}
  return { ...(typeof genre === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(genre) ? { genre } : {}), ...(parsed?.success && Object.keys(parsed.data).length ? { narration: parsed.data } : {}) };
}

/** What the ask slot says, from what the engine reports and when the title was asked for. */
export function askPhase(status: "planning" | "ready" | "failed" | undefined, startedAt: number, now: number, length: Length = "short"): AskPhase {
  if (status === "ready" || status === "failed") return status;
  return now - startedAt > SLOW_AFTER_BY_LENGTH[length] ? "slow" : "planning";
}

/** The first words of a chapter for a page that opens a book at them: whole sentences of its first two paragraphs, and the second only when some of it fits. */
export function openingWords([first = "", second = ""]: string[], maxWords = 95): string[] {
  const one = excerpt(first, maxWords);
  const left = maxWords - one.split(/\s+/).length;
  const two = one === first.trim() && second && left >= 20 ? excerpt(second, left) : "";
  return two && !two.endsWith("…") ? [one, two] : [one];
}

/** The page's own first lines, set in the world's look: whole sentences up to a word limit, never cut mid-sentence unless one sentence alone is longer. */
export function excerpt(text: string, maxWords = 70): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text.trim();
  const sentences = text.trim().match(/[^.!?…]+(?:[.!?…]+["”’)]*|$)\s*/g) ?? [text.trim()];
  let out = "";
  for (const sentence of sentences) {
    const next = out + sentence;
    if (next.trim().split(/\s+/).length > maxWords) break;
    out = next;
  }
  return out.trim() || `${words.slice(0, maxWords).join(" ")}…`;
}
