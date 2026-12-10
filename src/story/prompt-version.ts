// The version of a prompt that is made from a genre pack. A pack's own words (its roles, shapes, examples, tone reasons, limits)
// are the prompt's text, so an edit to the pack is an edit to the prompt, and a run of one text must never be compared with a run
// of another under one version (J9). So the version is not written by hand: it derives from the text, and a pack's edit changes it
// by itself. The mystery's prompts, written before packs, keep the versions they were frozen at (tests/golden/prompts.test.ts).
import { createHash } from "node:crypto";
import { z } from "zod";

/** The least a derived version is, so that none can be taken for one of the numbered versions the engine wrote by hand. */
export const DERIVED_FROM = 1000;

/**
 * The version of a prompt from what it sends of the pack and of its answer: its system text and its answer's schema (a pack's
 * role keys and thread kinds are in it). A multiple of four above DERIVED_FROM, so that the variants a caller makes of a prompt
 * by adding to its version (the next one for the reader's cast choices, forCastChoices in planner.ts) never meet another prompt's.
 */
export function derivedVersion(system: string, schema?: z.ZodType): number {
  const sum = createHash("sha256").update(system).update("\0").update(schema ? JSON.stringify(z.toJSONSchema(schema)) : "").digest();
  return DERIVED_FROM + 4 * (sum.readUInt32BE(0) % 100_000);
}

/** The version of a prompt that is the mystery's text for the mystery and a genre's own for any other: the number it has always had, or one from its text. */
export const versionFor = (system: string, mysterySystem: string, mysteryVersion: number, schema?: z.ZodType) => (system === mysterySystem ? mysteryVersion : derivedVersion(system, schema));
