// The version of a prompt that is made from a genre pack. A pack's own words (its roles, shapes, examples, tone reasons, limits)
// are the prompt's text, so an edit to the pack is an edit to the prompt, and a run of one text must never be compared with a run
// of another under one version (J9). The same goes for the instructions a prompt keeps in render() instead of its system text
// (the framing of a repair, the sentence that introduces a decided casting, the labels of the reader's cast choices). So the
// version is not written by hand: it derives from the text, system and schema and the template of render() as it renders a
// canonical request in which every piece of data is a placeholder (prompt-canon.ts), and an edit to any of them changes it.
// The mystery's prompts, written before packs, keep the versions they were frozen at (tests/golden/prompts.test.ts) and
// the explicit ones after them (planner.ts); tests/story-prompt-versions.test.ts holds both to the text.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { PromptModule } from "@/src/llm/call";

/** The least a derived version is, so that none can be taken for one of the numbered versions the engine wrote by hand. */
export const DERIVED_FROM = 1000;

/**
 * The version of a prompt from what it sends that does not change from call to call: its system text, the shape of its
 * answer, and the template of render() as `rendering` (what render makes of the canonical request). A multiple of four above
 * DERIVED_FROM.
 */
export function derivedVersion(system: string, schema?: z.ZodType, rendering = ""): number {
  const sum = createHash("sha256")
    .update(system)
    .update("\0")
    .update(schema ? JSON.stringify(z.toJSONSchema(schema)) : "")
    .update("\0")
    .update(rendering)
    .digest();
  return DERIVED_FROM + 4 * (sum.readUInt32BE(0) % 100_000);
}

/** A prompt that has a version for each variant of its request: a planner's, with the cast sections it carries (prompt-canon.ts). */
export type Variants = { castVersion?: (variant: string) => number };

/**
 * The prompt with the version its text derives. `template(variant)` is what its render() makes of the canonical request of
 * the variant ("" is the plain one): its version is the plain one, and `castVersion(variant)` is the version of the prompt
 * as a call with the cast sections of that variant sends it.
 */
export function derivedPrompt<I, O>(prompt: PromptModule<I, O>, template: (variant: string) => string): PromptModule<I, O> & Required<Variants> {
  const of = (variant: string) => derivedVersion(prompt.system, prompt.schema, template(variant));
  return { ...prompt, version: of(""), castVersion: of };
}

/** The version of a prompt that is the mystery's text for the mystery and a genre's own for any other: the number it has always had, or one from its text. */
export const versionFor = (system: string, mysterySystem: string, mysteryVersion: number, schema?: z.ZodType, rendering = "") => (system === mysterySystem ? mysteryVersion : derivedVersion(system, schema, rendering));
