// The stages of reading a book, as the author sees them: relationships, frame and facts are read together and told as one step.
import { MAX_CAP_USD } from "@/src/builder/job/estimate";
import { STAGE_WORDS, STAGES, type StageName } from "@/src/builder/job/names";

export interface Step {
  key: string;
  stages: StageName[];
  doing: string;
  says: string;
}

const TOGETHER: StageName[] = ["relationships", "frame", "facts"];

export const STEPS: Step[] = STAGES.flatMap((stage): Step[] => {
  if (TOGETHER.includes(stage) && stage !== TOGETHER[0]) return [];
  if (stage === TOGETHER[0]) {
    return [
      {
        key: "reading",
        stages: TOGETHER,
        doing: "How people feel about each other, and what happens and who knows what",
        says: "Chapter by chapter: each moment between two people, each event, and who learns what, when.",
      },
    ];
  }
  if (stage === "speech") {
    return [{ key: stage, stages: [stage], doing: STAGE_WORDS[stage].doing, says: STAGE_WORDS[stage].says }];
  }
  return [{ key: stage, stages: [stage], ...STAGE_WORDS[stage] }];
});

export const usd = (n: number) => (n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

/**
 * What carrying on is offered as: the paused build's cap now and the cap it would go on to, which leaves room for what is
 * left (half as much again, in half-dollars, at least fifty cents), never above the ceiling a cap can have. The page shows
 * the new cap and sends both with the form. Null when the cap is already at the ceiling: nothing is offered.
 */
export function carryOnOffer(capUsd: number, moreUsd: number): { fromCapUsd: number; toCapUsd: number } | null {
  const room = Math.max(0.5, Math.ceil(moreUsd * 1.5 * 2) / 2);
  const toCapUsd = Math.min(Number((capUsd + room).toFixed(2)), MAX_CAP_USD);
  return toCapUsd > capUsd ? { fromCapUsd: capUsd, toCapUsd } : null;
}

/** An estimate in words: "about $0.87", or "under $0.01" rather than "about under $0.01". */
export const aboutUsd = (n: number) => (n < 0.01 ? usd(n) : `about ${usd(n)}`);
