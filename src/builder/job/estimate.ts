// What reading a book will take and cost, from its length alone, before anything is spent.
// Calibrated on one real build of a 121,571-word novel (its builder_run and model_call rows): about $1.00 and 30
// minutes. A stage that grows with the text has a rate per 1,000 words; the rest have a fixed part as well.
import { STAGES, type StageName } from "./names";

export const DEFAULT_CAP_USD = 2;
/** The most a cap can be: the page offers nothing above it and the actions refuse it. */
export const MAX_CAP_USD = 1000;

/** Per stage: dollars and seconds as a fixed part plus a rate per 1,000 words. */
const RATES: Record<StageName, { usd: [number, number]; seconds: [number, number] }> = {
  survey: { usd: [0, 0.00065], seconds: [0, 1.1] },
  profile: { usd: [0, 0.00014], seconds: [0, 0.46] },
  relationships: { usd: [0, 0.00215], seconds: [0, 3.9] },
  frame: { usd: [0, 0.00032], seconds: [0, 0.67] },
  facts: { usd: [0, 0.00426], seconds: [0, 5.3] },
  chronology: { usd: [0.004, 0.00007], seconds: [30, 0.93] },
  derive: { usd: [0.02, 0.00047], seconds: [20, 1.34] },
  speech: { usd: [0, 0.0003], seconds: [0, 0.2] },
  looks: { usd: [0.003, 0], seconds: [75, 0] },
};

export interface StageEstimate {
  stage: StageName;
  usd: number;
  seconds: number;
}

export interface BuildEstimate {
  words: number;
  stages: StageEstimate[];
  usd: number;
  /** Where the cost could land: the calibration build's stages varied by about half between runs. */
  usdUpTo: number;
  minutes: number;
  /** The cap offered when the author has not chosen one. */
  defaultCapUsd: number;
}

const round = (n: number, places: number) => Number(n.toFixed(places));

export function estimateStage(stage: StageName, words: number): StageEstimate {
  const { usd, seconds } = RATES[stage];
  const k = words / 1000;
  return { stage, usd: round(usd[0] + usd[1] * k, 4), seconds: Math.round(seconds[0] + seconds[1] * k) };
}

export function estimateBuild(words: number): BuildEstimate {
  const stages = STAGES.map((s) => estimateStage(s, words));
  const usd = round(stages.reduce((n, s) => n + s.usd, 0), 2);
  return {
    words,
    stages,
    usd,
    usdUpTo: round(usd * 1.5, 2),
    minutes: Math.max(1, Math.round(stages.reduce((n, s) => n + s.seconds, 0) / 60)),
    defaultCapUsd: DEFAULT_CAP_USD,
  };
}
