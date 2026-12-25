import { describe, expect, it } from "vitest";
import {
  aggregateCostReport,
  formatCostReport,
  parseCostWindow,
  type CostCall,
  type CostChapter,
  type CostChoice,
  type CostMilestone,
  type CostPoolLink,
  type CostStory,
} from "@/src/story/cost-report";

const from = new Date("2026-12-01T00:00:00.000Z");
const to = new Date("2026-12-16T00:00:00.000Z");
const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`);

function call(overrides: Partial<CostCall> & Pick<CostCall, "id">): CostCall {
  return {
    createdAt: at(3),
    costUsd: "0.010000",
    keyOwner: null,
    stage: "story-chapter",
    unit: null,
    attempt: 1,
    fallbackUsed: false,
    cachedInputTokens: null,
    site: null,
    ...overrides,
  };
}

describe("cost report", () => {
  it("reconciles each ledger ID once and separates branch, shelf, planning, payer, retry, cache, and unknown costs", () => {
    const calls = [
      // write.ts: story/<id>/<chapter>/<branch>; the first chapter's empty branch is stored as "start".
      call({ id: "chosen-start", unit: "story/read-1/1/start", costUsd: "0.040000", cachedInputTokens: 100 }),
      // This is a separately billed retry on the selected branch, not an extra charge layered onto the first attempt.
      call({ id: "chosen-retry", unit: "story/read-1/2/left", costUsd: "0.060000", keyOwner: "reader-key", attempt: 2 }),
      // choice.make after chapter 1 selected "left", so this sibling is confirmed unused.
      call({ id: "unused", unit: "story/read-1/2/right", costUsd: "0.060000", keyOwner: "reader-key" }),
      // No choice.make after chapter 2: this branch is still undecided at the report cutoff.
      call({ id: "pending", unit: "story/read-1/3/follow", costUsd: "0.040000" }),
      // chronicler/chronicle.ts uses chronicle/<story>/<through>, linked to the story but not a prose branch.
      call({ id: "chronicle", stage: "story-chronicler", unit: "chronicle/read-1/3", costUsd: "0.000000" }),
      // shelf.ts creates this actor=shelf template and leaves its shared title row without a begin key.
      call({ id: "shelf", unit: "story/shelf-1/1/start", costUsd: "0.020000" }),
      // pool.ts uses pool/<world>/<timestamp> for planning; recognized as planning, not guessed to a story.
      call({ id: "pool-plan", stage: "story-plan", unit: "pool/world-1/1730000000000", costUsd: "0.000000" }),
      // No unit or story foreign key: its cost is unknown, and its null price is not replaced with a reservation.
      call({ id: "unknown", stage: "story-chapter", unit: null, costUsd: null, keyOwner: "reader-key" }),
      // A cache/replay view of an existing ledger row cannot charge its call ID a second time.
      call({ id: "chosen-start", unit: "story/read-1/1/start", costUsd: "0.040000", cachedInputTokens: 100 }),
      // The exclusive --to boundary is not part of either the ledger or the cohort.
      call({ id: "after-to", unit: "story/read-1/2/left", costUsd: "1.000000", createdAt: to }),
    ];
    const stories: CostStory[] = [
      { storyId: "read-1", createdAt: at(2), actor: "reader", length: "short", targetChapters: 4 },
      { storyId: "shelf-1", createdAt: at(1), actor: "shelf", length: "short", targetChapters: 4 },
    ];
    const chapters: CostChapter[] = [
      { storyId: "read-1", number: 1, branch: "", complete: true, createdAt: at(2), completionEvidenceAt: null },
      { storyId: "read-1", number: 2, branch: "left", complete: true, createdAt: at(3), completionEvidenceAt: null },
      { storyId: "read-1", number: 2, branch: "right", complete: true, createdAt: at(3), completionEvidenceAt: null },
      { storyId: "read-1", number: 3, branch: "follow", complete: true, createdAt: at(3), completionEvidenceAt: null },
    ];
    const choices: CostChoice[] = [{ storyId: "read-1", after: 1, action: "left", createdAt: at(3) }];
    const poolLinks: CostPoolLink[] = [{ storyId: "shelf-1", sharedShelf: true, ask: false }];

    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories,
      milestones: [],
      milestoneTablePresent: true,
      chapters,
      choices,
      poolLinks,
    });

    expect(report).toMatchObject({
      calls: 8,
      pricedCalls: 7,
      unpricedCalls: 1,
      knownUsdMicros: 220_000,
      cacheReadCalls: 1,
      cachedInputTokens: 100,
      reconciliationDifferenceMicros: 0,
    });
    expect(report.buckets.chosen.knownUsdMicros).toBe(100_000);
    expect(report.buckets.unused.knownUsdMicros).toBe(60_000);
    expect(report.buckets.pending.knownUsdMicros).toBe(40_000);
    expect(report.buckets.shelf.knownUsdMicros).toBe(20_000);
    expect(report.buckets.planning.knownUsdMicros).toBe(0);
    expect(report.buckets.other.calls).toBe(1);
    expect(report.buckets.unknown.unpricedCalls).toBe(1);
    expect(report.site.knownUsdMicros).toBe(100_000);
    expect(report.readerKey.knownUsdMicros).toBe(120_000);
    expect(report.site.knownUsdMicros + report.readerKey.knownUsdMicros).toBe(report.knownUsdMicros);
    expect(report.scriptedOrUnknownLengths.short.knownUsdMicros + report.unallocatedOverhead.knownUsdMicros).toBe(report.knownUsdMicros);
    expect(report.retries).toMatchObject({ calls: 1, knownUsdMicros: 60_000 });
    expect(report.unknownAttribution).toMatchObject({ calls: 2, unpricedCalls: 1 });
    expect(report.unallocatedOverhead).toMatchObject({ knownUsdMicros: 20_000, unpricedCalls: 1 });
    expect(report.readerObservedLengths.short.starts).toBe(0);
    expect(report.scriptedOrUnknownLengths.short).toMatchObject({
      starts: 1,
      engineOnlyCompletions: 0,
      incompleteAtTo: 1,
      knownUsdMicros: 200_000,
      usdPerStartMicros: 200_000,
      usdPerEngineCompletionMicros: null,
    });
  });

  it("includes abandoned starts and leaves post-cutoff engine completion unknown", () => {
    const stories: CostStory[] = [
      { storyId: "finished", createdAt: at(2), actor: "reader", length: "medium", targetChapters: 2 },
      { storyId: "abandoned", createdAt: at(3), actor: "reader", length: "medium", targetChapters: 2 },
      { storyId: "late", createdAt: at(4), actor: "reader", length: "medium", targetChapters: 2 },
    ];
    const calls = [
      call({ id: "finished-start", unit: "story/finished/1/start", costUsd: "0.100000" }),
      // "start" is a valid action key on later chapters; only chapter one uses it as the empty-branch marker.
      call({ id: "finished-end", unit: "story/finished/2/start", costUsd: "0.020000" }),
      call({ id: "abandoned-start", unit: "story/abandoned/1/start", costUsd: "0.030000" }),
      call({ id: "late-start", unit: "story/late/1/start", costUsd: "0.050000" }),
      call({ id: "late-finish", unit: "story/late/2/exit", costUsd: "0.070000", createdAt: at(16) }),
    ];
    const chapters: CostChapter[] = [
      { storyId: "finished", number: 1, branch: "", complete: true, createdAt: at(2), completionEvidenceAt: null },
      { storyId: "finished", number: 2, branch: "start", complete: true, createdAt: at(4), completionEvidenceAt: at(10) },
      { storyId: "abandoned", number: 1, branch: "", complete: true, createdAt: at(3), completionEvidenceAt: null },
      { storyId: "late", number: 1, branch: "", complete: true, createdAt: at(4), completionEvidenceAt: null },
      // A current complete flag is not historical evidence when first visibility followed the cutoff.
      { storyId: "late", number: 2, branch: "exit", complete: true, createdAt: at(14), completionEvidenceAt: at(16) },
    ];
    const choices: CostChoice[] = [
      { storyId: "finished", after: 1, action: "start", createdAt: at(4) },
      { storyId: "late", after: 1, action: "exit", createdAt: at(14) },
    ];

    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories,
      milestones: [],
      milestoneTablePresent: true,
      chapters,
      choices,
      poolLinks: [],
    });

    expect(report.scriptedOrUnknownLengths.medium).toMatchObject({
      starts: 3,
      engineOnlyCompletions: 1,
      incompleteAtTo: 1,
      unknownAsOfTo: 1,
      knownUsdMicros: 200_000,
      usdPerStartMicros: 66_667,
      usdPerEngineCompletionMicros: 200_000,
    });
    expect(report.buckets.chosen.knownUsdMicros).toBe(200_000);
    expect(report.reconciliationDifferenceMicros).toBe(0);
  });

  it("counts engine completion only when completion evidence precedes the cutoff", () => {
    const stories: CostStory[] = ["before", "after", "missing"].map((storyId) => ({
      storyId,
      createdAt: at(2),
      actor: "eval",
      length: "medium",
      targetChapters: 2,
    }));
    const calls = stories.flatMap(({ storyId }) => [
      call({ id: `${storyId}-start`, unit: `story/${storyId}/1/start`, createdAt: at(3) }),
      // All final prose calls precede `to`; the writer may still polish or check them afterwards.
      call({ id: `${storyId}-final`, unit: `story/${storyId}/2/finish`, createdAt: at(15) }),
    ]);
    const chapters: CostChapter[] = stories.flatMap(({ storyId }) => [
      { storyId, number: 1, branch: "", complete: true, createdAt: at(2), completionEvidenceAt: null },
      {
        storyId,
        number: 2,
        branch: "finish",
        complete: true,
        createdAt: at(14),
        completionEvidenceAt: storyId === "before" ? at(10) : storyId === "after" ? at(16) : null,
      },
    ]);
    const choices: CostChoice[] = stories.map(({ storyId }) => ({
      storyId,
      after: 1,
      action: "finish",
      createdAt: at(4),
    }));

    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories,
      milestones: [],
      milestoneTablePresent: true,
      chapters,
      choices,
      poolLinks: [],
    });

    expect(report.scriptedOrUnknownLengths.medium).toMatchObject({
      starts: 3,
      engineOnlyCompletions: 1,
      incompleteAtTo: 0,
      unknownAsOfTo: 2,
    });
    expect(report.reconciliationDifferenceMicros).toBe(0);
  });

  it("keeps reader-observed finishes separate from stories with no started milestone", () => {
    const stories: CostStory[] = [
      { storyId: "observed-finished", createdAt: at(1), actor: "reader", length: "short", targetChapters: 2 },
      { storyId: "observed-open", createdAt: at(2), actor: "reader", length: "short", targetChapters: 2 },
      // Eval runs can also create stories, with a different actor but no reader-observed milestone.
      { storyId: "unobserved", createdAt: at(3), actor: "eval", length: "short", targetChapters: 2 },
    ];
    const milestones: CostMilestone[] = [
      { storyId: "observed-finished", kind: "started", createdAt: at(2) },
      { storyId: "observed-finished", kind: "finished", createdAt: at(10) },
      { storyId: "observed-open", kind: "started", createdAt: at(4) },
      // A finish exactly at the exclusive cutoff is not observed in this report.
      { storyId: "observed-open", kind: "finished", createdAt: to },
    ];
    const calls = [
      call({ id: "observed-first", unit: "story/observed-finished/1/start", costUsd: "0.050000" }),
      call({ id: "observed-last", unit: "story/observed-finished/2/end", costUsd: "0.020000" }),
      call({ id: "observed-open-first", unit: "story/observed-open/1/start", costUsd: "0.030000" }),
      call({ id: "unobserved-first", unit: "story/unobserved/1/start", costUsd: "0.040000" }),
    ];
    const chapters: CostChapter[] = [
      { storyId: "observed-finished", number: 1, branch: "", complete: true, createdAt: at(1), completionEvidenceAt: null },
      { storyId: "observed-finished", number: 2, branch: "end", complete: true, createdAt: at(3), completionEvidenceAt: null },
      { storyId: "observed-open", number: 1, branch: "", complete: true, createdAt: at(2), completionEvidenceAt: null },
      { storyId: "unobserved", number: 1, branch: "", complete: true, createdAt: at(3), completionEvidenceAt: null },
    ];

    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories,
      milestones,
      milestoneTablePresent: true,
      chapters,
      choices: [],
      poolLinks: [],
    });

    expect(report.readerObservedLengths.short).toMatchObject({
      starts: 2,
      readerObservedFinishes: 1,
      withoutFinishedMilestone: 1,
      knownUsdMicros: 100_000,
      usdPerStartMicros: 50_000,
      usdPerFinishMicros: 100_000,
    });
    expect(report.scriptedOrUnknownLengths.short).toMatchObject({
      starts: 1,
      engineOnlyCompletions: 0,
      incompleteAtTo: 1,
      unknownAsOfTo: 0,
      knownUsdMicros: 40_000,
    });
    expect(report.reconciliationDifferenceMicros).toBe(0);
  });

  it("prints a no-finished-short message instead of a figure when no short finishes", () => {
    const calls = [call({ id: "short-start", unit: "story/short-open/1/start", costUsd: "0.040000" })];
    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories: [{ storyId: "short-open", createdAt: at(2), actor: "reader", length: "short", targetChapters: 2 }],
      milestones: [{ storyId: "short-open", kind: "started", createdAt: at(3) }],
      milestoneTablePresent: true,
      chapters: [],
      choices: [],
      poolLinks: [],
    });
    expect(report.reconciliationDifferenceMicros).toBe(0);
    const lines = formatCostReport(report).split("\n");
    const shortRow = lines.find((line) => line.startsWith("  short |"));

    expect(shortRow?.split(" | ")[6]).toBe("no finished short in this window");
    expect(lines.find((line) => line.startsWith("  medium |"))?.split(" | ")[6]).toBe("—");
    expect(lines.find((line) => line.startsWith("  novel |"))?.split(" | ")[6]).toBe("—");
  });

  it("reconciles with every start unobserved when the milestone table is absent", () => {
    const calls = [call({ id: "unobserved-first", unit: "story/unobserved/1/start", costUsd: "0.100000" })];
    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories: [{ storyId: "unobserved", createdAt: at(2), actor: "eval", length: "short", targetChapters: 2 }],
      milestones: [],
      milestoneTablePresent: false,
      chapters: [{ storyId: "unobserved", number: 1, branch: "", complete: true, createdAt: at(2), completionEvidenceAt: null }],
      choices: [],
      poolLinks: [],
    });

    expect(report).toMatchObject({
      milestoneTablePresent: false,
      knownUsdMicros: 100_000,
      reconciliationDifferenceMicros: 0,
    });
    expect(report.readerObservedLengths.short.starts).toBe(0);
    expect(report.scriptedOrUnknownLengths.short).toMatchObject({ starts: 1, engineOnlyCompletions: 0 });
    expect(formatCostReport(report)).toContain(
      "reading_milestone is not present in this database (migration 0041 not applied): reader-observed starts and finishes are unavailable; every start below is engine-only or scripted/unknown.",
    );
  });

  it("shows spend written with a site apart from copied or unspecified spend, beside the headline", () => {
    const calls = [
      call({ id: "live-start", unit: "story/read-1/1/start", costUsd: "0.040000", site: "cloudflare" }),
      call({ id: "live-reader", unit: "story/read-1/2/left", costUsd: "0.060000", site: "cloudflare", keyOwner: "reader-key" }),
      // A row copied from another database keeps no site, so it is not what the live site spent.
      call({ id: "copied", unit: "story/read-1/2/right", costUsd: "0.030000", site: null }),
    ];

    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories: [],
      milestones: [],
      milestoneTablePresent: true,
      chapters: [],
      choices: [],
      poolLinks: [],
    });

    expect(report.siteColumn).toEqual({
      live: expect.objectContaining({ calls: 2, knownUsdMicros: 100_000 }),
      copiedOrUnspecified: expect.objectContaining({ calls: 1, knownUsdMicros: 30_000 }),
    });
    expect(report.siteColumn.live.knownUsdMicros + report.siteColumn.copiedOrUnspecified.knownUsdMicros).toBe(report.knownUsdMicros);
    expect(report.reconciliationDifferenceMicros).toBe(0);
    expect(formatCostReport(report)).toContain(
      "Known ledger spend: $0.130000\n  Of which live (site set): $0.100000 across 2 calls; copied or unspecified (site null): $0.030000 across 1 calls.",
    );
  });

  it("counts each ledger ID once, keeps unpriced calls out of known spend, and reconciles every category to it", () => {
    const calls = [
      call({ id: "plan", stage: "story-plan", unit: "story/read-2/act/1", costUsd: "0.030000" }),
      call({ id: "start", unit: "story/read-2/1/start", costUsd: "0.040000" }),
      call({ id: "left", unit: "story/read-2/2/left", costUsd: "0.050000" }),
      // A replayed row with the same ID is the same ledger entry.
      call({ id: "left", unit: "story/read-2/2/left", costUsd: "0.050000" }),
      call({ id: "right", unit: "story/read-2/2/right", costUsd: null }),
      call({ id: "no-unit", unit: null, costUsd: null }),
      call({ id: "ghost", unit: "story/ghost/1/start", costUsd: "0.010000" }),
      call({ id: "pool", stage: "story-plan", unit: "pool/world-1/1730000000000", costUsd: "0.020000" }),
    ];
    const report = aggregateCostReport({
      from,
      to,
      calls,
      cohortCalls: calls,
      stories: [{ storyId: "read-2", createdAt: at(2), actor: "reader", length: "short", targetChapters: 4 }],
      milestones: [],
      milestoneTablePresent: true,
      chapters: [
        { storyId: "read-2", number: 1, branch: "", complete: true, createdAt: at(2), completionEvidenceAt: null },
        { storyId: "read-2", number: 2, branch: "left", complete: true, createdAt: at(3), completionEvidenceAt: null },
        { storyId: "read-2", number: 2, branch: "right", complete: true, createdAt: at(3), completionEvidenceAt: null },
      ],
      choices: [{ storyId: "read-2", after: 1, action: "left", createdAt: at(3) }],
      poolLinks: [],
    });

    expect(report).toMatchObject({
      calls: 7,
      pricedCalls: 5,
      unpricedCalls: 2,
      knownUsdMicros: 150_000,
      reconciliationDifferenceMicros: 0,
      unknownAttribution: { calls: 3, unpricedCalls: 1, knownUsdMicros: 30_000 },
    });
    expect(report.buckets.chosen.knownUsdMicros).toBe(90_000);
    expect(report.buckets.planning.knownUsdMicros).toBe(50_000);
    expect(report.buckets.unused).toMatchObject({ calls: 1, unpricedCalls: 1, knownUsdMicros: 0 });
    expect(report.buckets.unknown).toMatchObject({ calls: 2, unpricedCalls: 1, knownUsdMicros: 10_000 });
    expect(report.scriptedOrUnknownLengths.short).toMatchObject({ starts: 1, knownUsdMicros: 120_000, unpricedCalls: 1 });
    expect(formatCostReport(report)).toContain("Ledger: 7 unique call IDs; 5 priced; 2 unpriced (no amount inferred).");
    expect(formatCostReport(report)).toContain("reconciliation difference: $0.000000.");
  });

  it("requires real UTC dates and a non-empty half-open window", () => {
    expect(parseCostWindow("2026-12-01", "2026-12-16")).toEqual({ from, to });
    expect(() => parseCostWindow("2026-02-29", "2026-03-01")).toThrow("real YYYY-MM-DD");
    expect(() => parseCostWindow("2026-12-16", "2026-12-16")).toThrow("--to must be later");
  });
});
