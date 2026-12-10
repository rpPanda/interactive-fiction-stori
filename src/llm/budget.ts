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
  /**
   * Admit a call while what has been spent plus what is in flight is under the cap, whatever the call's own worst case, so the cap
   * is spent by what calls cost and not held back for a worst case: the total can pass the cap by at most the last admitted call's
   * worst case. Otherwise a call is admitted only when its worst case fits in what is left.
   */
  perCall?: boolean;
}

/**
 * The most a call under a budget may write. Reservations are made against this ceiling, so it is also the most a call
 * can cost in output; the longest answer a stage has needed is about 22,000 tokens.
 */
export const BUILD_MAX_OUTPUT_TOKENS = 40_000;

/**
 * The most a call can cost, rounded up to the cent: its input at one token a byte of the whole request (the bound
 * `tokenBound` gives: system, rendered input, schema and framing, which no tokenizer beats) and the output ceiling. Null
 * when the model has no price, since its cost cannot then be kept to a cap.
 */
export function reserveFor(model: string, inputTokens: number, maxOutputTokens: number): number | null {
  const usage: LanguageModelUsage = {
    inputTokens,
    inputTokenDetails: { noCacheTokens: inputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: maxOutputTokens,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  };
  const usd = costOf(model, usage);
  return usd === null ? null : Math.ceil(Math.round(usd * 1e6) / 1e4) / 100;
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
   * Reserves a call's cost, or throws BuildHalt. Admissions and releases go through one queue, one at a time, so a call
   * that ends while an admission holds its snapshot of what was spent is counted in the reservation or in the snapshot,
   * never in neither. Returns the release to call once the call's own row is recorded.
   */
  admit(usd: number): Promise<() => void> {
    const turn = this.queue.then(async () => {
      if (this.halted) throw this.halted;
      const { spentUsd, capUsd, stopped } = await this.source.check();
      if (stopped) throw (this.halted = new BuildHalt("stopped", "the author stopped the build"));
      if (this.source.perCall ? spentUsd + this.reserved >= capUsd : spentUsd + this.reserved + usd > capUsd) {
        throw (this.halted = new BuildHalt("cap", `the cap of $${capUsd.toFixed(2)} ${this.source.perCall ? "is reached" : "would be passed"}`));
      }
      this.reserved += usd;
      this.inFlight += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.queue = this.queue.then(() => {
          this.reserved -= usd;
          this.inFlight -= 1;
          if (!this.inFlight) for (const wake of this.idle.splice(0)) wake();
        });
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

/**
 * A cap on one run inside whatever cap is already in force: a call is reserved against this cap first and then against
 * the budget above it, so a run's own limit holds before each paid attempt, its retries and its sub-agents' calls, which
 * run under this budget. What a finished call cost is counted here and up the chain with `note`.
 *
 * With `perCall` (an agent's run, whose steps cost a small part of their worst case) a call is admitted while the run is under its cap, so the
 * cap is spent by what steps really cost, and the run passes it by at most one call's worst case. The budget above is still held to every
 * call's worst case, so a build's or a reader's cap is never passed.
 */
export class RunBudget extends BuildBudget {
  private readonly spent: { usd: number };

  constructor(
    capUsd: number,
    private readonly parent?: BuildBudget,
    options: { perCall?: boolean } = {},
  ) {
    const spent = { usd: 0 };
    super({ check: async () => ({ spentUsd: spent.usd, capUsd, stopped: false }), fallbackRunId: parent?.runId, perCall: options.perCall });
    this.spent = spent;
  }

  override async admit(usd: number): Promise<() => void> {
    const own = await super.admit(usd);
    try {
      const above = this.parent ? await this.parent.admit(usd) : null;
      return () => {
        own();
        above?.();
      };
    } catch (e) {
      own();
      throw e;
    }
  }

  /** Reserves against this run's cap and the run caps above it, not the build's budget above those: for a call the site pays for. */
  async admitRuns(usd: number): Promise<() => void> {
    const own = await super.admit(usd);
    try {
      const above = this.parent instanceof RunBudget ? await this.parent.admitRuns(usd) : null;
      return () => {
        own();
        above?.();
      };
    } catch (e) {
      own();
      throw e;
    }
  }

  note(usd: number) {
    this.spent.usd += usd;
    if (this.parent instanceof RunBudget) this.parent.note(usd);
  }
}

const scope = new AsyncLocalStorage<BuildBudget>();

export const currentBudget = () => scope.getStore();

/** Runs `work` with the budget in force for every model call it makes, however deep. */
export const withBudget = <T>(budget: BuildBudget, work: () => Promise<T>): Promise<T> => scope.run(budget, work);
