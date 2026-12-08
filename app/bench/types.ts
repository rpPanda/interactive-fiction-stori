import type { Brief, Narration } from "@/src/story/brief";

export interface BlindEntry {
  /** sceneId/letter: stable for a run, says nothing about the writer. */
  id: string;
  letter: string;
  paragraphs: string[];
  failed: boolean;
}

export interface BlindScene {
  id: string;
  title: string;
  tests: string;
  tone: string;
  narration: Narration;
  brief: Brief;
  entries: BlindEntry[];
}

export interface Revealed {
  writers: { id: string; label: string; description: string }[];
  entries: Record<
    string,
    {
      writerId: string;
      writer: string;
      sample: number;
      error: string | null;
      words: number;
      costUsd: number;
      latencyMs: number;
      firstWordsMs: number | null;
      stockPhrases: number;
      targetWords: number;
    }
  >;
}
