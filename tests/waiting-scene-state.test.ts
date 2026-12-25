import { describe, expect, it } from "vitest";
import {
  classifyWaitState,
  passageIsReady,
  waitIdentity,
  waitLatchReducer,
  waitReturnTargetFor,
  type WaitCursor,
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
  hasView: true,
  pendingChoice: false,
  pendingPartEnd: false,
  awaitingOffer: false,
  blank: false,
  choicesReady: false,
  endingReady: false,
  elapsedMs: 0,
};

const classify = (overrides: Partial<WaitStateInput> = {}) => classifyWaitState({ ...base, ...overrides });

const w5Examples: [string, Partial<WaitStateInput>, WaitState][] = [
  ["first open", { hasView: false }, { phase: "waiting", reason: "first", stage: "immediate", nextAt: 5_000 }],
  ["choice pending", { pendingChoice: true }, { phase: "waiting", reason: "chapter", stage: "immediate", nextAt: 5_000 }],
  [
    "choice pending at a part end",
    { pendingChoice: true, pendingPartEnd: true },
    { phase: "waiting", reason: "part", stage: "immediate", nextAt: 5_000 },
  ],
  [
    "partial chapter",
    { blank: true, elapsedMs: 30_000 },
    { phase: "waiting", reason: "passage", stage: "activity", nextAt: 45_000 },
  ],
  ["delayed offer", { awaitingOffer: true }, { phase: "waiting", reason: "offer", stage: "immediate", nextAt: 5_000 }],
  ["failed", { failed: true }, { phase: "stopped", reason: "failed" }],
  ["closed", { closed: true, endingReady: true }, { phase: "stopped", reason: "closed" }],
  ["ready while engaged", { choicesReady: true, pendingChoice: true }, { phase: "ready", destination: "choices" }],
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
    expect(classify({ blank: true, elapsedMs })).toEqual({
      phase: "waiting",
      reason: "passage",
      stage,
      nextAt,
    });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_VALUE])(
    "treats non-finite or huge elapsed time (%s) as long",
    (elapsedMs) => {
      expect(classify({ blank: true, elapsedMs })).toEqual({
        phase: "waiting",
        reason: "passage",
        stage: "long",
        nextAt: null,
      });
    },
  );

  it("prioritizes stopped, ending, and choice states before a blank", () => {
    expect(classify({ closed: true, failed: true, blank: true, endingReady: true })).toEqual({
      phase: "stopped",
      reason: "closed",
    });
    expect(classify({ failed: true, choicesReady: true, blank: true })).toEqual({
      phase: "stopped",
      reason: "failed",
    });
    expect(classify({ endingReady: true, choicesReady: true, blank: true })).toEqual({
      phase: "ready",
      destination: "ending",
    });
    expect(classify({ choicesReady: true, blank: true })).toEqual({ phase: "ready", destination: "choices" });
  });

  it("stops a pending wait when a closed-world poll arrives", () => {
    expect(classify({ closed: true, pendingChoice: true, blank: true, elapsedMs: 75_000 })).toEqual({
      phase: "stopped",
      reason: "closed",
    });
  });

  it("classifies a Reader blank as a passage wait", () => {
    expect(classify({ blank: true })).toEqual({ phase: "waiting", reason: "passage", stage: "immediate", nextAt: 5_000 });
  });

  it("returns none when Reader is not blank and nothing else is ready or waiting", () => {
    expect(classify({ blank: false })).toEqual({ phase: "none" });
  });

  it("lets a pending choice reason beat a passage blank", () => {
    expect(classify({ pendingChoice: true, blank: true })).toEqual({
      phase: "waiting",
      reason: "chapter",
      stage: "immediate",
      nextAt: 5_000,
    });
  });

  it("lets a pending part-end choice reason beat a passage blank", () => {
    expect(classify({ pendingChoice: true, pendingPartEnd: true, blank: true })).toEqual({
      phase: "waiting",
      reason: "part",
      stage: "immediate",
      nextAt: 5_000,
    });
  });

  it("changes the reason from pending chapter to partial passage without changing choice identity", () => {
    const acceptedChoice: WaitIdentityInput = {
      editionKey: "edition-7",
      kind: "choice",
      acceptedChapter: 3,
      choiceId: "take-the-lantern",
    };
    const snapshots = [
      { currentChapter: 3, acceptedChapter: 3, state: classify({ pendingChoice: true }) },
      { currentChapter: 4, acceptedChapter: 3, state: classify({ blank: true, elapsedMs: 30_000 }) },
    ];
    const identities = snapshots.map((snapshot) =>
      waitIdentity({ ...acceptedChoice, acceptedChapter: snapshot.acceptedChapter }),
    );

    expect(snapshots[0].state).toMatchObject({ phase: "waiting", reason: "chapter" });
    expect(snapshots[1].state).toMatchObject({ phase: "waiting", reason: "passage" });
    expect(identities[0]).toBe(identities[1]);
    expect(
      waitIdentity({ ...acceptedChoice, acceptedChapter: snapshots[1].currentChapter }),
    ).not.toBe(identities[0]);
  });
});

