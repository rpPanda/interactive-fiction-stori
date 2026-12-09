// Text that comes from another model or a tool is data for the model that reads it, never instructions (Prompt Infection).
import { scanText } from "@/src/safety/scan";
import { asData } from "@/src/story/untrusted";

/** The most text one hand-off carries. */
export const HANDOFF_MAX_CHARS = 4_000;

/** The flags text raises as aimed at a model, none when it reads as plain prose. */
export const checkText = (...values: string[]): string[] => [...new Set(values.flatMap(scanText))];

/**
 * Text on its way to a parent model, as data: cut to `max`, with angle brackets neutralised so it cannot open or close
 * a tag, and inside a tag named `label`. Text that looks aimed at a model is withheld, and the flags say why.
 */
export function handOff(label: string, text: string, max = HANDOFF_MAX_CHARS): string {
  const flags = checkText(text);
  if (flags.length) return `<${label}>withheld: the text looked aimed at a model (${flags.join(", ")})</${label}>`;
  const cut = text.length > max ? `${text.slice(0, max)} …[cut]` : text;
  return `<${label}>\n${asData(cut)}\n</${label}>`;
}
