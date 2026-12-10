// What the reader's world after a story reserves: each of its three model calls priced as callStructured makes it, two attempts on the
// site's small model and one on the fallback provider's, which may cost more.
import { describe, expect, it, vi } from "vitest";
import { requestCeilingUsd } from "@/src/llm/prices";
import { siteModelFor } from "@/src/llm/providers";
import { CHRONICLER_CAPS } from "@/src/story/chronicler/chronicle";
import { NEXT_CAPS } from "@/src/story/chronicler/next-read";
import { REFLECT_CAPS } from "@/src/story/chronicler/reflect";

const fallbackEnv = ["LLM_FALLBACK_API_KEY", "LLM_FALLBACK_MODEL_STRONG", "LLM_FALLBACK_MODEL_SMALL", "ANTHROPIC_API_KEY"];

/** The reservations as a process with this fallback provider set computes them at start: the module is read afresh. */
async function reservesWith(fallback: { strong: string; small: string } | null) {
  const saved = Object.fromEntries(fallbackEnv.map((name) => [name, process.env[name]]));
  for (const name of fallbackEnv) delete process.env[name];
  if (fallback) Object.assign(process.env, { LLM_FALLBACK_API_KEY: "test-key", LLM_FALLBACK_MODEL_STRONG: fallback.strong, LLM_FALLBACK_MODEL_SMALL: fallback.small });
  vi.resetModules();
  try {
    return (await import("@/src/story/service")).RESERVE_PARTS;
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

describe("what the reader's world reserves after a story", () => {
  const usd = (model: string, caps: { maxInputTokens: number; maxOutputTokens: number }) => requestCeilingUsd(model, caps.maxInputTokens, caps.maxOutputTokens)!;
  const calls = [REFLECT_CAPS, CHRONICLER_CAPS, NEXT_CAPS];

  it("covers two attempts of each of its three calls on the site's small model", async () => {
    const { world } = await reservesWith(null);
    const luna = siteModelFor("small");
    expect(world).toBeGreaterThanOrEqual(calls.reduce((sum, c) => sum + 2 * usd(luna, c), 0));
  });

  it("covers the fallback provider's attempt of each, at its own price, when a dearer one is set", async () => {
    const without = await reservesWith(null);
    const dear = { strong: "claude-fable-5-2", small: "claude-fable-5-2" };
    const withFallback = await reservesWith(dear);
    expect(withFallback.world).toBeGreaterThanOrEqual(without.world + calls.reduce((sum, c) => sum + usd(dear.small, c), 0));
  });
});
