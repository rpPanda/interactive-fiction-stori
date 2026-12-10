// Runs several bots at once, each reading its own story, under one run budget: when the cap would be passed the bots in
// flight stop where they are and no new story is begun.
import { runBot, type BotDeps } from "./bot";
import { summarize } from "./report";
import type { BotBudget } from "./spend";
import type { BeginSpec, RunConfig, RunReport, StoryReport } from "./types";

export interface RunInput {
  config: RunConfig;
  runId: string;
  /** How each story is begun. */
  start: "shelf" | "ask";
  /** The bot's settings and the engine and clock it reads by; its `halted` is the run's own. */
  bot: Omit<BotDeps, "halted">;
  budget: BotBudget | null;
  onStory?: (report: StoryReport) => void;
}

export async function runBots(input: RunInput): Promise<RunReport> {
  const { config } = input;
  const specs: BeginSpec[] = Array.from({ length: config.stories }, (_, index) => ({
    index,
    seed: config.seed,
    readerId: `botrun:${input.runId}:${index}`,
    length: config.length,
    genre: config.genre,
    start: input.start,
    cast: config.cast,
    seat: config.seat,
  }));
  const deps: BotDeps = { ...input.bot, halted: () => input.budget?.stopped ?? null };
  const done: StoryReport[] = [];
  let next = 0;
  const worker = async () => {
    for (;;) {
      // A story is not begun once the cap has been reached: it would only be refused.
      if (deps.halted()) return;
      const spec = specs[next++];
      if (!spec) return;
      const report = await runBot(spec, deps);
      done.push(report);
      input.onStory?.(report);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(config.concurrency, specs.length)) }, worker));
  done.sort((a, b) => a.index - b.index);
  return summarize(config, done, input.budget?.spentUsd ?? done.reduce((n, s) => n + (s.audit?.costUsd ?? 0), 0), deps.halted());
}
