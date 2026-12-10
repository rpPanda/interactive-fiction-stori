// What a call cut off by its output cap is given next, in one place that no test mock of call.ts has to know about.

/** The most a model can be asked to write in one call. */
export const MAX_RAISED_OUTPUT_TOKENS = 64_000;

/**
 * What a call cut off by its cap (finish reason length) is given the next time: half as much again, to the thousand, and never past
 * what a model can write. The reasoning before the text took what the text needed, and asking again at the same cap would only be
 * cut off again. Planning (planner-long.ts) and the chapter writer (telling/write.ts) both ask once more at this.
 */
export const raisedOutputCap = (cap: number) => Math.min(Math.ceil((cap * 1.5) / 1_000) * 1_000, MAX_RAISED_OUTPUT_TOKENS);

/** Whether a call's error is that it was cut off by its output cap (callStructured's and streamProse's). */
export const wasCutOff = (error: string | null | undefined) => Boolean(error?.startsWith("truncated:"));