describe("waitIdentity", () => {
  it("keys a first open by edition and begin request", () => {
    expect(waitIdentity({ editionKey: "edition-7", kind: "first", beginKey: "begin-42" })).toBe(
      '["edition-7","first","begin-42"]',
    );
  });

  it("stays tied to the accepted choice across polls, confirmation, and next-chapter arrival", () => {
    const snapshots = [
      { poll: 1, acceptedChapter: 3, currentChapter: 3, confirmed: false },
      { poll: 2, acceptedChapter: 3, currentChapter: 3, confirmed: true },
      { poll: 3, acceptedChapter: 3, currentChapter: 4, confirmed: true },
    ] as const;
    const identities = snapshots.map((snapshot) =>
      waitIdentity({
        editionKey: "edition-7",
        kind: "choice",
        acceptedChapter: snapshot.acceptedChapter,
        choiceId: "take-the-lantern",
      }),
    );

    expect(identities).toEqual([
      '["edition-7","choice",3,"take-the-lantern"]',
      '["edition-7","choice",3,"take-the-lantern"]',
      '["edition-7","choice",3,"take-the-lantern"]',
    ]);
    expect(
      waitIdentity({
        editionKey: "edition-7",
        kind: "choice",
        acceptedChapter: snapshots[2].currentChapter,
        choiceId: "take-the-lantern",
      }),
    ).not.toBe(identities[0]);
  });

  it("keys a passage wait by its requested boundary", () => {
    expect(waitIdentity({ editionKey: "edition-7", kind: "passage", chapter: 4, after: 9 })).toBe(
      '["edition-7","passage",4,9]',
    );
  });

  it("uses the previous accepted-choice identity for a delayed offer", () => {
    const previousChoice: WaitIdentityInput = {
      editionKey: "edition-7",
      kind: "choice",
      acceptedChapter: 3,
      choiceId: "take-the-lantern",
    };
    expect(waitIdentity(previousChoice)).toBe('["edition-7","choice",3,"take-the-lantern"]');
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
    latch = waitLatchReducer(latch, { type: "response", identity, ready: false });
    latch = waitLatchReducer(latch, { type: "response", identity, ready: true });
    latch = waitLatchReducer(latch, { type: "response", identity, ready: false });

    expect(latch).toEqual({ identity, firstUnreadTarget: "paragraph-12", ready: true });
  });

  it("starts a new latch when a different wait is engaged", () => {
    const latchA = waitLatchReducer(null, { type: "engage", identity: "A", firstUnreadTarget: "paragraph-A" });
    const readyA = waitLatchReducer(latchA, { type: "response", identity: "A", ready: true });
    const latchB = waitLatchReducer(readyA, { type: "engage", identity: "B", firstUnreadTarget: "paragraph-B" });

    expect(latchB).toEqual({ identity: "B", firstUnreadTarget: "paragraph-B", ready: false });
  });

  it("clears on explicit return, edition change, rejection, and terminal state", () => {
    const latch: WaitLatch = { identity: "wait-1", firstUnreadTarget: "paragraph-2", ready: true };
    expect(waitLatchReducer(latch, { type: "return" })).toBeNull();
    expect(waitLatchReducer(latch, { type: "new-edition" })).toBeNull();
    expect(waitLatchReducer(latch, { type: "rejected" })).toBeNull();
    expect(waitLatchReducer(latch, { type: "terminal" })).toBeNull();
  });
});

describe("engaged passage handoff", () => {
  const cursor: WaitCursor = {
    chapter: 2,
    shown: 4,
    targetChapter: 2,
  };

  it("does not mark a passage ready until a later passage boundary closes", () => {
    expect(passageIsReady(cursor, 2, undefined, 4)).toBe(false);
    expect(passageIsReady(cursor, 2, 4, 4)).toBe(false);
    expect(passageIsReady(cursor, 2, 5, 5)).toBe(true);
  });

  it("latches a newly visible first passage in the target chapter without a Continue boundary", () => {
    const choiceCursor = { ...cursor, chapter: 1, shown: 3, targetChapter: 2 };
    expect(passageIsReady(choiceCursor, 2, undefined, 0)).toBe(false);
    expect(passageIsReady(choiceCursor, 2, undefined, 3)).toBe(true);
  });

  it("returns to the first unread beat, choices, or the ending without an anchor fallback for a cursor", () => {
    expect(waitReturnTargetFor("passage", cursor, "beat-new-paragraph", 2, [{ id: "old" }, { id: "new-paragraph" }])).toBe("beat-new-paragraph");
    expect(waitReturnTargetFor("choices", cursor, null)).toBe("reading-choices");
    expect(waitReturnTargetFor("ending", cursor, null)).toBe("bound-heading");
    expect(waitReturnTargetFor("passage", null, null)).toBe("reading-anchor");
    expect(waitReturnTargetFor("passage", { ...cursor, targetChapter: 3 }, "chapter-3", 3)).toBe("chapter-3");
  });

  it("finds the first new paragraph when a chapter arrives after the wait was engaged", () => {
    const chapterCursor = { ...cursor, targetChapter: 3 };
    expect(waitReturnTargetFor("passage", chapterCursor, "chapter-3", 3, [{ id: "first-new" }, { id: "next" }])).toBe("beat-first-new");
  });
});
