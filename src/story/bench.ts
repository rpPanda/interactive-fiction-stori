// The saved result of one bench run: what the /bench page reads. Every call is also a model_call row.
import type { Brief, Narration } from "@/src/story/brief";

export interface BenchCall {
  callId: string;
  step: "write" | "plan" | "polish";
  model: string;
  reasoningEffort: string | null;
  attempt: number;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  costUsd: number | null;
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
  world: string;
  scenes: { id: string; title: string; tests: string; tone: string; narration: Narration; brief: Brief }[];
  writers: { id: string; label: string; description: string }[];
  outputs: BenchOutput[];
  totalCostUsd: number;
}
