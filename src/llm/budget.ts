// A spending cap for a run of model calls, set around work with AsyncLocalStorage so the code that makes the calls needs
// no new parameters. callStructured asks to be admitted before every attempt; an attempt that would take what has been
// spent plus what is already in flight past the cap is refused by throwing BuildHalt, and so is every attempt after it.
// Calls already in flight finish and are recorded.
import { AsyncLocalStorage } from "node:async_hooks";
import type { LanguageModelUsage } from "ai";
import { costOf } from "./prices";

export type HaltReason = "cap" | "stopped";

export class BuildHalt extends Error {
  constructor(readonly reason: HaltReason, message: string) {
    super(message);
    this.name = "BuildHalt";
  }
}

export interface BudgetSource {
  /** Read at every admission: what has been spent (from the calls recorded), the cap as it stands, and whether the build was stopped. */
  check(): Promise<{ spentUsd: number; capUsd: number; stopped: boolean }>;
  /** Recorded on any call made inside the scope that names no run, so every paid call is attributable. */
  fallbackRunId?: string;
}

/** What a call is reserved at when its model has no price entry. */
const UNPRICED_CALL_USD = 0.02;
/** The output assumed for a call that sets no cap: reasoning models spend a few thousand tokens. */
const ASSUMED_OUTPUT_TOKENS = 6_000;

/** An estimate of the most a call is likely to cost, from the size of its request. */
export function reserveFor(model: string, requestBytes: number, maxOutputTokens?: number): number {
  const input = Math.ceil(requestBytes / 3.5);
  const usage: LanguageModelUsage = {
    inputTokens: input,
    inputTokenDetails: { noCacheTokens: input, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: maxOutputTokens ?? ASSUMED_OUTPUT_TOKENS,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  };
  return costOf(model, usage) ?? UNPRICED_CALL_USD;
}

export class BuildBudget {
  private reserved = 0;
  private inFlight = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: (() => void)[] = [];
  private halted: BuildHalt | null = null;

  constructor(readonly source: BudgetSource) {}

  get runId() {
    return this.source.fallbackRunId;
  }

  /** Why new calls are refused, once one has been. */
  get halt() {
    return this.halted;
  }

  /**
   * Reserves a call's likely cost, or throws BuildHalt. Admissions are made one at a time, so concurrent calls cannot all
   * pass the same check. Returns the release to call once the call's own row is recorded.
   */
  admit(usd: number): Promise<() => void> {
    const turn = this.queue.then(async () => {
      if (this.halted) throw this.halted;
      const { spentUsd, capUsd, stopped } = await this.source.check();
      if (stopped) throw (this.halted = new BuildHalt("stopped", "the author stopped the build"));
      if (spentUsd + this.reserved + usd > capUsd) {
        throw (this.halted = new BuildHalt("cap", `the cap of $${capUsd.toFixed(2)} would be passed`));
      }
      this.reserved += usd;
      this.inFlight += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.reserved -= usd;
        this.inFlight -= 1;
        if (!this.inFlight) for (const wake of this.idle.splice(0)) wake();
      };
    });
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  /** Resolves when no admitted call is in flight: a paused build waits for these before it reads what was spent. */
  drain(): Promise<void> {
    return this.inFlight ? new Promise((resolve) => this.idle.push(resolve)) : Promise.resolve();
  }
}

const scope = new AsyncLocalStorage<BuildBudget>();

export const currentBudget = () => scope.getStore();

/** Runs `work` with the budget in force for every model call it makes, however deep. */
export const withBudget = <T>(budget: BuildBudget, work: () => Promise<T>): Promise<T> => scope.run(budget, work);
