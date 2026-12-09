import type { LanguageModelUsage } from "ai";
import { describe, expect, it } from "vitest";
import { costOf, hasPrice } from "@/src/llm/prices";

const usage = (input: number, output: number, cached = 0, written = 0): LanguageModelUsage => ({
  inputTokens: input,
  inputTokenDetails: { noCacheTokens: input - cached - written, cacheReadTokens: cached, cacheWriteTokens: written },
  outputTokens: output,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
});

describe("model prices", () => {
  it("prices the models a reader can choose, and no others", () => {
    for (const model of ["gpt-6.2-astra", "gpt-6.2-sol", "claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "gpt-6.1-terra", "gpt-6-luna", "claude-haiku-5-5"]) {
      expect(hasPrice(model), model).toBe(true);
    }
    expect(hasPrice("gpt-9")).toBe(false);
    expect(hasPrice("constructor")).toBe(false);
    expect(costOf("gpt-9", usage(1000, 1000))).toBeNull();
  });

  it("costs a request from the standard rates", () => {
    // 90k tokens each of uncached, cached and written input and of output: 270k in, under the long-context switch.
    const all = usage(270_000, 90_000, 90_000, 90_000);
    const per = (...rates: number[]) => (rates.reduce((a, b) => a + b, 0) * 90_000) / 1e6;
    expect(costOf("claude-opus-5-5", all)).toBeCloseTo(per(4, 0.2, 5, 20));
    expect(costOf("claude-fable-5-2", all)).toBeCloseTo(per(8, 0.2, 10, 40));
    expect(costOf("gpt-6.2-sol", all)).toBeCloseTo(per(2, 0.1, 2.5, 10));
    expect(costOf("gpt-6.2-astra", all)).toBeCloseTo(per(8, 0.4, 10, 40));
  });

  it("bills a request above 272k input tokens at the long-context rates, for astra and sol", () => {
    expect(costOf("gpt-6.2-astra", usage(272_000, 1_000_000))).toBeCloseTo((272_000 * 8 + 1_000_000 * 40) / 1e6);
    expect(costOf("gpt-6.2-astra", usage(272_001, 1_000_000))).toBeCloseTo((272_001 * 16 + 1_000_000 * 60) / 1e6);
    expect(costOf("gpt-6.2-sol", usage(300_000, 100_000))).toBeCloseTo((300_000 * 4 + 100_000 * 15) / 1e6);
  });
});
