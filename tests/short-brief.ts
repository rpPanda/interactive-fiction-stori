import type { Brief } from "@/src/story/brief";

/**
 * A planned chapter whose range is a few words, for fixtures that script a few sentences. These tests check how the writer routes,
 * stores and retries prose, not how long the prose is: the floor (write.ts) follows the range, so a scripted chapter of a few
 * sentences meets it. A chapter or scene that is meant to be short is tested against the planned range, not this one.
 */
export const shortBrief = (brief: Brief): Brief => ({
  ...brief,
  targetWords: 30,
  wordRange: { min: 20, max: 40 },
  ...(brief.scenes ? { scenes: brief.scenes.map((s) => ({ ...s, wordRange: { min: 8, max: 16 } })) } : {}),
});
