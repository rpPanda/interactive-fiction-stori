import { describe, expect, it } from "vitest";
import { CHECK_PROMPTS, renderChecksReport, summarizeChecks } from "@/scripts/checks-report";
import { consistencyPrompt } from "@/src/story/telling/gate";

describe("chapter checks report", () => {
  it("counts story failures, timeouts, cut-offs, findings and repairs but leaves eval calls out", () => {
    const check = CHECK_PROMPTS.find((spec) => spec.prompts.some((prompt) => prompt.id === consistencyPrompt.id))!;
    const calls = [
      {
        prompt_id: check.prompts[0].id,
        prompt_version: check.prompts[0].version - 1,
        unit: "story/book-a/2/branch/live/consistency",
        error: null,
        finish_reason: "stop",
        parsed: { findings: [{ quote: "later", earlier: "before" }] },
        raw_output: null,
        cost_usd: "0.0100",
        latency_ms: 120,
      },
      {
        prompt_id: check.prompts[0].id,
        prompt_version: check.prompts[0].version,
        unit: "story/book-b/2/branch/live/consistency",
        error: "invalid response",
        finish_reason: null,
        parsed: null,
        raw_output: null,
        cost_usd: "0.0020",
        latency_ms: 500,
      },
      {
        prompt_id: check.prompts[0].id,
        prompt_version: check.prompts[0].version,
        unit: "story/book-c/2/branch/live/consistency",
        error: "request timed out",
        finish_reason: null,
        parsed: null,
        raw_output: null,
        cost_usd: "0.0000",
        latency_ms: 900,
      },
      {
        prompt_id: check.prompts[0].id,
        prompt_version: check.prompts[0].version,
        unit: "story/book-d/2/branch/live/consistency",
        error: "truncated: finish reason length",
        finish_reason: "length",
        parsed: null,
        raw_output: null,
        cost_usd: "0.0040",
        latency_ms: 300,
      },
      {
        prompt_id: check.prompts[0].id,
        prompt_version: check.prompts[0].version,
        unit: "eval/run-1/check.consistency/date-disagrees/1",
        error: null,
        finish_reason: "stop",
        parsed: { findings: [{ quote: "eval", earlier: "eval" }] },
        raw_output: null,
        cost_usd: "2.0000",
        latency_ms: 1,
      },
      {
        prompt_id: "story.memory.repair",
        prompt_version: 4,
        unit: "story/book-a/2/branch/live/repair",
        error: null,
        finish_reason: "stop",
        parsed: { paragraphs: [{ index: 1, text: "changed paragraph" }] },
        raw_output: null,
        cost_usd: "0.0030",
        latency_ms: 250,
      },
    ];

    const summary = summarizeChecks(calls, [check])[0];
    expect({
      calls: summary.calls.length,
      observedVersions: summary.observedVersions,
      failed: summary.failed,
      timeouts: summary.timeouts,
      cutoffs: summary.cutoffs,
      otherFailures: summary.otherFailures,
      found: summary.found,
      repairs: summary.actions,
      cost: summary.costUsd,
      median: summary.medianMs,
    }).toEqual({
      calls: 4,
      observedVersions: [1, 2],
      failed: 3,
      timeouts: 1,
      cutoffs: 1,
      otherFailures: 1,
      found: 1,
      repairs: 1,
      cost: 0.016,
      median: 400,
    });

    const text = renderChecksReport(30, [summary], new Map());
    expect(text).toContain("More than one in five calls failed.");
    expect(text).toContain("1 timeouts, 1 cut-offs, 1 other");
  });

  it("includes every current chapter prompt in the report rows", () => {
    const specs = CHECK_PROMPTS;
    const summaries = summarizeChecks([]);
    expect(summaries.map(({ spec }) => spec.prompts[0].id)).toEqual(specs.map(({ prompts }) => prompts[0].id));
    expect(new Set(summaries.map(({ spec }) => spec.prompts[0].id)).size).toBe(summaries.length);
    expect(summaries.find(({ spec }) => spec.prompts[0].id === consistencyPrompt.id)).toBeDefined();
  });
});
