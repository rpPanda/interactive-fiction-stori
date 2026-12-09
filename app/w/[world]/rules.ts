// What the world page decides from data, apart from drawing it.

/** A planned title is said to be "taking longer" once it has run this long past the "about three minutes" the page promises. */
export const SLOW_AFTER_MS = 5 * 60 * 1000;
export const POLL_MS = 4000;

export type AskPhase = "planning" | "slow" | "ready" | "failed";

/** What the ask slot says, from what the engine reports and when the title was asked for. */
export function askPhase(status: "planning" | "ready" | "failed" | undefined, startedAt: number, now: number): AskPhase {
  if (status === "ready" || status === "failed") return status;
  return now - startedAt > SLOW_AFTER_MS ? "slow" : "planning";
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
