// What the pages and the CLI see of a build job, and the error a stage raises once its runner has lost the job.
import type { RightsAnswer } from "@/src/corpus/upload";
import type { StageName } from "./names";

/** The runner's lease was taken over: nothing more of this runner may be written. */
export class LeaseLost extends Error {}

export type JobStatus = "queued" | "running" | "paused" | "failed" | "done" | "stopped";

/** A stage as the runner records it. `partial` is done as far as it could be: some of what it read is in `unread`. */
export type StageState = "to_come" | "running" | "done" | "partial" | "failed";

export interface StageRecord {
  state: StageState;
  /** Times the stage has run to an end (a lost process does not count). A stage is tried twice at most. */
  attempts: number;
  startedAt?: string;
  /** Time spent running, across attempts and resumes. */
  seconds: number;
  /** What could not be read, in plain words, such as "chapter XIV". */
  unread: string[];
  /** The last failure, for the log; the author is told in plain words by `JobView.message`. */
  error?: string;
}

export type JobRecord = Partial<Record<StageName, StageRecord>>;

/** A job row as the runner and the API hold it. */
export interface BuildJobSummary {
  id: string;
  workId: string;
  worldId: string | null;
  status: JobStatus;
  stage: StageName | null;
  capUsd: number;
  rightsAnswer: RightsAnswer;
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

export interface StageView {
  stage: StageName;
  /** done: finished; now: running, or the one the job paused or failed in; to_come; trouble: tried and left something unread or failed. */
  view: "done" | "now" | "to_come" | "trouble";
  state: StageState;
  /** Chapters (or parts of the book) read so far, for the stages that read piece by piece; null for the rest. */
  progress: { done: number; total: number; unit: "chapters" | "parts" } | null;
  unread: string[];
  /** Dollars spent in this stage so far. */
  spentUsd: number;
  /** Dollars this stage is still expected to cost (0 when done). */
  moreUsd: number;
}

export interface PersonFound {
  id: string;
  name: string;
  mentions: number;
  description: string;
}

export interface JobView extends BuildJobSummary {
  stages: StageView[];
  /** The stage running or last reached. */
  now: StageName | null;
  minutesSoFar: number;
  /** From the estimate for what is left, so "about $0.30 more" can be said. */
  moreUsd: number;
  moreMinutes: number;
  spentUsd: number;
  /** Words of the book: the estimate's input. */
  words: number;
  found: { people: PersonFound[]; counts: { character: number; place: number; faction: number; item: number } };
  /** One plain sentence when the job paused, failed, or finished with something unread; null otherwise. */
  message: string | null;
  /** True while a runner holds the job. False for a queued or running job means nothing is working on it: resume it. */
  held: boolean;
}
