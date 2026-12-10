import { describe, expect, it } from "vitest";
import { productionSmall } from "@/eval/golden/agent.showrunner/target";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";

const scope = (provider: KeyScope["provider"]): KeyScope => ({ owner: "eval-run", provider, apiKey: "sk-test-1111", models: { strong: "gpt-6.1-terra", prose: "gpt-6.1-terra", small: "gpt-6.1-terra" }, efforts: { strong: "high" } });

describe("the agent.showrunner target's sub-agents", () => {
  it("run on the site's small model at its effort, on the run's own key, where the run names the strong model for every role", async () => {
    const choice = await withKeyScope(scope("openai"), productionSmall);
    expect(choice).toMatchObject({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "xhigh", keyOwner: "eval-run" });
  });

  it("keep the run's model where the site's small model is not on its provider, and with no key in force", async () => {
    expect(await withKeyScope(scope("anthropic"), productionSmall)).toBeUndefined();
    expect(await productionSmall()).toBeUndefined();
  });
});
