// The saved result of one bench run: what the /bench page reads. Every call is also a model_call row.
import type { Brief, Narration } from "@/src/story/brief";

/** One step of a writer, over all its attempts. */
export interface BenchCall {
  callIds: string[];
  step: "write" | "plan" | "polish" | "scene";
  model: string;
  reasoningEffort: string | null;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
  latencyMs: number;
  firstTextMs: number | null;
  error: string | null;
}

export interface BenchOutput {
  sceneId: string;
  writerId: string;
  sample: number;
  text: string | null;
  words: number;
  /** Stock phrases the checker still finds in the final text. */
  stockPhrases: number;
  costUsd: number;
  /** Total time from the first call's start to the last call's end. */
  latencyMs: number;
  /** How long a reader would wait for the first words: earlier steps in full, then the last call's first text. */
  firstWordsMs: number | null;
  calls: BenchCall[];
  error: string | null;
}

export interface BenchRun {
  id: string;
  createdAt: string;
  /** False while the run is being written: letters are only fixed, and the page only shows a run, once it is complete. */
  complete: boolean;
  world: string;
  scenes: { id: string; title: string; tests: string; tone: string; narration: Narration; brief: Brief }[];
  writers: { id: string; label: string; description: string }[];
  outputs: BenchOutput[];
  totalCostUsd: number;
}
