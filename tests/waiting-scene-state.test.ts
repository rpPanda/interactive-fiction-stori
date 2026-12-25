import { describe, expect, it } from "vitest";
import {
  classifyWaitState,
  waitIdentity,
  waitLatchReducer,
  type WaitIdentityInput,
  type WaitLatch,
  type WaitState,
  type WaitStateInput,
} from "@/lib/waiting-scene-state";

const base: WaitStateInput = {
  closed: false,
  unavailable: false,
  failed: false,
  refused: false,
  budgetHold: false,
  transportOutage: false,
  dataArrived: false,
  passageReady: false,
  choicesReady: false,
  endingReady: false,
  waitingFor: null,
  elapsedMs: 0,
};

const classify = (overrides: Partial<WaitStateInput> = {}) => classifyWaitState({ ...base, ...overrides });

const w5Examples: [string, Partial<WaitStateInput>, WaitState][] = [
  ["first open", { waitingFor: "first", elapsedMs: 0 }, { phase: "waiting", reason: "first", stage: "immediate", nextAt: 5_000 }],
  ["choice pending", { waitingFor: "chapter", elapsedMs: 12_000 }, { phase: "waiting", reason: "chapter", stage: "scene", nextAt: 20_000 }],
  [
    "partial chapter",
    { dataArrived: true, waitingFor: "passage", elapsedMs: 30_000 },
    { phase: "waiting", reason: "passage", stage: "activity", nextAt: 45_000 },
  ],
  [
    "show-all at its current live edge",
    { dataArrived: true, waitingFor: "chapter", elapsedMs: 5_000 },
    { phase: "waiting", reason: "chapter", stage: "scene", nextAt: 20_000 },
  ],
  ["delayed offer", { waitingFor: "offer", elapsedMs: 20_000 }, { phase: "waiting", reason: "offer", stage: "activity", nextAt: 45_000 }],
  ["failed", { failed: true, waitingFor: "passage" }, { phase: "stopped", reason: "failed" }],
  ["closed", { closed: true, passageReady: true }, { phase: "stopped", reason: "closed" }],
  ["ready while engaged", { choicesReady: true, waitingFor: "chapter" }, { phase: "ready", destination: "choices" }],
];

describe("classifyWaitState", () => {
  it.each(w5Examples)("gives W5 the %s example", (_name, input, expected) => {
    expect(classify(input)).toEqual(expected);
  });

  it.each([
    [4_999, "immediate", 5_000],
    [5_000, "scene", 20_000],
    [19_999, "scene", 20_000],
    [20_000, "activity", 45_000],
    [44_999, "activity", 45_000],
    [45_000, "recall", 75_000],
    [74_999, "recall", 75_000],
    [75_000, "long", null],
  ] as const)("uses elapsed threshold %i", (elapsedMs, stage, nextAt) => {
    expect(classify({ waitingFor: "passage", elapsedMs })).toEqual({
      phase: "waiting",
      reason: "passage",
      stage,
      nextAt,
    });
  });

  it("prioritizes stopped states, then readable content, over a wait", () => {
    expect(classify({ closed: true, failed: true, passageReady: true, waitingFor: "first" })).toEqual({
      phase: "stopped",
      reason: "closed",
    });
    expect(classify({ failed: true, passageReady: true, waitingFor: "passage" })).toEqual({
      phase: "stopped",
      reason: "failed",
    });
    expect(classify({ passageReady: true, waitingFor: "offer" })).toEqual({ phase: "ready", destination: "passage" });
  });

  it("keeps arrived fragments waiting until the reveal rules permit a passage", () => {
    // Reader.tsx:839 gates longWait on `set === 0`, excluding waits with a short mid-chapter fragment already set.
    expect(classify({ dataArrived: true, passageReady: false, waitingFor: "passage", elapsedMs: 75_000 })).toEqual({
      phase: "waiting",
      reason: "passage",
      stage: "long",
      nextAt: null,
    });
  });

  it("returns ready content even after the chapter is all set", () => {
    // Reader.tsx:834-835 and the legacy helper gate visibility on `!allSet`, removing the ready scene at completion.
    // This API intentionally has no `allSet` gate: the caller supplies actual passage readiness instead.
    expect(classify({ dataArrived: true, passageReady: true })).toEqual({ phase: "ready", destination: "passage" });
  });

  it("targets choices when only the choice offer is ready", () => {
    expect(classify({ choicesReady: true })).toEqual({ phase: "ready", destination: "choices" });
  });

  it("returns none when there is no stopped, ready, or waiting state", () => {
    expect(classify()).toEqual({ phase: "none" });
  });
});

describe("waitIdentity", () => {
  it("stays tied to the accepted choice across polls, confirmation, and its next chapter", () => {
    const acceptedChoice: WaitIdentityInput = {
      editionKey: "edition-7",
      kind: "choice",
      chapter: 3,
      choiceId: "take-the-lantern",
    };
    const identity = waitIdentity(acceptedChoice);

    // The confirmed/arriving chapter and poll number are deliberately not identity inputs.
    expect(identity).toBe('["edition-7","choice",3,"take-the-lantern"]');
    expect(waitIdentity(acceptedChoice)).toBe(identity);
  });

  it("keys a passage wait by its requested boundary", () => {
    expect(waitIdentity({ editionKey: "edition-7", kind: "passage", chapter: 4, after: 9 })).toBe(
      '["edition-7","passage",4,9]',
    );
  });
});

describe("waitLatchReducer", () => {
  it("keeps the first target and latches readiness across successive responses", () => {
    const identity = '["edition-7","choice",3,"take-the-lantern"]';
    let latch: WaitLatch | null = waitLatchReducer(null, {
      type: "engage",
      identity,
      firstUnreadTarget: "paragraph-12",
    });
    latch = waitLatchReducer(latch, { type: "response", identity, firstUnreadTarget: "paragraph-14", ready: false });
    latch = waitLatchReducer(latch, { type: "response", identity, firstUnreadTarget: "choices", ready: true });
    latch = waitLatchReducer(latch, { type: "response", identity, firstUnreadTarget: "paragraph-18", ready: false });

    expect(latch).toEqual({ identity, firstUnreadTarget: "paragraph-12", ready: true });
  });

  it("clears on explicit return, edition change, rejection, and terminal state", () => {
    const latch: WaitLatch = { identity: "wait-1", firstUnreadTarget: "paragraph-2", ready: true };
    expect(waitLatchReducer(latch, { type: "return" })).toBeNull();
    expect(waitLatchReducer(latch, { type: "new-edition" })).toBeNull();
    expect(waitLatchReducer(latch, { type: "rejected" })).toBeNull();
    expect(waitLatchReducer(latch, { type: "terminal" })).toBeNull();
  });
});
