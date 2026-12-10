// Bot runs (plan/book-engine J6): reader bots that begin a story and read it to its end through the engine's reading
// path, timing everything a reader would feel. This file is the shapes: what a bot sees of a story, what an engine
// (the real service or the stub of a dry run) offers a bot, and what a run reports.
import type { CastDefault } from "@/src/story/cast-policy";
import type { Length } from "@/src/story/terms";

/** What the reading page shows of a chapter, as a bot reads it. */
export interface ShotChapter {
  number: number;
  title: string;
  paragraphs: string[];
  complete: boolean;
  choices: { id: string; label: string }[];
  /** The act (part) of a longer book the chapter belongs to; absent in a story of one part. */
  part?: number;
}

/** What one read of a story gives: the page's own view, reduced to what a bot needs. */
export interface StoryShot {
  chapters: ShotChapter[];
  ending: { tone: string } | null;
  /** A chapter could not be written (or was held): the page offers a retry. */
  failed: boolean;
  /** The page shows its interlude: the chapter that follows is not yet in the book. */
  pending: boolean;
}

export interface BeginSpec {
  index: number;
  seed: number;
  /** The bot's own reader id: every call it causes is recorded under it. */
  readerId: string;
  length: Length;
  genre: string;
  /** A title on the shelf, or an ask planned for this reader alone (the only way to a medium story or a novel). */
  start: "shelf" | "ask";
  /** What the reader asks of the cast, as the edition page offers it (src/story/cast-policy.ts). Anything but the default makes the ask their own, and a longer one is then planned act by act. */
  cast: CastDefault;
  /** The entry point to begin from, as the edition page offers it; null for the story's own opening. */
  seat: string | null;
}

export interface Begun {
  storyId: string;
  title: string | null;
  /** How long an ask took to plan and write its first chapter; null for a shelf title. */
  planMs: number | null;
  /** When the reader pressed Begin on the title: the clock the first paragraph is timed from. */
  beganAt: number;
}

export type FailureKind = "failed" | "hold" | "interlude" | "repair" | "retry" | "call-failed" | "grader" | "check";

/** What went wrong or slow in a story, with the model calls behind it, for the optimizer (J7). */
export interface Failure {
  kind: FailureKind;
  storyId: string;
  chapter?: number;
  detail: string;
  callIds: string[];
}

/** One act of a story planned act by act, and who planned it. */
export interface ActPlanned {
  act: number;
  /** The showrunner agent, or the part planner that stands in for it; null for an act no one has planned yet (the reader did not come to it). */
  by: "showrunner" | "planner" | null;
  outcome: string | null;
  costUsd: number | null;
  /** From the trigger at the break to the plan, and from the reader's choice to the opening's first paragraph (story_act_plan). */
  secondsToPlan: number | null;
  secondsToOpen: number | null;
}

/** Whether the act path (E5) ran for a story: it was planned act by act, and by whom each act was planned. */
export interface ActPath {
  /** The plan has a spine: the first act at the start and each next act at its break. False for a story planned whole (the shelf's, or an ask with no settings of its own). */
  byAct: boolean;
  acts: ActPlanned[];
  agent: number;
  fallback: number;
}

export interface ActPlanRun {
  /** Everything the act cost: the calls of its plan (agent, sub-agents, the part planner and its repair, the spoiler check, retries) and the chapters that open it, written ahead behind its break. */
  costUsd: number;
  /** Of that, the opening chapters written ahead. */
  openingUsd: number;
  /** The summed latency of the run's model calls. */
  ms: number;
  /** The run's model calls, for an interlude to be traced to the act plan it waited on. */
  callIds: string[];
}

/** What a story cost and what its checks did, from the calls recorded under the bot's reader id. */
export interface StoryAudit {
  costUsd: number;
  calls: number;
  costByStage: Record<string, number>;
  /** Attempts after the first, of any call. */
  retries: number;
  failedCalls: number;
  /** Chapters held by the output check, or failed, and written again. */
  holds: number;
  /** Output-check repairs (a flagged paragraph rewritten). */
  outputRepairs: number;
  /** Contradiction repairs before release. */
  contradictionRepairs: number;
  /** Contradictions the memory step still found in chapters read. */
  contradictionsLeft: number;
  /** One entry per run of the showrunner, one per act planned while the story was read. */
  actPlans: ActPlanRun[];
  /** What the plan the story started with cost (an ask's calls: casting, the showrunner's parts, the part planner), apart from the acts planned at its breaks; null when none was recorded under the bot (a shelf title). */
  initialPlanUsd: number | null;
  /** Whether the story was planned act by act and by whom; null when it could not be read. */
  actPath: ActPath | null;
  /** For each act of the plan that is planned, from the first, how many people invented for the story (worldName null) it brings on stage that no earlier act had; null when the story has no plan to read. */
  newPeople: number[] | null;
  failures: Failure[];
}

export interface Halt {
  reason: "cap" | "stopped";
  message: string;
}

