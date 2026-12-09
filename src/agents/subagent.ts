// A sub-agent as a tool for a parent agent. The parent reads only a summary of what the sub-agent found, as data;
// the sub-agent's own steps stay in its context and in model_call.
import { tool } from "ai";
import { z } from "zod";
import { handOff } from "./data";
import type { SubAgent } from "./run";

export interface SubAgentTool<I, O> {
  description: string;
  inputSchema: z.ZodType<I>;
  /** What the parent reads of the sub-agent's answer. */
  summarize(output: O): string;
  /** The tag the summary arrives in; defaults to "subagent". */
  label?: string;
  maxChars?: number;
}

type Outcome<O> = { ok: true; output: O } | { ok: false; error: string };

export function asTool<I, O>(agent: SubAgent<I, O>, { description, inputSchema, summarize, label = "subagent", maxChars }: SubAgentTool<I, O>) {
  return tool({
    description,
    inputSchema,
    execute: async (input, { abortSignal }): Promise<Outcome<O>> => {
      const result = await agent(input, abortSignal);
      return result.ok ? { ok: true, output: result.output } : { ok: false, error: result.error };
    },
    toModelOutput: ({ output }) => ({ type: "text", value: handOff(label, output.ok ? summarize(output.output) : `failed: ${output.error}`, maxChars) }),
  });
}
