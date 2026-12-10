import type { Pace } from "./types";

/** An adult's silent reading speed in words a minute (the usual figure for fiction). */
export const DEFAULT_WPM = 238;

export const wordCount = (paragraphs: string[]) => paragraphs.join(" ").split(/\s+/).filter(Boolean).length;

/** How long a reader takes over a chapter: the fixed time if one is set, else its words at their reading speed. */
export const readingMs = (words: number, pace: Pace) => (pace.fixedSeconds !== undefined ? Math.round(pace.fixedSeconds * 1000) : Math.round((words / pace.wpm) * 60_000));
