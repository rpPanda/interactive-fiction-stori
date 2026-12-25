export type WaitReason = "first" | "chapter" | "part" | "passage" | "offer";

export type WaitState =
  | { phase: "none" }
  | { phase: "stopped"; reason: "closed" | "unavailable" | "failed" | "refused" | "budget" | "offline" }
  | {
      phase: "waiting";
      reason: WaitReason;
      stage: "immediate" | "scene" | "activity" | "recall" | "long";
      nextAt: number | null; // elapsed milliseconds from the wait start, or null after the final threshold
    }
  | { phase: "ready"; destination: "passage" | "choices" | "ending" }; // W5 derives passage from an engaged latch

export type WaitStateInput = {
  /** Reader.tsx `closed`: the live or journey view is closed, or this live story was recorded closed. */
  closed: boolean;
  /** Reader.tsx `unavailableEdition`, from the edition's missing-story result. */
  unavailable: boolean;
  /** Terminal writer failure, from `liveView?.failed`, not a transient read error. */
  failed: boolean;
  /** A choice refusal still being reconciled, from Reader.tsx `choiceRefused` for this story. */
  refused: boolean;
  /** Recoverable budget hold, from `liveView?.blocked` (`blockedWhy`). */
  budgetHold: boolean;
  /** Sample offline or a current `readIssue` for this story (transport outage). */
  transportOutage: boolean;
  /** A `view`/`current` exists, from Reader.tsx `view` and `current`. */
  hasView: boolean;
  /** The current chapter has an accepted or optimistic choice pending, from Reader.tsx `pending`. */
  pendingChoice: boolean;
  /** A pending choice crosses a part boundary, from `partEnd` (`endsPart`/`actBreak`). */
  pendingPartEnd: boolean;
  /** The chapter is read but its choice offer has not arrived, from `awaitingOffer`. */
  awaitingOffer: boolean;
  /**
   * Reader.tsx `blank`: `!unavailable && !allSet && (showAll || waiting)`.
   * True means nothing new is readable at the live edge while more is coming.
   */
  blank: boolean;
  /** Choices are actually offered, from `choosing`. */
  choicesReady: boolean;
  /** The completed ending is readable, from `finished`. */
  endingReady: boolean;
  /** Elapsed time from the stable wait start, not chapter age. */
  elapsedMs: number;
};

/**
 * Stopped and ready states outrank waiting. A closed phase stays closed; Reader still renders an ending from `finished`.
 * Passage readiness after engagement is owned by W5's latch, not recomputed here.
 */
export function classifyWaitState(input: WaitStateInput): WaitState {
  if (input.closed) return { phase: "stopped", reason: "closed" };
  if (input.unavailable) return { phase: "stopped", reason: "unavailable" };
  if (input.failed) return { phase: "stopped", reason: "failed" };
  if (input.refused) return { phase: "stopped", reason: "refused" };
  if (input.budgetHold) return { phase: "stopped", reason: "budget" };
  if (input.transportOutage) return { phase: "stopped", reason: "offline" };

  if (input.endingReady) return { phase: "ready", destination: "ending" };
  if (input.choicesReady) return { phase: "ready", destination: "choices" };

  const reason: WaitReason | null = !input.hasView
    ? "first"
    : input.pendingChoice && input.pendingPartEnd
      ? "part"
      : input.pendingChoice
        ? "chapter"
        : input.awaitingOffer
          ? "offer"
          : input.blank
            ? "passage"
            : null;

  if (reason !== null) {
    const elapsedMs = Number.isFinite(input.elapsedMs) ? Math.max(0, input.elapsedMs) : Number.POSITIVE_INFINITY;
    if (elapsedMs < 5_000) return { phase: "waiting", reason, stage: "immediate", nextAt: 5_000 };
    if (elapsedMs < 20_000) return { phase: "waiting", reason, stage: "scene", nextAt: 20_000 };
    if (elapsedMs < 45_000) return { phase: "waiting", reason, stage: "activity", nextAt: 45_000 };
    if (elapsedMs < 75_000) return { phase: "waiting", reason, stage: "recall", nextAt: 75_000 };
    return { phase: "waiting", reason, stage: "long", nextAt: null };
  }

  return { phase: "none" };
}

