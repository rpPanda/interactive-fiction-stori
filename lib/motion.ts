/** Whether the reader has asked for less movement. Read when something is about to move, never while rendering. */
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
