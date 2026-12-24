import { estimateBuild } from "@/src/builder/job/estimate";
import { CATALOG, presetModels } from "@/src/llm/catalog";
import {
  chapterEstimateUsd,
  openingEstimateUsd,
  planningEstimateUsd,
  siteDefaultModels,
  siteWorldEstimateUsd,
  storyEstimateUsd,
  worldEstimateUsd,
} from "@/src/llm/estimate";
import { costOf } from "@/src/llm/prices";
import { describe, expect, it } from "vitest";

const luna = { strong: "gpt-6-luna", prose: "gpt-6-luna", small: "gpt-6-luna" };

describe("what a new story and a new world cost", () => {
  it("prices every offered model with output at five times input, so a world scales by the model alone", () => {
    for (const provider of Object.values(CATALOG)) {
      for (const model of provider.models) {
        const input = costOf(model.id, {
          inputTokens: 10_000,
          inputTokenDetails: {
            noCacheTokens: 10_000,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          outputTokens: 0,
          outputTokenDetails: {
            textTokens: undefined,
            reasoningTokens: undefined,
          },
          totalTokens: undefined,
        })!;
        const output = costOf(model.id, {
          inputTokens: 0,
          inputTokenDetails: {
            noCacheTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          outputTokens: 10_000,
          outputTokenDetails: {
            textTokens: undefined,
            reasoningTokens: undefined,
          },
          totalTokens: undefined,
        })!;
        expect(output / input, model.id).toBeCloseTo(5, 6);
      }
    }
  });

  it("builds a short story from one plan and eleven chapter writes, and a world from the measured novel at the strong model's price", () => {
    const planning = planningEstimateUsd(luna)!;
    const chapter = chapterEstimateUsd(luna)!;
    expect(storyEstimateUsd(luna)).toBeCloseTo(planning + 11 * chapter, 8);
    expect(openingEstimateUsd(luna)).toBeCloseTo(planning + chapter, 8);
    expect(openingEstimateUsd(luna)).toBeLessThan(storyEstimateUsd(luna)!);
    expect(worldEstimateUsd(luna)).toBeCloseTo(estimateBuild(121_571).usd, 8);
    expect(siteWorldEstimateUsd()).toBeCloseTo(worldEstimateUsd(luna)!, 8);

    const astra = { ...luna, strong: "gpt-6.2-astra" };
    expect(worldEstimateUsd(astra)! / worldEstimateUsd(luna)!).toBeCloseTo(
      80,
      6,
    );
    expect(storyEstimateUsd(astra)).toBeGreaterThan(storyEstimateUsd(luna)!);

    const site = siteDefaultModels();
    const sitePreset = { ...presetModels("openai", "thrifty"), prose: "claude-haiku-5-5" };
    expect(site).toEqual(sitePreset);
    expect(storyEstimateUsd(site)).toBe(
      storyEstimateUsd(sitePreset),
    );
    expect(
      worldEstimateUsd(presetModels("openai", "thrifty"))! /
        worldEstimateUsd(luna)!,
    ).toBeCloseTo(10, 6);
    expect(
      worldEstimateUsd({ ...luna, strong: "claude-haiku-5-5" }),
    ).toBeCloseTo(worldEstimateUsd(luna)!, 8);

    expect(storyEstimateUsd({ ...luna, prose: "not-a-model" })).toBeNull();
    expect(openingEstimateUsd({ ...luna, small: "not-a-model" })).toBeNull();
    expect(worldEstimateUsd({ ...luna, strong: "not-a-model" })).toBeNull();
  });
});