export type WaitIdentityInput =
  | { editionKey: string; kind: "first"; beginKey: string }
  | { editionKey: string; kind: "choice"; acceptedChapter: number; choiceId: string }
  | { editionKey: string; kind: "passage"; chapter: number; after: number };

/**
 * First opens key by edition/begin request; choices key by the chapter captured when accepted; passages key by
 * their requested boundary. A delayed offer reuses its previous accepted-choice key, not a poll identity.
 */
export function waitIdentity(input: WaitIdentityInput): string {
  const parts = input.kind === "first"
    ? [input.editionKey, input.kind, input.beginKey]
    : input.kind === "choice"
      ? [input.editionKey, input.kind, input.acceptedChapter, input.choiceId]
      : [input.editionKey, input.kind, input.chapter, input.after];
  return JSON.stringify(parts);
}

export type WaitLatch = { identity: string; firstUnreadTarget: string; ready: boolean };

export type WaitCursor = {
  chapter: number;
  shown: number;
  targetChapter: number;
};

export type WaitDestination = "passage" | "choices" | "ending";

/** A passage is ready after its boundary closes or new readable material is visible beyond the saved point. */
export function passageIsReady(
  cursor: WaitCursor | null,
  currentChapter: number | undefined,
  answer: number | undefined,
  shown: number,
): boolean {
  const savedPoint = cursor && currentChapter === cursor.chapter ? cursor.shown : 0;
  return Boolean(
    cursor &&
      currentChapter !== undefined &&
      currentChapter >= cursor.targetChapter &&
      ((answer !== undefined && answer > savedPoint) || shown > savedPoint),
  );
}

/** Return to the chosen destination, or the first unread beat captured when the wait was engaged. */
export function waitReturnTargetFor(
  destination: WaitDestination,
  cursor: WaitCursor | null,
  firstUnreadTarget: string | null,
  currentChapter?: number,
  paragraphs: ReadonlyArray<{ id: string }> = [],
): string {
  if (destination === "choices") return "reading-choices";
  if (destination === "ending") return "bound-heading";
  if (!cursor) return "reading-anchor";
  const paragraph =
    currentChapter === cursor.targetChapter
      ? (firstUnreadTarget ? paragraphs.find((item) => `beat-${item.id}` === firstUnreadTarget) : undefined) ??
        paragraphs[cursor.targetChapter === cursor.chapter ? cursor.shown : 0]
      : undefined;
  return paragraph ? `beat-${paragraph.id}` : `chapter-${cursor.targetChapter}`;
}

export type WaitLatchAction =
  | { type: "engage"; identity: string; firstUnreadTarget: string }
  | { type: "response"; identity: string; ready: boolean }
  | { type: "return" }
  | { type: "new-edition" }
  | { type: "rejected" }
  | { type: "terminal" };

/**
 * W5 dispatches `response` on every classification change, including local reveals. Keep the first target;
 * W5 records the first unread target at `engage`, then dispatches `ready: true` when content beyond it,
 * choices, or an ending becomes readable. When only passage content is ready, W5 composes the `passage`
 * destination from this latch. Only explicit return, edition change, rejection, or terminal state clears it.
 */
export function waitLatchReducer(latch: WaitLatch | null, action: WaitLatchAction): WaitLatch | null {
  if (action.type === "return" || action.type === "new-edition" || action.type === "rejected" || action.type === "terminal") {
    return null;
  }
  if (action.type === "engage") {
    if (latch?.identity === action.identity) return latch;
    return { identity: action.identity, firstUnreadTarget: action.firstUnreadTarget, ready: false };
  }
  if (!latch || latch.identity !== action.identity || !action.ready || latch.ready) return latch;
  return { ...latch, ready: true };
}