/** What a bot reads a story through: the engine's real service, or a stub that makes no calls. */
export interface ReaderEngine {
  begin(spec: BeginSpec): Promise<Begun>;
  /** The story as the page shows it now; also starts any writing that should be under way, as the page does. Null if there is no such story. */
  read(storyId: string): Promise<StoryShot | null>;
  /** The reader's choice after the current chapter; also starts the writing it needs. False when the story refuses it. */
  choose(storyId: string, action: string): Promise<boolean>;
  /** The page's retry of a failed chapter. False when the story may not retry now. */
  retry(storyId: string): Promise<boolean>;
  /** Waits for the writing the story has under way (what a reader who left would leave running), up to `ms`. */
  settle(storyId: string, ms: number): Promise<void>;
  audit(storyId: string, spec: BeginSpec): Promise<StoryAudit>;
}

export interface Pace {
  /** Words a minute a reader reads at. */
  wpm: number;
  /** A fixed reading time per chapter, in seconds, instead of one from the chapter's length. */
  fixedSeconds?: number;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface ChapterRecord {
  number: number;
  title: string;
  words: number;
  /** From the choice (or Begin) to the first whole paragraph on the page. */
  firstParagraphMs: number;
  /** How long the bot read it for. */
  readMs: number;
  /** After reading it, how long the bot waited before it could choose (the chapter or its choices still being written). */
  endWaitMs: number;
  /** Time the book had no such chapter yet after the choice (the interlude), or null. */
  interludeMs: number | null;
  /** Time after reading it that the page showed the interlude instead of the choices, for the plan of the act that follows; null when it did not. */
  endInterludeMs: number | null;
  part: number | null;
  opensPart: boolean;
}

export type StoryStatus = "ended" | "halted" | "failed";

export interface StoryReport {
  index: number;
  storyId: string | null;
  readerId: string;
  length: Length;
  genre: string;
  start: "shelf" | "ask";
  title: string | null;
  status: StoryStatus;
  error: string | null;
  ending: string | null;
  route: string[];
  chapters: ChapterRecord[];
  planMs: number | null;
  firstParagraphMs: number | null;
  /** What a reader waits at each act break: from the choice to the first paragraph of the chapter that opens the act (the interlude, if any, is part of it). */
  actBreakWaitsMs: number[];
  interludes: { count: number; totalMs: number };
  retriesByReader: number;
  totalMs: number;
  /** Whether the act path ran for this story, and by whom each act was planned (from the audit). */
  actPath: ActPath | null;
  audit: StoryAudit | null;
  failures: Failure[];
}

export interface Stat {
  n: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
}

export interface RunConfig {
  world: string;
  genre: string;
  length: Length;
  cast: CastDefault;
  seat: string | null;
  stories: number;
  concurrency: number;
  seed: number;
  pace: Pace;
  policy: string[];
  model: string;
  dryRun: boolean;
  capUsd: number | null;
}

export interface RunReport {
  format: 1;
  createdAt: string;
  config: RunConfig;
  spentUsd: number;
  halted: Halt | null;
  stories: StoryReport[];
  totals: {
    stories: number;
    ended: number;
    failed: number;
    halted: number;
    chaptersRead: number;
    costUsd: number;
    costPerStoryUsd: number | null;
    costPerChapterUsd: number | null;
    costPerActUsd: number | null;
    /** What a showrunner run (an act plan) costs, over the acts planned while stories were read; null when none. */
    costPerActBreakUsd: number | null;
    /** What planning a story at its start cost, over the stories that had an ask: not an act break's cost. */
    costPerInitialPlanUsd: number | null;
    firstParagraphMs: Stat;
    /** Planning an ask, from asking to a title ready to open. */
    planMs: Stat;
    /** The act plan: the showrunner's runs (the time of their model calls), else what the reader waited at act breaks. */
    actPlanMs: Stat;
    actBreakWaitMs: Stat;
    runMs: Stat;
    interludes: { count: number; totalMs: number };
    /** Model-call attempts after the first, over every story. */
    retries: number;
    /** Times a bot pressed Retry on a chapter that failed or was held. */
    readerRetries: number;
    /** The act path (E5) over the stories: how many were planned act by act, and how many acts the showrunner planned and how many the part planner. */
    actPath: { storiesByAct: number; storiesWhole: number; agentActs: number; fallbackActs: number };
    /**
     * New invented people per act, over the stories whose plan was read: the average in the first act (which sets the opening cast), the average in the
     * acts after it, and how many of those acts brought on more than the genre's skill says an act may (NEW_PEOPLE_SOFT_MAX), and their share.
     */
    newPeople: { stories: number; firstAct: number | null; laterActs: number; perLaterAct: number | null; overSoft: number; shareOverSoft: number | null };
    holds: number;
    outputRepairs: number;
    contradictionRepairs: number;
    contradictionsLeft: number;
    endings: Record<string, number>;
  };
  failures: Failure[];
}
