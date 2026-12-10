// Helpers every tool set of the showrunner and its sub-agents shares: a tool's call written to a trace as well, and the text a
// run sends of its tools (their names, descriptions and input shapes), which is part of what its prompt version derives from.
import type { ToolSet } from "ai";
import { z } from "zod";
import type { ToolTrace } from "../casting-agent";

export type { ToolTrace };

/** The tools, each also telling `seen` what it was asked and what it returned; the tool itself answers as before. */
export function observed<T extends ToolSet>(tools: T, seen: (name: string, input: unknown, output: unknown) => void): T {
  const wrapped = Object.entries(tools).map(([name, t]) => {
    const run = t.execute as unknown as ((input: unknown, options: unknown) => unknown) | undefined;
    if (!run) return [name, t] as const;
    return [
      name,
      {
        ...t,
        execute: async (input: unknown, options: unknown) => {
          const output = await run(input, options);
          seen(name, input, output);
          return output;
        },
      },
    ] as const;
  });
  return Object.fromEntries(wrapped) as unknown as T;
}

/** The tools, each writing its call to the trace, when there is one. */
export const traced = <T extends ToolSet>(tools: T, trace: ToolTrace[] | undefined): T => (trace ? observed(tools, (name, input, output) => void trace.push({ name, input, output })) : tools);

const shapeOf = (schema: unknown) => {
  try {
    return JSON.stringify(z.toJSONSchema(schema as z.ZodType));
  } catch {
    return "";
  }
};

/** Everything a model is sent of its tools, in a stable order: a change to a tool's description or input is a change to the prompt. */
export const toolsText = (tools: ToolSet): string =>
  Object.keys(tools)
    .sort()
    .map((name) => `${name}: ${tools[name].description ?? ""} ${shapeOf(tools[name].inputSchema)}`)
    .join("\n");
