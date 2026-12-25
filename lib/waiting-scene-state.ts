export function waitingSceneState({
  allSet,
  waiting,
  askedFrom,
  answer,
  revealed,
}: {
  allSet: boolean;
  waiting: boolean;
  askedFrom: number | null;
  answer: number | undefined;
  revealed: number;
}) {
  const ready = !allSet && askedFrom !== null && answer !== undefined && answer > askedFrom && revealed <= askedFrom;
  return { visible: !allSet && (waiting || ready), ready };
}

export type WaitReason = "first" | "chapter" | "part" | "passage" | "offer";

export type WaitState =
  | { phase: "none" }
  | { phase: "stopped"; reason: "closed" | "unavailable" | "failed" | "refused" | "budget" | "offline" }
  | {
      phase: "waiting";
      reason: WaitReason;
      stage: "immediate" | "scene" | "activity" | "recall" | "long";
      nextAt: number | null;
    }
  | { phase: "ready"; destination: "passage" | "choices" | "ending" };

export type WaitStateInput = {
  /** Reader.tsx `closed`, derived from `liveView?.closed`. */
  closed: boolean;
  /** Reader.tsx `unavailableEdition`, from the edition's missing-story result. */
  unavailable: boolean;
  /** Terminal writer failure, from `liveView?.failed`, not a transient read error. */
  failed: boolean;
  /** A choice refusal still being reconciled, from `refusedChoiceNote.current`. */
  refused: boolean;
  /** Recoverable budget hold, from `liveView?.blocked` (`blockedWhy`). */
  budgetHold: boolean;
  /** Sample offline or a current `readIssue` for this story (transport outage). */
  transportOutage: boolean;
  /** Set paragraphs/data, from `set`/`seq.length`; this alone never makes prose readable. */
  dataArrived: boolean;
  /** An unread whole passage is permitted by `answer`, `revealed` and the current reveal mode. */
  passageReady: boolean;
  /** Choices are actually offered, from `choosing`. */
  choicesReady: boolean;
  /** The completed ending is readable, from `finished`. */
  endingReady: boolean;
  /** The active blank's cause: first open, chapter, part, passage, or delayed offer. */
  waitingFor: WaitReason | null;
  /** Elapsed time from the stable wait start, not chapter age. */
  elapsedMs: number;
};

/** Classify only content the reader may see; received data and readable passages are separate. */
export function classifyWaitState(input: WaitStateInput): WaitState {
  if (input.closed) return { phase: "stopped", reason: "closed" };
  if (input.unavailable) return { phase: "stopped", reason: "unavailable" };
  if (input.failed) return { phase: "stopped", reason: "failed" };
  if (input.refused) return { phase: "stopped", reason: "refused" };
  if (input.budgetHold) return { phase: "stopped", reason: "budget" };
  if (input.transportOutage) return { phase: "stopped", reason: "offline" };

  if (input.endingReady) return { phase: "ready", destination: "ending" };
  if (input.choicesReady) return { phase: "ready", destination: "choices" };
  if (input.passageReady) return { phase: "ready", destination: "passage" };

  if (input.waitingFor !== null) {
    const elapsedMs = Number.isFinite(input.elapsedMs) ? Math.max(0, input.elapsedMs) : 0;
    if (elapsedMs < 5_000) return { phase: "waiting", reason: input.waitingFor, stage: "immediate", nextAt: 5_000 };
    if (elapsedMs < 20_000) return { phase: "waiting", reason: input.waitingFor, stage: "scene", nextAt: 20_000 };
    if (elapsedMs < 45_000) return { phase: "waiting", reason: input.waitingFor, stage: "activity", nextAt: 45_000 };
    if (elapsedMs < 75_000) return { phase: "waiting", reason: input.waitingFor, stage: "recall", nextAt: 75_000 };
    return { phase: "waiting", reason: input.waitingFor, stage: "long", nextAt: null };
  }

  return { phase: "none" };
}

export type WaitIdentityInput =
  | { editionKey: string; kind: "choice"; chapter: number; choiceId: string }
  | { editionKey: string; kind: "passage"; chapter: number; after: number };

/** Key only the stable request boundary; polls, confirmation, and the arriving next chapter are not inputs. */
export function waitIdentity(input: WaitIdentityInput): string {
  const parts =
    input.kind === "choice"
      ? [input.editionKey, input.kind, input.chapter, input.choiceId]
      : [input.editionKey, input.kind, input.chapter, input.after];
  return JSON.stringify(parts);
}

export type WaitLatch = { identity: string; firstUnreadTarget: string; ready: boolean };

export type WaitLatchAction =
  | { type: "engage"; identity: string; firstUnreadTarget: string }
  | { type: "response"; identity: string; firstUnreadTarget: string; ready: boolean }
  | { type: "return" }
  | { type: "new-edition" }
  | { type: "rejected" }
  | { type: "terminal" };

/** Keep the first engaged target through responses; only the named user/edition exits clear it. */
export function waitLatchReducer(latch: WaitLatch | null, action: WaitLatchAction): WaitLatch | null {
  if (action.type === "return" || action.type === "new-edition" || action.type === "rejected" || action.type === "terminal") {
    return null;
  }
  if (action.type === "engage") {
    return latch ?? { identity: action.identity, firstUnreadTarget: action.firstUnreadTarget, ready: false };
  }
  if (!latch || latch.identity !== action.identity || !action.ready || latch.ready) return latch;
  return { ...latch, ready: true };
}
